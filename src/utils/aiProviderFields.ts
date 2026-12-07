import { AiProvider, AiProviderConfig } from '../types';

export const LUCY_DEFAULT_URL = (import.meta as any).env?.VITE_LUCY_API_URL || 'http://localhost:8080';
export const HUB_KEY_STORAGE = 'eventos_client_ai_api_key';

export const DEFAULT_MODELS: Record<string, string> = {
  groq: 'openai/gpt-oss-120b',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  custom: '',
  lucy: '',
};

export function isValidHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test((value || '').trim());
}

// Troca de provedora → limpa campos do modo anterior (padrão SESMT/RH):
// - p/ lucy: apiKey = chave do Hub (campo atual se já era lucy, senão o que foi salvo em
//   eventos_client_ai_api_key) — nunca vaza a chave de outra provedora; model='' (Lucy escolhe);
//   baseUrl = atual se for URL válida, senão default (nunca token/lixo).
// - p/ online: apiKey='' (chave é da provedora, repreencher); model=default da provedora;
//   baseUrl='' (mantém só se custom e URL válida).
export function resetProviderFields(prev: AiProviderConfig, next: AiProvider): AiProviderConfig {
  const current = prev || { provider: 'lucy' as AiProvider, apiKey: '', model: '', baseUrl: '' };
  if (next === 'lucy') {
    const hubKey = (localStorage.getItem(HUB_KEY_STORAGE) || '').trim();
    const apiKey = current.provider === 'lucy' ? (current.apiKey || '') : hubKey;
    const baseUrl = isValidHttpUrl(current.baseUrl || '') ? (current.baseUrl || '').trim() : LUCY_DEFAULT_URL;
    return { provider: 'lucy', apiKey, model: '', baseUrl };
  }
  const baseUrl = next === 'custom' && isValidHttpUrl(current.baseUrl || '') ? (current.baseUrl || '').trim() : '';
  return { provider: next, apiKey: '', model: DEFAULT_MODELS[next] ?? '', baseUrl };
}
