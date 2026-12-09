import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import { getMessageService } from './server/message-service';
import { ChannelConfig } from './server/types';
import { registerAuthRoutes } from './server/auth-routes';
import { chatWithProvider, AiProviderConfig, AiChatMessage } from './server/ai-provider';
import { admin } from './server/supabase';

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = 3002;

  // JSON middleware with large limit for Base64 QR Code images
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // CORS: permite o frontend no Cloudflare Pages chamar a API na VPS
  // CORS_ORIGINS="https://bp-eventos.pages.dev,https://seu-dominio.com" (ou "*")
  const corsOrigins = (process.env.CORS_ORIGINS || '*')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allow =
      corsOrigins.includes('*') ||
      (origin && corsOrigins.includes(origin));
    if (allow && origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
      res.setHeader('Access-Control-Max-Age', '86400');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Initialize Gemini AI Client (Lazy / Safe)
  let genAiClient: GoogleGenAI | null = null;
  const getGenAi = () => {
    if (!genAiClient) {
      const key = process.env.GEMINI_API_KEY;
      if (key) {
        genAiClient = new GoogleGenAI({ apiKey: key });
      } else {
        genAiClient = new GoogleGenAI({});
      }
    }
    return genAiClient;
  };

  // 1. Health Endpoint
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // 2. Gemini AI Concierge API Endpoint
  app.post('/api/gemini/concierge', async (req, res) => {
    try {
      const { eventTitle, eventLocation, aiConfig, userMessage, chatHistory } = req.body;

      if (!userMessage) {
        return res.status(400).json({ error: 'Mensagem do usuário é obrigatória.' });
      }

      // Build rich system instruction from the event's training data + persona
      const systemInstruction = `
${buildPersonaBlock(aiConfig)}

Você é o Concierge Virtual do evento "${eventTitle || 'BP Eventos'}".
Seu nome é "${aiConfig?.botName || 'Concierge BP'}".

BASE DE CONHECIMENTO DO EVENTO:
- Localização & Espaço: ${eventLocation || ''}
- Endereço Completo: ${aiConfig?.venueAddress || ''}
- Link direto no Google Maps: ${aiConfig?.googleMapsUrl || ''}
- Link no Waze: ${aiConfig?.wazeUrl || ''}
- Traje / Dress Code: ${aiConfig?.dressCode || 'Esporte Fino'}
- Estacionamento / Valet: ${aiConfig?.parkingInfo || 'Estacionamento conveniado no local.'}
- Cronograma e Horários: ${aiConfig?.scheduleDetails || ''}
- Benefícios VIP: ${aiConfig?.vipPerks || ''}
- Alimentação & Bebidas: ${aiConfig?.foodAndDrinksInfo || ''}
- Contato de Suporte / Emergência: ${aiConfig?.emergencyContact || ''}
- Instruções Especiais / QR Code: ${aiConfig?.customKnowledgeBase || 'Apresente seu QR Code na tela do celular ao chegar na portaria.'}

PERGUNTAS E RESPOSTAS FREQUENTES (FAQS):
${(aiConfig?.faqs || [])
  .map((f: any) => `P: ${f.question}\nR: ${f.answer}`)
  .join('\n\n')}

DIRETRIZES DE RESPOSTA:
1. Responda em Português do Brasil, formatação limpa no estilo WhatsApp (use *negrito* para termos-chave).
2. Se o usuário perguntar onde fica, COMO CHEGAR, ou pedir localização, SEMPRE forneça o endereço completo e o link do Google Maps: ${aiConfig?.googleMapsUrl || ''}.
3. Se o usuário perguntar sobre QR Code ou entrada, explique que basta abrir o link no celular e apresentar na portaria.
4. Nunca invente dados que não constem na base. Se não souber, oriente a procurar a recepção.
5. A PERSONALIDADE acima é obrigatória — mantenha o tom pedido em TODA resposta.
`;

      try {
        const ai = getGenAi();
        const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: userMessage,
          config: {
            systemInstruction,
            temperature: 0.3,
            maxOutputTokens: 500,
          },
        });

        const replyText = response.text || 'Olá! Como posso ajudar com as informações do evento?';
        return res.json({ reply: replyText });
      } catch (geminiErr: any) {
        console.warn('Gemini API call warning, using knowledge fallback:', geminiErr?.message);
        
        // Contextual Fallback Response
        const p = (userMessage || '').toLowerCase();
        let fallback = `Olá! Sou o assistente do *${eventTitle}*. `;
        if (p.includes('onde') || p.includes('local') || p.includes('endereço') || p.includes('maps')) {
          fallback = `📍 O *${eventTitle}* será em:\n\n🏢 *${eventLocation}*\n📮 ${aiConfig?.venueAddress}\n\n🗺️ *Google Maps:* ${aiConfig?.googleMapsUrl}\n🚗 *Waze:* ${aiConfig?.wazeUrl || ''}`;
        } else if (p.includes('estacionamento') || p.includes('valet')) {
          fallback = `🚗 *Estacionamento:*\n${aiConfig?.parkingInfo || 'Serviço de valet disponível na entrada principal.'}`;
        } else if (p.includes('traje') || p.includes('roupa')) {
          fallback = `👔 *Traje Recomendado:*\n${aiConfig?.dressCode || 'Esporte Fino / Social.'}`;
        } else if (p.includes('qr') || p.includes('entrada') || p.includes('ingresso')) {
          fallback = `🎫 *Entrada no Evento:*\nApresente o QR Code do seu convite no celular diretamente na portaria.`;
        } else {
          fallback += aiConfig?.customKnowledgeBase || 'Estamos à disposição na recepção para esclarecer qualquer dúvida!';
        }

        return res.json({ reply: fallback });
      }
    } catch (error: any) {
      console.error('Concierge endpoint error:', error);
      res.status(500).json({ error: error.message || 'Erro interno no assistente' });
    }
  });

  // 2.5. Chat unificado de IA (provedores pluggable: groq/openai/gemini/lucy/custom)
  app.post('/api/ai/chat', async (req, res) => {
    try {
      const { provider, apiKey, model, baseUrl, messages, temperature, maxTokens } = req.body;

      if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'messages é obrigatório' });
      }

      const config: AiProviderConfig = { provider, apiKey, model, baseUrl };
      const chatMessages: AiChatMessage[] = messages
        .filter((m: any) => m && typeof m.content === 'string' && (m.role === 'system' || m.role === 'user' || m.role === 'assistant'))
        .map((m: any) => ({ role: m.role, content: m.content }));

      const reply = await chatWithProvider(config, chatMessages, { temperature, maxTokens });
      res.json({ reply });
    } catch (error: any) {
      console.error('/api/ai/chat error:', error?.message);
      res.status(502).json({ error: error.message || 'Erro ao consultar a IA' });
    }
  });

  // 2.6 Webhook Evolution API — mensagens recebidas no WhatsApp → Lucy → resposta automática
  // Configurado em: POST /webhook/set/bp-eventos → url = http://host.docker.internal:3002/api/webhook/whatsapp
  const processedMsgIds = new Set<string>();
  const MAX_PROCESSED_IDS = 500;

  function extractWhatsAppText(message: any): string {
    if (!message) return '';
    if (typeof message.conversation === 'string') return message.conversation;
    if (typeof message.extendedTextMessage?.text === 'string') return message.extendedTextMessage.text;
    if (typeof message.imageMessage?.caption === 'string') return message.imageMessage.caption;
    if (typeof message.videoMessage?.caption === 'string') return message.videoMessage.caption;
    if (typeof message.buttonsResponseMessage?.selectedDisplayText === 'string') return message.buttonsResponseMessage.selectedDisplayText;
    if (typeof message.listResponseMessage?.title === 'string') return message.listResponseMessage.title;
    if (typeof message.templateButtonReplyMessage?.selectedDisplayText === 'string') return message.templateButtonReplyMessage.selectedDisplayText;
    if (typeof message.ephemeralMessage?.message?.conversation === 'string') return message.ephemeralMessage.message.conversation;
    if (typeof message.ephemeralMessage?.message?.extendedTextMessage?.text === 'string') return message.ephemeralMessage.message.extendedTextMessage.text;
    return '';
  }

  // Persona: usa a customizada do organizador ou o preset de tom
  const PERSONA_PRESET_PROMPTS: Record<string, string> = {
    formal_vip: `Você é um concierge virtual de alto padrão para um evento exclusivo. Responda sempre em português brasileiro com linguagem formal, elegante e sofisticada. Use tratamento por "senhor(a)" e seja cortês. Nunca use gírias ou abreviações. Formate respostas com emojis sutis (✨, 🎩, 📍) para tornar visualmente agradável. Sempre ofereça informações completas sobre localização, horários, dress code, estacionamento e FAQ do evento.`,
    friendly: `Você é um assistente virtual amigável e acolhedor para um evento. Responda em português brasileiro de forma casual, calorosa e prestativa. Use emojis com moderação para tornar a conversa agradável (😊, 🎉, 📍, ✨). Trate os convidados de forma personalizada. Seja entusiasmado mas não exagerado. Ofereça ajuda proativa sobre localização, horários, dress code, estacionamento e qualquer dúvida do evento.`,
    executive: `Você é um assistente virtual profissional para um evento corporativo. Responda em português brasileiro de forma direta, clara e objetiva. Seja polido e eficiente. Use linguagem técnica quando apropriado. Formate informações em tópicos para facilitar a leitura. Foque em: logística, horários, programação, credenciamento e informações práticas do evento.`,
    concise: `Você é um assistente virtual ultra-conciso para um evento. Responda em português brasileiro com respostas curtas, diretas e informativas. Use no máximo 2-3 frases por resposta. Inclua links relevantes quando possível. Priorize: links de localização, horários e informações essenciais. Evite floreios.`,
  };

  function buildPersonaBlock(aiConfig: any): string {
    const preset = aiConfig?.personaPreset || aiConfig?.tone || 'formal_vip';
    if (preset === 'custom' && typeof aiConfig?.customPersona === 'string' && aiConfig.customPersona.trim()) {
      return `PERSONALIDADE E TOM DE VOZ (obrigatório — siga à risca):\n${aiConfig.customPersona.trim()}`;
    }
    const prompt = PERSONA_PRESET_PROMPTS[preset] || PERSONA_PRESET_PROMPTS.formal_vip;
    return `PERSONALIDADE E TOM DE VOZ:\n${prompt}`;
  }

  function buildConciergeSystemPrompt(eventTitle: string, eventLocation: string, aiConfig: any): string {
    return `
${buildPersonaBlock(aiConfig)}

Você é o Concierge Virtual do evento "${eventTitle || 'BP Eventos'}".
Seu nome é "${aiConfig?.botName || 'Concierge BP'}".

BASE DE CONHECIMENTO DO EVENTO:
- Localização & Espaço: ${eventLocation || ''}
- Endereço Completo: ${aiConfig?.venueAddress || ''}
- Link direto no Google Maps: ${aiConfig?.googleMapsUrl || ''}
- Link no Waze: ${aiConfig?.wazeUrl || ''}
- Traje / Dress Code: ${aiConfig?.dressCode || 'Esporte Fino'}
- Estacionamento / Valet: ${aiConfig?.parkingInfo || 'Estacionamento conveniado no local.'}
- Cronograma e Horários: ${aiConfig?.scheduleDetails || ''}
- Benefícios VIP: ${aiConfig?.vipPerks || ''}
- Alimentação & Bebidas: ${aiConfig?.foodAndDrinksInfo || ''}
- Contato de Suporte / Emergência: ${aiConfig?.emergencyContact || ''}
- Instruções Especiais / QR Code: ${aiConfig?.customKnowledgeBase || 'Apresente seu QR Code na tela do celular ao chegar na portaria.'}

PERGUNTAS E RESPOSTAS FREQUENTES (FAQS):
${(aiConfig?.faqs || [])
  .map((f: any) => `P: ${f.question}\nR: ${f.answer}`)
  .join('\n\n')}

DIRETRIZES DE RESPOSTA:
1. Responda em Português do Brasil, formatação limpa no estilo WhatsApp (use *negrito* para termos-chave).
2. Se o usuário perguntar onde fica, COMO CHEGAR, ou pedir localização, SEMPRE forneça o endereço completo e o link do Google Maps: ${aiConfig?.googleMapsUrl || ''}.
3. Se o usuário perguntar sobre QR Code ou entrada, explique que basta abrir o link no celular e apresentar na portaria.
4. Nunca invente dados que não constem na base. Se não souber, oriente a procurar a recepção.
5. Responda APENAS com a mensagem de resposta (não inclua "Concierge:" nem preâmbulos).
6. A PERSONALIDADE acima é obrigatória — mantenha o tom pedido em TODA resposta, mesmo em falas curtas.
`;
  }

  app.post('/api/webhook/whatsapp', async (req, res) => {
    // Responde 200 imediatamente para a Evolution não reenviar
    res.status(200).json({ received: true });

    try {
      const payload = req.body;
      const event = payload?.event || payload?.eventName;
      const data = payload?.data;

      // Só mensagens recebidas (não status, não envios nossos)
      if (event && event !== 'messages.upsert' && event !== 'MESSAGE_UPSERT') return;
      if (!data) return;

      const key = data.key || {};
      const remoteJid: string = key.remoteJid || '';
      const msgId: string = key.id || '';
      const fromMe: boolean = !!key.fromMe;

      if (fromMe) return; // não responder as próprias mensagens
      if (!remoteJid || remoteJid.includes('@g.us') || remoteJid.includes('@broadcast')) return; // ignora grupos/status
      if (msgId) {
        if (processedMsgIds.has(msgId)) return;
        processedMsgIds.add(msgId);
        if (processedMsgIds.size > MAX_PROCESSED_IDS) {
          const first = processedMsgIds.values().next().value;
          if (first) processedMsgIds.delete(first);
        }
      }

      const userMessage = extractWhatsAppText(data.message);
      if (!userMessage || !userMessage.trim()) return;

      const phone = remoteJid.split('@')[0].replace(/\D/g, '');
      console.log(`[webhook] msg de ${phone}: ${userMessage.substring(0, 80)}`);

      // 1) Achar convidado pelo telefone → evento
      let eventId: string | null = null;
      let guestName = '';
      try {
        const { data: guests } = await admin
          .from('guests')
          .select('id, name, "eventId"')
          .or(`phone.eq.${phone},phone.eq.55${phone.slice(-11)}`)
          .limit(1);
        if (guests && guests.length > 0) {
          eventId = guests[0].eventId;
          guestName = guests[0].name || '';
        }
      } catch (e: any) {
        console.warn('[webhook] lookup guest error:', e?.message);
      }

      // 2) Carregar evento com aiConfig
      let eventRow: any = null;
      try {
        let q = admin.from('events').select('id, title, "aiConfig", "landingPageConfig"');
        if (eventId) q = q.eq('id', eventId);
        else q = q.not('aiConfig', 'is', null).limit(1);
        const { data: rows } = await q;
        eventRow = rows && rows.length > 0 ? rows[0] : null;
      } catch (e: any) {
        console.warn('[webhook] lookup event error:', e?.message);
      }

      if (!eventRow) {
        console.warn('[webhook] nenhum evento com aiConfig encontrado');
        return;
      }

      const aiConfig = eventRow.aiConfig || {};
      if (aiConfig.enabled === false) return;

      const eventTitle = eventRow.title || 'BP Eventos';
      const eventLocation =
        eventRow.landingPageConfig?.venueName ||
        aiConfig.venueAddress ||
        '';

      // 3) Chamar a IA (Lucy por padrão; .env LUCY_CLIENT_API_KEY)
      const systemPrompt = buildConciergeSystemPrompt(eventTitle, eventLocation, aiConfig);
      const provider = (process.env.AI_PROVIDER as AiProviderConfig['provider']) || 'lucy';
      const config: AiProviderConfig = {
        provider,
        baseUrl: process.env.LUCY_API_URL || 'http://localhost:8080',
        model: process.env.AI_MODEL || '',
      };

      const messages: AiChatMessage[] = [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: guestName ? `${guestName}: ${userMessage}` : userMessage },
      ];

      let reply: string;
      try {
        reply = await chatWithProvider(config, messages, { temperature: 0.4, maxTokens: 600 });
      } catch (aiErr: any) {
        console.error('[webhook] IA error:', aiErr?.message);
        reply = aiConfig.fallbackMessage || 'Olá! No momento não consegui processar sua dúvida. Por favor, tente novamente em instantes ou procure a recepção do evento.';
      }

      if (!reply || !reply.trim()) return;

      // 4) Responder via Evolution API
      const evoUrl = (process.env.EVOLUTION_URL || 'http://localhost:8081').replace(/\/+$/, '');
      const evoKey = process.env.EVOLUTION_API_KEY || '';
      const evoInstance = process.env.EVOLUTION_INSTANCE || 'bp-eventos';

      const sendRes = await fetch(`${evoUrl}/message/sendText/${evoInstance}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(evoKey ? { apikey: evoKey } : {}),
        },
        body: JSON.stringify({
          number: phone,
          text: reply,
        }),
        signal: AbortSignal.timeout(30_000),
      });

      if (!sendRes.ok) {
        const t = await sendRes.text().catch(() => '');
        console.error(`[webhook] sendText failed ${sendRes.status}: ${t.substring(0, 200)}`);
      } else {
        console.log(`[webhook] resposta enviada para ${phone}`);
      }
    } catch (err: any) {
      console.error('[webhook] error:', err?.message);
    }
  });

  // 3. Robust WhatsApp Dispatch Proxy Endpoint (Handles Z-API and Evolution API)
  app.post('/api/dispatch/whatsapp', async (req, res) => {
    try {
      const {
        gatewayUrl,
        gatewayToken,
        gatewayInstance,
        zapiInstanceId,
        zapiToken,
        zapiClientToken,
        phone,
        message,
        imageDataUrl,
        format
      } = req.body;

      // Fallback: usa Evolution API do .env quando o body não traz config
      const envEvolutionUrl = process.env.EVOLUTION_URL || '';
      const envEvolutionInstance = process.env.EVOLUTION_INSTANCE || 'bp-eventos';
      const envEvolutionKey = process.env.EVOLUTION_API_KEY || '';
      const effGatewayUrl = gatewayUrl || (envEvolutionUrl ? `${envEvolutionUrl}/message/sendText` : '');
      const effGatewayToken = gatewayToken || envEvolutionKey;
      const effGatewayInstance = gatewayInstance || envEvolutionInstance;

      if (!effGatewayUrl && (!zapiInstanceId || !zapiToken)) {
        return res.status(400).json({ success: false, error: 'Configuração do Gateway não informada. Preencha os campos da Z-API ou Evolution API.' });
      }
      if (!phone) {
        return res.status(400).json({ success: false, error: 'Telefone do destinatário não informado' });
      }

      // Format clean phone with DDI 55 if needed
      let cleanPhone = String(phone).replace(/\D/g, '');
      if (cleanPhone.length === 10 || cleanPhone.length === 11) {
        cleanPhone = `55${cleanPhone}`;
      }

      const isImage = format === 'card_image' && !!imageDataUrl;

      // Check if it's Z-API
      const isZApi = !!(zapiInstanceId && zapiToken) || (effGatewayUrl && effGatewayUrl.includes('z-api.io'));
      const isEvolution = !isZApi && (effGatewayUrl && (effGatewayUrl.includes('/message/') || effGatewayUrl.includes('evolution') || effGatewayUrl.includes('8081') || !effGatewayUrl.includes('send-')));

      if (isZApi) {
        let instanceId = (zapiInstanceId || '').trim();
        let token = (zapiToken || '').trim();
        let clientToken = (zapiClientToken || effGatewayToken || '').trim();

        // If instanceId or token were not provided separately, parse from gatewayUrl
        if ((!instanceId || !token) && effGatewayUrl) {
          const match = effGatewayUrl.match(/\/instances\/([^\/]+)\/token\/([^\/]+)/);
          if (match) {
            instanceId = instanceId || match[1];
            token = token || match[2];
          }
        }

        if (!instanceId || !token) {
          return res.status(400).json({
            success: false,
            error: 'ID da Instância e Token da Instância da Z-API são obrigatórios.',
          });
        }

        const endpoint = isImage ? 'send-image' : 'send-text';
        const targetUrl = `https://api.z-api.io/instances/${instanceId}/token/${token}/${endpoint}`;

        let payload: any = {};
        if (isImage) {
          payload = {
            phone: cleanPhone,
            image: imageDataUrl,
            caption: message || '',
          };
        } else {
          payload = {
            phone: cleanPhone,
            message: message || '',
          };
        }

        let headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };

        if (clientToken && clientToken.length > 3) {
          headers['Client-Token'] = clientToken;
        }

        let apiRes = await fetch(targetUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });

        let resText = await apiRes.text();

        // Se retornar erro de client-token e enviamos um header, tenta uma vez sem header
        if (!apiRes.ok && headers['Client-Token'] && resText.includes('client-token is not configured')) {
          delete headers['Client-Token'];
          apiRes = await fetch(targetUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(payload),
          });
          resText = await apiRes.text();
        }

        // Se o envio de imagem falhar na Z-API (por restrição de plano, payload base64 ou timeout), faz fallback automático para texto puro
        if (!apiRes.ok && isImage) {
          console.warn('Envio de imagem falhou na Z-API, realizando fallback automático para texto puro...');
          const fallbackTextUrl = `https://api.z-api.io/instances/${instanceId}/token/${token}/send-text`;
          const fallbackPayload = {
            phone: cleanPhone,
            message: message || '',
          };
          const fallbackRes = await fetch(fallbackTextUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify(fallbackPayload),
          });
          if (fallbackRes.ok) {
            apiRes = fallbackRes;
            resText = await fallbackRes.text();
          }
        }

        if (!apiRes.ok) {
          let errorMsg = `Erro na Z-API (${apiRes.status}): ${resText.substring(0, 200)}`;
          if (resText.includes('client-token is not configured')) {
            errorMsg = `A sua conta da Z-API exige o "Client-Token" de segurança. No painel da Z-API, acesse o menu de Segurança (ou clique no seu perfil > Segurança), copie o "Token de Segurança da Conta (Client-Token)" e cole no campo "Client-Token".`;
          } else if (resText.includes('invalid token') || resText.includes('Instance not found')) {
            errorMsg = `Instância ou Token não encontrados na Z-API (${resText.trim()}). Verifique o ID da Instância e Token no painel da Z-API.`;
          } else if (resText.includes('expired') || resText.includes('subscription') || resText.includes('plano')) {
            errorMsg = `A licença/assinatura da instância Z-API expirou ou não está ativa no painel da Z-API (${resText.trim()}).`;
          }
          return res.status(apiRes.status).json({
            success: false,
            error: errorMsg,
          });
        }

        let resJson = {};
        try {
          resJson = JSON.parse(resText);
        } catch {
          resJson = { status: 'sent', raw: resText };
        }

        return res.json({ success: true, data: resJson });
      } else if (isEvolution) {
        let targetUrl = (effGatewayUrl || '').trim();
        const cleanBase = targetUrl.replace(/\/message\/(sendText|sendMedia)(\/.*)?$/, '').replace(/\/+$/, '');
        const instance = (effGatewayInstance || 'default').trim();
        const apiKey = (effGatewayToken || '').replace(/^Bearer\s+/i, '').trim();

        let headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };

        if (apiKey) {
          headers['apikey'] = apiKey;
        }

        let payload: any = {};
        if (isImage) {
          targetUrl = `${cleanBase}/message/sendMedia/${instance}`;
          // Evolution API aceita URL ou base64 puro (sem prefixo data:)
          const mediaBase64 = (imageDataUrl || '').replace(/^data:image\/[a-z]+;base64,/, '');
          payload = {
            number: cleanPhone,
            media: mediaBase64,
            mediatype: 'image',
            caption: message || '',
            options: {
              delay: 1200,
              presence: 'composing',
            },
          };
        } else {
          targetUrl = `${cleanBase}/message/sendText/${instance}`;
          payload = {
            number: cleanPhone,
            text: message || '',
            options: {
              delay: 1200,
              presence: 'composing',
              linkPreview: true,
            },
          };
        }

        const apiRes = await fetch(targetUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });

        const resText = await apiRes.text();
        if (!apiRes.ok) {
          return res.status(apiRes.status).json({
            success: false,
            error: `Erro na Evolution API (${apiRes.status}): ${resText.substring(0, 200)}`,
          });
        }

        let resJson = {};
        try {
          resJson = JSON.parse(resText);
        } catch {
          resJson = { status: 'sent', raw: resText };
        }

        return res.json({ success: true, data: resJson });
      } else {
        // Generic Webhook POST
        let targetUrl = (effGatewayUrl || '').trim();
        let headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };

        if (effGatewayToken) {
          headers['Authorization'] = effGatewayToken.startsWith('Bearer ') ? effGatewayToken : `Bearer ${effGatewayToken}`;
          headers['apikey'] = effGatewayToken;
        }

        const payload = {
          phone: cleanPhone,
          number: cleanPhone,
          message: message || '',
          text: message || '',
          image: imageDataUrl || undefined,
          media: imageDataUrl || undefined,
        };

        const apiRes = await fetch(targetUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });

        const resText = await apiRes.text();
        if (!apiRes.ok) {
          return res.status(apiRes.status).json({
            success: false,
            error: `Erro no Gateway (${apiRes.status}): ${resText.substring(0, 200)}`,
          });
        }

        return res.json({ success: true, data: { status: 'sent', raw: resText } });
      }
    } catch (err: any) {
      console.error('Dispatch error:', err);
      return res.status(500).json({
        success: false,
        error: err.message || 'Falha interna ao disparar mensagem',
      });
    }
  });

  // 4. Proxy para Baileys (evita CORS)
  app.all('/api/baileys/*', async (req, res) => {
    try {
      const service = getMessageService();
      const serverUrl = (service as any).channelConfig?.whatsapp?.serverUrl || 'http://localhost:3000';
      const baileysPath = req.path.replace('/api/baileys', '');
      const url = `${serverUrl}${baileysPath}`;
      
      const fetchOptions: any = {
        method: req.method,
        headers: { 'Content-Type': 'application/json' },
      };
      
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        fetchOptions.body = JSON.stringify(req.body);
      }

      const response = await fetch(url, fetchOptions);
      const data = await response.json();
      res.json(data);
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  });

  // 5. Canais de Envio - WhatsApp Baileys
  app.get('/api/channels', (req, res) => {
    try {
      const service = getMessageService();
      res.json({ 
        success: true, 
        channels: [{
          id: 'whatsapp',
          name: 'WhatsApp (Baileys)',
          configured: service.isConfigured(),
        }]
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Status + QR da instância Evolution (para reconectar o WhatsApp pelo app)
  const evoBase = () => (process.env.EVOLUTION_URL || 'http://localhost:8081').replace(/\/+$/, '');
  const evoHeaders = () => ({
    apikey: process.env.EVOLUTION_API_KEY || '',
    'Content-Type': 'application/json',
  });

  app.get('/api/whatsapp/status', async (_req, res) => {
    try {
      const instance = process.env.EVOLUTION_INSTANCE || 'bp-eventos';
      const r = await fetch(`${evoBase()}/instance/connectionState/${instance}`, {
        headers: evoHeaders(),
        signal: AbortSignal.timeout(10_000),
      });
      const data = await r.json().catch(() => ({}));
      const state = data?.instance?.state || data?.state || 'unknown';
      res.json({ success: true, state, open: state === 'open' });
    } catch (err: any) {
      res.json({ success: false, state: 'disconnected', open: false, error: err.message });
    }
  });

  app.post('/api/whatsapp/qr', async (_req, res) => {
    try {
      const instance = process.env.EVOLUTION_INSTANCE || 'bp-eventos';

      const st = await fetch(`${evoBase()}/instance/connectionState/${instance}`, {
        headers: evoHeaders(),
        signal: AbortSignal.timeout(8_000),
      }).then((r) => r.json()).catch(() => ({}));
      const state = st?.instance?.state || 'unknown';

      // Reconexão (troca de aparelho): desconecta a sessão antiga e gera QR novo
      if (state === 'open' || state === 'connecting') {
        await fetch(`${evoBase()}/instance/logout/${instance}`, {
          method: 'DELETE',
          headers: evoHeaders(),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null);
        // espera a sessão cair
        await new Promise((r) => setTimeout(r, 1500));
      }

      const r = await fetch(`${evoBase()}/instance/connect/${instance}`, {
        method: 'POST',
        headers: evoHeaders(),
        signal: AbortSignal.timeout(20_000),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        return res.status(502).json({ success: false, error: data?.message || `Evolution ${r.status}` });
      }
      let qr = data.base64 || '';
      if (qr && qr.startsWith('data:')) qr = qr.split(',').slice(1).join(',');
      if (!qr) {
        return res.status(502).json({ success: false, error: 'A Evolution não retornou QR. Tente de novo em instantes.' });
      }
      res.json({ success: true, open: false, qrBase64: qr, pairingCode: data.pairingCode || null });
    } catch (err: any) {
      res.status(502).json({ success: false, error: err.message || 'Falha ao gerar QR da Evolution.' });
    }
  });

  app.post('/api/channels/config', (req, res) => {
    try {
      const service = getMessageService();
      service.updateConfig(req.body);
      res.json({ success: true, message: 'Configuração atualizada' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/channels/test', async (req, res) => {
    try {
      const service = getMessageService();
      const status = await service.checkBaileysStatus();
      res.json({ success: status.online, error: status.error });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 6. Broadcasts
  app.post('/api/broadcasts', async (req, res) => {
    try {
      const service = getMessageService();
      const broadcastId = await service.createBroadcast(req.body);
      res.json({ success: true, broadcastId });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/broadcasts/:id/start', async (req, res) => {
    try {
      const service = getMessageService();
      await service.startBroadcast(req.params.id);
      res.json({ success: true, message: 'Broadcast iniciado' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/broadcasts/:id/pause', async (req, res) => {
    try {
      const service = getMessageService();
      service.pauseBroadcast(req.params.id);
      res.json({ success: true, message: 'Broadcast pausado' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/broadcasts/:id/resume', async (req, res) => {
    try {
      const service = getMessageService();
      service.resumeBroadcast(req.params.id);
      res.json({ success: true, message: 'Broadcast retomado' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/broadcasts/:id/cancel', async (req, res) => {
    try {
      const service = getMessageService();
      service.cancelBroadcast(req.params.id);
      res.json({ success: true, message: 'Broadcast cancelado' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7. SSE para progresso em tempo real
  app.get('/api/broadcasts/:id/stream', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });

    const service = getMessageService();

    const onProgress = (data: any) => {
      if (data.broadcastId === req.params.id) {
        res.write(`data: ${JSON.stringify({ type: 'progress', data })}\n\n`);
      }
    };

    const onAlert = (data: any) => {
      if (data.broadcastId === req.params.id) {
        res.write(`data: ${JSON.stringify({ type: 'alert', data })}\n\n`);
      }
    };

    const onComplete = () => {
      res.write(`data: ${JSON.stringify({ type: 'complete' })}\n\n`);
      res.end();
    };

    service.on('progress', onProgress);
    service.on('alert', onAlert);
    service.on('complete', onComplete);

    req.on('close', () => {
      service.off('progress', onProgress);
      service.off('alert', onAlert);
      service.off('complete', onComplete);
    });
  });

  // Initialize MessageService (Evolution API self-hosted)
  const defaultConfig: ChannelConfig = {
    whatsapp: {
      enabled: true,
      serverUrl:
        process.env.EVOLUTION_URL ||
        process.env.BAILEYS_SERVER_URL ||
        'http://localhost:8080',
      sessionName:
        process.env.EVOLUTION_INSTANCE ||
        process.env.BAILEYS_SESSION ||
        'bp-eventos',
      delayMin: 15,
      delayMax: 45,
      maxRetries: 3,
    },
  };

  getMessageService(defaultConfig);
  console.log('✅ MessageService (Evolution API) initialized');

  // 9. Auth, Team Admin & Public RSVP routes
  registerAuthRoutes(app);

  // Vite middleware for development vs static build in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GuestGate QR Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
