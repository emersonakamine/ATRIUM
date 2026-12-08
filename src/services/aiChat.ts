import { apiFetch } from './api';
import { AiProviderConfig } from '../types';

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export async function aiChat(
  config: AiProviderConfig,
  messages: AiChatMessage[],
  opts: { temperature?: number; maxTokens?: number; timeoutMs?: number } = {}
): Promise<string> {
  const res = await apiFetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: config.provider,
      // Lucy: chave vive no .env do servidor — navegador nunca envia
      apiKey: config.provider === 'lucy' ? '' : config.apiKey,
      model: config.model,
      baseUrl: config.baseUrl,
      messages,
      temperature: opts.temperature,
      maxTokens: opts.maxTokens,
    }),
    signal: opts.timeoutMs ? AbortSignal.timeout(opts.timeoutMs) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.reply) {
    throw new Error(data.error || `Erro ${res.status} ao consultar a IA`);
  }
  return data.reply as string;
}

export function aiProviderLabel(config: AiProviderConfig): string {
  switch (config.provider) {
    case 'lucy':
      return 'Lucy';
    case 'gemini':
      return 'Gemini';
    case 'openai':
      return 'OpenAI';
    case 'custom':
      return 'API Personalizada';
    case 'groq':
    default:
      return 'Groq AI';
  }
}
