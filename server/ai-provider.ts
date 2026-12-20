import { GoogleGenAI } from '@google/genai';

export type AiProvider = 'groq' | 'openai' | 'gemini' | 'lucy' | 'custom';

export interface AiProviderConfig {
  provider: AiProvider;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const OPENAI_COMPAT_BASE: Record<string, string> = {
  groq: 'https://api.groq.com/openai/v1',
  openai: 'https://api.openai.com/v1',
};

const DEFAULT_MODEL: Record<string, string> = {
  groq: 'openai/gpt-oss-120b',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  custom: '',
  lucy: '',
};

function buildLucyMessage(messages: AiChatMessage[]): string {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const conversation = messages
    .filter((m) => m.role !== 'system')
    .map((m) => `${m.role === 'user' ? 'Convidado' : 'Concierge'}: ${m.content}`)
    .join('\n');
  return system ? `${system}\n\n${conversation}` : conversation;
}

async function chatOpenAiCompatible(
  config: AiProviderConfig,
  messages: AiChatMessage[],
  temperature: number,
  maxTokens: number
): Promise<string> {
  const base = (config.baseUrl || OPENAI_COMPAT_BASE[config.provider] || '').replace(/\/+$/, '');
  if (!base) throw new Error('BaseUrl não configurada para o provedor custom.');
  if (!/^https?:\/\//i.test(base)) {
    throw new Error('URL da API inválida — precisa começar com http:// ou https://.');
  }
  if (!config.apiKey && config.provider !== 'custom') {
    throw new Error('API Key não configurada.');
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model: config.model || DEFAULT_MODEL[config.provider],
      messages,
      temperature,
      max_tokens: maxTokens,
    }),
    signal: AbortSignal.timeout(60_000),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({} as any));
    throw new Error(err?.error?.message || `Erro ${res.status} na API de IA`);
  }

  const data = await res.json();
  const reply = data.choices?.[0]?.message?.content;
  if (!reply) throw new Error('Resposta vazia da API de IA');
  return reply;
}

async function chatGemini(
  config: AiProviderConfig,
  messages: AiChatMessage[],
  temperature: number,
  maxTokens: number
): Promise<string> {
  const apiKey = config.apiKey || process.env.GEMINI_API_KEY || '';
  if (!apiKey) throw new Error('API Key do Gemini não configurada.');

  const ai = new GoogleGenAI({ apiKey });
  const systemText = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');

  const response = await ai.models.generateContent({
    model: config.model || DEFAULT_MODEL.gemini,
    contents: messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
    config: {
      ...(systemText ? { systemInstruction: systemText } : {}),
      temperature,
      maxOutputTokens: maxTokens,
    },
  });

  const reply = response.text;
  if (!reply) throw new Error('Resposta vazia do Gemini');
  return reply;
}

async function chatLucy(
  config: AiProviderConfig,
  messages: AiChatMessage[]
): Promise<string> {
  const base = (config.baseUrl || 'http://localhost:8080').replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(base)) {
    throw new Error('URL da Lucy inválida — precisa começar com http:// ou https://.');
  }
  // Chave vem do .env do servidor (seguro); a do body é só fallback legado
  const key = ((config.apiKey || '').trim()) || ((process.env.LUCY_CLIENT_API_KEY || '').trim());
  if (!key) {
    throw new Error('Chave do Hub não configurada no servidor (.env LUCY_CLIENT_API_KEY)');
  }

  const timeoutMs = (() => {
    const v = Number(process.env.AI_CHAT_TIMEOUT_MS);
    return Number.isFinite(v) && v > 0 ? v : 45_000;
  })();

  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Client-API-Key': key,
    },
    body: JSON.stringify({ message: buildLucyMessage(messages), session: 'ctrleventos' }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Chave de API ausente ou inválida. Vá em Configurações → IA.');
  }
  if (!res.ok) throw new Error(`Lucy API retornou ${res.status}`);

  const data = await res.json();
  const reply = data.response || data.reply;
  if (!reply) throw new Error('Resposta vazia da Lucy');
  return reply;
}

export async function chatWithProvider(
  config: AiProviderConfig,
  messages: AiChatMessage[],
  opts: { temperature?: number; maxTokens?: number } = {}
): Promise<string> {
  const temperature = opts.temperature ?? 0.7;
  const maxTokens = opts.maxTokens ?? 1024;
  const provider = config.provider || 'lucy';

  switch (provider) {
    case 'gemini':
      return chatGemini(config, messages, temperature, maxTokens);
    case 'lucy':
      return chatLucy(config, messages);
    case 'groq':
    case 'openai':
    case 'custom':
      return chatOpenAiCompatible(config, messages, temperature, maxTokens);
    default:
      throw new Error(`Provedor de IA desconhecido: ${provider}`);
  }
}
