import { describe, it, expect, beforeEach } from 'vitest';
import { resetProviderFields, isValidHttpUrl, LUCY_DEFAULT_URL, HUB_KEY_STORAGE, DEFAULT_MODELS } from '../utils/aiProviderFields';
import { AiProviderConfig } from '../types';

describe('resetProviderFields (troca de provedora limpa campos do modo anterior)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('groq → lucy: NÃO vaza a apiKey da Groq; model limpo; baseUrl default', () => {
    const groq: AiProviderConfig = { provider: 'groq', apiKey: 'gsk_SUPER_SECRET', model: 'openai/gpt-oss-120b', baseUrl: '' };
    const r = resetProviderFields(groq, 'lucy');
    expect(r.provider).toBe('lucy');
    expect(r.apiKey).not.toContain('gsk_SUPER_SECRET');
    expect(r.model).toBe('');
    expect(r.baseUrl).toBe(LUCY_DEFAULT_URL);
  });

  it('groq → lucy com hub key salva: restaura a chave do Hub (espelho SESMT)', () => {
    localStorage.setItem(HUB_KEY_STORAGE, 'EVT-chave-do-hub');
    const groq: AiProviderConfig = { provider: 'groq', apiKey: 'gsk_x', model: 'm', baseUrl: '' };
    const r = resetProviderFields(groq, 'lucy');
    expect(r.apiKey).toBe('EVT-chave-do-hub');
  });

  it('lucy → lucy (re-seleção): mantém a chave do Hub digitada', () => {
    const lucy: AiProviderConfig = { provider: 'lucy', apiKey: 'EVT-1', model: '', baseUrl: 'http://localhost:8080' };
    const r = resetProviderFields(lucy, 'lucy');
    expect(r.apiKey).toBe('EVT-1');
  });

  it('lucy → groq: apiKey zerada (chave do Hub não vira Bearer); model default; baseUrl limpa', () => {
    const lucy: AiProviderConfig = { provider: 'lucy', apiKey: 'EVT-chave-do-hub', model: '', baseUrl: 'http://localhost:8080' };
    const r = resetProviderFields(lucy, 'groq');
    expect(r.provider).toBe('groq');
    expect(r.apiKey).toBe('');
    expect(r.model).toBe(DEFAULT_MODELS.groq);
    expect(r.baseUrl).toBe('');
  });

  it('lucy → custom com baseUrl válida: mantém; → gemini: zera', () => {
    const lucy: AiProviderConfig = { provider: 'lucy', apiKey: 'EVT-1', model: '', baseUrl: 'https://api.exemplo.com/v1' };
    expect(resetProviderFields(lucy, 'custom').baseUrl).toBe('https://api.exemplo.com/v1');
    expect(resetProviderFields(lucy, 'gemini').baseUrl).toBe('');
  });

  it('nunca deixa baseUrl = token/lixo (URL inválida cai no default/vazio)', () => {
    const lixo: AiProviderConfig = { provider: 'groq', apiKey: 'gsk_1', model: 'm', baseUrl: 'EVT-token-lixo' };
    expect(resetProviderFields(lixo, 'lucy').baseUrl).toBe(LUCY_DEFAULT_URL);
    expect(resetProviderFields(lixo, 'custom').baseUrl).toBe('');
  });

  it('prev ausente → defaults lucy', () => {
    const r = resetProviderFields(undefined as any, 'lucy');
    expect(r).toEqual({ provider: 'lucy', apiKey: '', model: '', baseUrl: LUCY_DEFAULT_URL });
  });
});

describe('isValidHttpUrl', () => {
  it('aceita http/https, rejeita token/lixo', () => {
    expect(isValidHttpUrl('http://localhost:8080')).toBe(true);
    expect(isValidHttpUrl('https://ea.tailc7276e.ts.net')).toBe(true);
    expect(isValidHttpUrl('EVT-abc123')).toBe(false);
    expect(isValidHttpUrl('lucy-abc/chat/completions')).toBe(false);
    expect(isValidHttpUrl('')).toBe(false);
  });
});
