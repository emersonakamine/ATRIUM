import React from 'react';
import { AppSettings, AiProvider, AiProviderConfig } from '../types';
import { aiChat, aiProviderLabel } from '../services/aiChat';
import { apiFetch } from '../services/api';
import { LUCY_DEFAULT_URL, HUB_KEY_STORAGE, isValidHttpUrl, resetProviderFields } from '../utils/aiProviderFields';
import { 
  Settings, 
  Key, 
  Save, 
  CheckCircle2, 
  Eye, 
  EyeOff, 
  Bot, 
  AlertCircle,
  Sparkles,
  MessageSquare,
  Zap,
  Link,
  Shield,
  QrCode,
  RefreshCw,
  Wifi,
  WifiOff
} from 'lucide-react';

interface AdminSettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
}

const GROQ_MODELS = [
  { id: 'openai/gpt-oss-120b', name: 'GPT OSS 120B (Recomendado)', description: 'Modelo open-weight da OpenAI, 120B params, excelente qualidade' },
  { id: 'openai/gpt-oss-20b', name: 'GPT OSS 20B (Ultra-rápido)', description: '1000 t/s, ideal para respostas rápidas e alta demanda' },
];

const AI_PROVIDERS: { id: AiProvider; name: string; description: string; keyUrl?: string; keyHint: string; needsKey: boolean }[] = [
  { id: 'lucy', name: 'Lucy Hub (padrão)', description: 'Sua assistente Lucy. Chave protegida no servidor — sem chave no navegador.', keyHint: '', needsKey: false },
  { id: 'groq', name: 'Groq (Gratuito)', description: 'Rápida e gratuita. Ideal para começar.', keyUrl: 'https://console.groq.com', keyHint: 'gsk_...', needsKey: true },
  { id: 'openai', name: 'OpenAI (ChatGPT)', description: 'Modelos GPT oficiais da OpenAI.', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-...', needsKey: true },
  { id: 'gemini', name: 'Google Gemini', description: 'Modelos Gemini do Google AI Studio.', keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza...', needsKey: true },
  { id: 'custom', name: 'API Personalizada (OpenAI-compatível)', description: 'Qualquer endpoint compatível: OpenRouter, Ollama, LM Studio, etc.', keyHint: 'sk-... (se exigir)', needsKey: false },
];

const PROVIDER_MODELS: Record<string, string[]> = {
  gemini: ['gemini-2.5-flash', 'gemini-2.5-pro'],
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  custom: [],
  lucy: [],
};

/** Card WhatsApp: status da instância Evolution + botão pra gerar QR de conexão */
const WhatsAppQrCard: React.FC = () => {
  const [state, setState] = React.useState<string>('checking');
  const [qr, setQr] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [countdown, setCountdown] = React.useState(0);

  const checkStatus = React.useCallback(async () => {
    try {
      const r = await apiFetch('/api/whatsapp/status');
      const body = await r.json().catch(() => ({}));
      setState(body.state || 'unknown');
      if (body.open) setQr(null);
    } catch {
      setState('disconnected');
    }
  }, []);

  React.useEffect(() => { checkStatus(); }, [checkStatus]);

  // QR expira em ~20s — faz contagem regressiva
  React.useEffect(() => {
    if (!qr || countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [qr, countdown]);

  const generateQr = async () => {
    if (isOpen && !confirm('Vai desconectar o WhatsApp atual pra gerar um QR novo (troca de aparelho). Continuar?')) return;
    setBusy(true);
    setError('');
    setQr(null);
    try {
      const r = await apiFetch('/api/whatsapp/qr', { method: 'POST' });
      const body = await r.json().catch(() => ({}));
      if (!r.ok || !body.success) {
        setError(body.error || 'Não foi possível gerar o QR. Tente de novo.');
        checkStatus();
      } else if (body.qrBase64) {
        setQr(body.qrBase64);
        setCountdown(20);
        setState('connecting');
      } else {
        setError('A Evolution não retornou QR. Tente de novo em instantes.');
      }
    } catch (e: any) {
      setError(e?.message || 'Falha de comunicação com o servidor.');
    } finally {
      setBusy(false);
    }
  };

  const isOpen = state === 'open';

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
      <div className="p-5 bg-gradient-to-r from-emerald-50 to-teal-50">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">WhatsApp (Evolution)</h3>
            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
              isOpen
                ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                : state === 'checking'
                ? 'bg-slate-100 text-slate-500 border-slate-200'
                : 'bg-amber-100 text-amber-700 border-amber-200'
            }`}>
              {isOpen ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              <span>{isOpen ? 'Conectado' : state === 'checking' ? 'Verificando…' : 'Desconectado'}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={generateQr}
            disabled={busy}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-xs"
          >
            {busy ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Gerando…</span>
              </>
            ) : (
              <>
                <QrCode className="w-3.5 h-3.5" />
                <span>{isOpen ? 'Reconectar / Novo QR' : 'Gerar QR Code'}</span>
              </>
            )}
          </button>
        </div>
        <p className="text-[11px] text-slate-500 mt-1.5">
          Trocou de celular? Gere o QR e escaneie com <strong>WhatsApp → Aparelhos conectados → Conectar aparelho</strong>.
          Convites e respostas do concierge usam esta conexão.
        </p>
      </div>

      {error && (
        <div className="px-5 py-2.5 bg-red-50 border-t border-red-100 text-[11px] font-semibold text-red-600 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {qr && (
        <div className="p-5 border-t border-slate-100 flex flex-col items-center gap-3">
          <div className="bg-white p-3 rounded-2xl border-2 border-slate-200 shadow-sm">
            <img src={`data:image/png;base64,${qr}`} alt="QR Code WhatsApp" className="w-56 h-56" />
          </div>
          <div className="text-center space-y-1">
            <p className="text-xs font-bold text-slate-800">
              Escaneie no seu celular: WhatsApp → Aparelhos conectados → Conectar aparelho
            </p>
            <p className="text-[11px] text-slate-500">
              {countdown > 0 ? (
                <span className="text-amber-600 font-semibold">QR expira em {countdown}s — escaneie agora</span>
              ) : (
                <span className="text-red-500 font-semibold">QR expirou — gere outro</span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={generateQr}
            disabled={busy}
            className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Gerar novo QR</span>
          </button>
        </div>
      )}
    </div>
  );
};

export const AdminSettingsView: React.FC<AdminSettingsViewProps> = ({
  settings,
  onUpdateSettings,
}) => {
  const [localSettings, setLocalSettings] = React.useState<AppSettings>(settings);
  const [showApiKey, setShowApiKey] = React.useState(false);
  const [saveSuccess, setSaveSuccess] = React.useState(false);
  const [saveError, setSaveError] = React.useState('');
  const [testStatus, setTestStatus] = React.useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [testMessage, setTestMessage] = React.useState('');
  // Ensure channelConfig exists with defaults
  const channelConfig = localSettings.channelConfig || {
    whatsapp: {
      enabled: true,
      serverUrl: 'http://localhost:3001',
      sessionName: 'default',
      delayMin: 15,
      delayMax: 45,
      maxRetries: 3,
    },
  };

  React.useEffect(() => {
    setLocalSettings(settings);
  }, [settings]);

  const handleSave = () => {
    const ai = localSettings.ai || { provider: 'lucy' as AiProvider, apiKey: '', model: '', baseUrl: LUCY_DEFAULT_URL };
    const baseUrl = (ai.baseUrl || '').trim();
    if (ai.provider === 'custom' && !baseUrl) {
      setSaveError('Base URL é obrigatória na provedora "Outra".');
      return;
    }
    if (baseUrl && !isValidHttpUrl(baseUrl)) {
      setSaveError('URL precisa começar com http:// ou https://');
      return;
    }
    // Remove legados groqApiKey/groqModel do objeto salvo (migração no load do App)
    const { groqApiKey: _legacyKey, groqModel: _legacyModel, ...rest } = localSettings;
    // Lucy: chave NÃO fica no navegador — limpa qualquer resquício legado
    const aiSafe = ai.provider === 'lucy' ? { ...ai, apiKey: '' } : ai;
    const toSave: AppSettings = { ...rest, ai: { ...aiSafe, baseUrl } };
    onUpdateSettings(toSave);
    try {
      if (ai.provider === 'lucy') {
        localStorage.removeItem(HUB_KEY_STORAGE);
      } else {
        localStorage.setItem(HUB_KEY_STORAGE, (ai.apiKey || '').trim());
      }
    } catch { /* storage indisponível */ }
    setSaveError('');
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 3000);
  };

  const updateChannel = (field: string, value: any) => {
    setLocalSettings(prev => ({
      ...prev,
      channelConfig: {
        ...channelConfig,
        whatsapp: {
          ...channelConfig.whatsapp,
          [field]: value,
        },
      },
    }));
  };

  const handleTestConnection = async () => {
    const ai = localSettings.ai || { provider: 'lucy' as AiProvider, apiKey: '', model: '', baseUrl: LUCY_DEFAULT_URL };
    const provider = ai.provider || 'lucy';
    const key = (ai.apiKey || '').trim();
    const baseUrl = (ai.baseUrl || '').trim();

    if (provider === 'lucy') {
      // Chave fica no servidor (.env) — navegador não precisa enviar
      if (baseUrl && !isValidHttpUrl(baseUrl)) {
        setTestStatus('error');
        setTestMessage('URL precisa começar com http:// ou https://');
        return;
      }
    } else {
      if (provider !== 'custom' && !key) {
        setTestStatus('error');
        setTestMessage('Chave de API ausente ou inválida. Vá em Configurações → IA.');
        return;
      }
      if (provider === 'custom' && !baseUrl) {
        setTestStatus('error');
        setTestMessage('Base URL é obrigatória na provedora "Outra".');
        return;
      }
      if (provider === 'custom' && baseUrl && !isValidHttpUrl(baseUrl)) {
        setTestStatus('error');
        setTestMessage('URL precisa começar com http:// ou https://');
        return;
      }
    }

    setTestStatus('testing');
    setTestMessage(`Testando conexão com ${aiProviderLabel(ai)}...`);

    try {
      // Backend: lucy 120s (Bonsai local é lento) / online 60s — margem p/ o erro do backend chegar
      const timeoutMs = provider === 'lucy' ? 135_000 : 75_000;
      await aiChat(ai, [{ role: 'user', content: 'Responda apenas: OK' }], { maxTokens: 10, timeoutMs });
      setTestStatus('success');
      setTestMessage('Conexão OK! Provedor de IA funcionando.');
    } catch (e: any) {
      setTestStatus('error');
      if (e?.name === 'TimeoutError') {
        setTestMessage('Tempo esgotado. A IA não respondeu a tempo.');
      } else {
        setTestMessage(e?.message || 'Erro de conexão. Verifique a configuração.');
      }
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto space-y-6 text-xs">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 rounded-xl bg-slate-800 text-white">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">Configurações Gerais do Sistema</h2>
            <p className="text-xs text-slate-500">Configure a API de IA, chaves de acesso e preferências globais.</p>
          </div>
        </div>
      </div>

      {/* AI Provider Configuration */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 bg-gradient-to-r from-indigo-50 to-purple-50">
          <div className="flex items-center gap-2">
            <Bot className="w-5 h-5 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">⚡ Inteligência Artificial</h3>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            A conversa vai para a provedora escolhida; se ela falhar, o app pode cair no Hub (Lucy). Em "Outra", plugue qualquer provedora futura (URL + chave) — sem atualizar o app.
          </p>
        </div>

        <div className="p-5 space-y-5">
          {/* Provider Selection */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5 text-indigo-600" />
              <span>Provedor de IA</span>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {AI_PROVIDERS.map((p) => (
                <label
                  key={p.id}
                  className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                    localSettings.ai?.provider === p.id
                      ? 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <input
                    type="radio"
                    name="ai-provider"
                    value={p.id}
                    checked={(localSettings.ai?.provider || 'lucy') === p.id}
                    onChange={() => setLocalSettings(prev => ({
                      ...prev,
                      ai: resetProviderFields(prev.ai, p.id),
                    }))}
                    className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                  />
                  <div>
                    <div className="text-[11px] font-bold text-slate-800">{p.name}</div>
                    <div className="text-[10px] text-slate-500">{p.description}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          {/* [LUCY] Base URL + Chave do Hub — nessa ordem */}
          {(localSettings.ai?.provider || 'lucy') === 'lucy' && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Link className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Base URL</span>
                </label>
                <input
                  type="text"
                  value={localSettings.ai?.baseUrl || ''}
                  onChange={(e) => setLocalSettings(prev => ({
                    ...prev,
                    ai: { ...(prev.ai || { provider: 'lucy', apiKey: '', model: '', baseUrl: LUCY_DEFAULT_URL }), baseUrl: e.target.value },
                  }))}
                  placeholder={LUCY_DEFAULT_URL}
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                <p className="text-[10px] text-slate-400 mt-1">URL da sua Lucy (padrão: {LUCY_DEFAULT_URL}).</p>
              </div>
              {/* Chave NÃO fica no navegador — fica no .env do servidor */}
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                <p className="text-[11px] text-emerald-800 font-semibold flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  ✓ Chave configurada no servidor — o navegador não armazena nem envia chave.
                </p>
                <p className="text-[10px] text-emerald-700/80 mt-1">
                  A chave do Hub fica apenas no arquivo .env do servidor (LUCY_CLIENT_API_KEY). Ninguém consegue ler pelo navegador.
                </p>
              </div>
            </div>
          )}

          {/* [ONLINE] API Key da provedora — nessa ordem */}
          {(localSettings.ai?.provider || 'lucy') !== 'lucy' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-indigo-600" />
                <span>
                  API Key da provedora
                  {!AI_PROVIDERS.find(p => p.id === (localSettings.ai?.provider || 'lucy'))?.needsKey && ' (opcional)'}
                </span>
              </label>
              <div className="relative">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  value={localSettings.ai?.apiKey || ''}
                  onChange={(e) => setLocalSettings(prev => ({
                    ...prev,
                    ai: { ...(prev.ai || { provider: 'lucy', apiKey: '', model: '', baseUrl: LUCY_DEFAULT_URL }), apiKey: e.target.value },
                  }))}
                  placeholder={AI_PROVIDERS.find(p => p.id === (localSettings.ai?.provider || 'lucy'))?.keyHint}
                  className="w-full p-2.5 pr-10 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {(localSettings.ai?.apiKey || '').trim() ? (
                  <p className="text-[10px] text-emerald-600 mt-1 font-semibold">✓ Chave configurada</p>
                ) : (
                  <p className="text-[10px] text-amber-600 mt-1 font-semibold">⚠ Sem chave — as respostas de IA estarão indisponíveis.</p>
                )}
                <p className="text-[10px] text-slate-400 mt-1">
                  Enviada como Bearer a cada chamada. Nunca vai para o bundle/git.
                {AI_PROVIDERS.find(p => p.id === (localSettings.ai?.provider || 'lucy'))?.keyUrl && (
                  <> Obtenha sua chave em{' '}
                    <a
                      href={AI_PROVIDERS.find(p => p.id === (localSettings.ai?.provider || 'lucy'))?.keyUrl}
                      target="_blank"
                      rel="noopener"
                      className="text-indigo-600 underline font-semibold"
                    >
                      {AI_PROVIDERS.find(p => p.id === (localSettings.ai?.provider || 'lucy'))?.keyUrl?.replace('https://', '')}
                    </a>
                  </>
                )}
              </p>
            </div>
          )}

          {/* Base URL — só no modo Custom */}
          {localSettings.ai?.provider === 'custom' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Link className="w-3.5 h-3.5 text-indigo-600" />
                <span>Base URL</span>
              </label>
              <input
                type="text"
                value={localSettings.ai?.baseUrl || ''}
                onChange={(e) => setLocalSettings(prev => ({
                  ...prev,
                  ai: { ...(prev.ai || { provider: 'custom', apiKey: '', model: '', baseUrl: '' }), baseUrl: e.target.value },
                }))}
                placeholder="https://api.seuprovedor.com/v1"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 font-mono text-[11px] focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              />
              <p className="text-[10px] text-slate-400 mt-1">
                Endpoint compatível com a API da OpenAI (termina em /v1). Precisa começar com http:// ou https://.
              </p>
            </div>
          )}

          {/* Model Selection - Groq (radio cards) */}
          {localSettings.ai?.provider === 'groq' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                <span>Modelo de IA</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {GROQ_MODELS.map((model) => (
                  <label
                    key={model.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                      localSettings.ai?.model === model.id
                        ? 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <input
                      type="radio"
                      name="ai-model"
                      value={model.id}
                      checked={localSettings.ai?.model === model.id}
                      onChange={(e) => setLocalSettings(prev => ({
                        ...prev,
                        ai: { ...(prev.ai || { provider: 'groq', apiKey: '', model: '', baseUrl: '' }), model: e.target.value },
                      }))}
                      className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                      <div className="text-[11px] font-bold text-slate-800">{model.name}</div>
                      <div className="text-[10px] text-slate-500">{model.description}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Model Selection - other providers */}
          {localSettings.ai?.provider !== 'groq' && localSettings.ai?.provider !== 'lucy' && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                <span>Modelo de IA</span>
              </label>
              {(PROVIDER_MODELS[localSettings.ai?.provider || '']?.length || 0) > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {PROVIDER_MODELS[localSettings.ai?.provider || ''].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setLocalSettings(prev => ({
                        ...prev,
                        ai: { ...(prev.ai || { provider: 'gemini', apiKey: '', model: '', baseUrl: '' }), model: m },
                      }))}
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-mono font-bold cursor-pointer transition-colors ${
                        localSettings.ai?.model === m
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              ) : (
                <input
                  type="text"
                  value={localSettings.ai?.model || ''}
                  onChange={(e) => setLocalSettings(prev => ({
                    ...prev,
                    ai: { ...(prev.ai || { provider: 'custom', apiKey: '', model: '', baseUrl: '' }), model: e.target.value },
                  }))}
                  placeholder="nome-do-modelo"
                  className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 font-mono text-[11px]"
                />
              )}
            </div>
          )}

          {/* Test Connection */}
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={handleTestConnection}
              disabled={testStatus === 'testing'}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {testStatus === 'testing' ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Testando...</span>
                </>
              ) : (
                <>
                  <Bot className="w-3.5 h-3.5" />
                  <span>Testar Conexão</span>
                </>
              )}
            </button>

            {testStatus !== 'idle' && testStatus !== 'testing' && (
              <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                testStatus === 'success' ? 'text-emerald-600' : 'text-red-600'
              }`}>
                {testStatus === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                <span>{testMessage}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* WhatsApp — status + QR de conexão (Evolution) */}
      <WhatsAppQrCard />

      {/* Save Button */}
      <div className="flex flex-col items-end gap-2">
        {saveError && (
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-red-600">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>{saveError}</span>
          </div>
        )}
        <button
          onClick={handleSave}
          className="px-5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold text-xs flex items-center gap-2 shadow-lg cursor-pointer transition-all active:scale-98"
        >
          {saveSuccess ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Salvo com Sucesso!</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Salvar Configurações</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
