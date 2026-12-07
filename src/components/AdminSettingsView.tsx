import React from 'react';
import { AppSettings, ChannelConfig, AiProvider, AiProviderConfig } from '../types';
import { apiFetch } from '../services/api';
import { aiChat, aiProviderLabel } from '../services/aiChat';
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
  Link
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
  { id: 'lucy', name: 'Lucy Hub (padrão)', description: 'Sua assistente Lucy. Usa a chave de cliente X-Client-API-Key.', keyHint: 'EVT-...', needsKey: true },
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
  const [baileysTestStatus, setBaileysTestStatus] = React.useState<'idle' | 'testing' | 'success' | 'error'>('idle');
  const [baileysTestMessage, setBaileysTestMessage] = React.useState('');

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
    const toSave: AppSettings = { ...rest, ai: { ...ai, baseUrl } };
    onUpdateSettings(toSave);
    // Espelho SESMT (sesmt_client_ai_api_key): chave do campo no localStorage
    try {
      localStorage.setItem(HUB_KEY_STORAGE, (ai.apiKey || '').trim());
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
      if (!key) {
        setTestStatus('error');
        setTestMessage('Chave de API ausente ou inválida. Vá em Configurações → IA.');
        return;
      }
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

  const handleTestBaileys = async () => {
    setBaileysTestStatus('testing');
    setBaileysTestMessage('Verificando servidor Baileys...');

    try {
      const sessionName = channelConfig.whatsapp?.sessionName || 'mi-sesion';
      
      // Usa proxy do servidor Node (/api/baileys/...)
      const res = await apiFetch(`/api/baileys/api/sessions/${sessionName}/status`);
      const data = await res.json();
      
      if (data.success && data.status === 'open') {
        setBaileysTestStatus('success');
        setBaileysTestMessage('WhatsApp conectado e funcionando!');
      } else if (data.success && (data.status === 'connecting' || data.status === 'qr')) {
        setBaileysTestStatus('error');
        setBaileysTestMessage('Servidor online, mas WhatsApp ainda conectando. Escaneie o QR Code.');
      } else {
        setBaileysTestStatus('error');
        setBaileysTestMessage(data.message || 'Sessão não encontrada.');
      }
    } catch {
      setBaileysTestStatus('error');
      setBaileysTestMessage('Servidor offline. Rode: node dist/server.cjs');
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
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <Key className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Chave do Hub (X-Client-API-Key)</span>
                </label>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    value={localSettings.ai?.apiKey || ''}
                    onChange={(e) => setLocalSettings(prev => ({
                      ...prev,
                      ai: { ...(prev.ai || { provider: 'lucy', apiKey: '', model: '', baseUrl: LUCY_DEFAULT_URL }), apiKey: e.target.value },
                    }))}
                    placeholder="EVT-..."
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
                  Cole a chave da sua provedora de IA. Ela fica salva somente neste navegador (localStorage) e é enviada a cada chamada no header X-Client-API-Key (Hub) ou Authorization (outras provedoras) e nunca vai para o bundle.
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

      {/* Channel Configuration - WhatsApp Baileys */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="p-5 border-b border-slate-100 bg-gradient-to-r from-emerald-50 to-teal-50">
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900">WhatsApp via Baileys (Gratuito)</h3>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Envie convites e mensagens gratuitamente via WhatsApp. Requer servidor Baileys rodando em Docker.
          </p>
        </div>

        <div className="p-5 space-y-4">
          {/* Status */}
          <div className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl">
            <div className={`w-3 h-3 rounded-full ${channelConfig.whatsapp?.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`} />
            <span className="text-xs font-semibold text-slate-700">
              {channelConfig.whatsapp?.enabled ? 'Ativado' : 'Desativado'}
            </span>
          </div>

          {/* Config Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">URL do Servidor Baileys</label>
              <input
                type="text"
                value={channelConfig.whatsapp?.serverUrl || ''}
                onChange={(e) => updateChannel('serverUrl', e.target.value)}
                placeholder="http://localhost:3001"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-mono"
              />
              <p className="text-[10px] text-slate-400 mt-1">URL do servidor Docker Baileys</p>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Nome da Sessão</label>
              <input
                type="text"
                value={channelConfig.whatsapp?.sessionName || 'default'}
                onChange={(e) => updateChannel('sessionName', e.target.value)}
                placeholder="default"
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-mono"
              />
              <p className="text-[10px] text-slate-400 mt-1">Identificador da sessão WhatsApp</p>
            </div>
          </div>

          {/* Delay Config */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Delay Mínimo (segundos)</label>
              <input
                type="number"
                value={channelConfig.whatsapp?.delayMin || 15}
                onChange={(e) => updateChannel('delayMin', Number(e.target.value))}
                min={5}
                max={120}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Delay Máximo (segundos)</label>
              <input
                type="number"
                value={channelConfig.whatsapp?.delayMax || 45}
                onChange={(e) => updateChannel('delayMax', Number(e.target.value))}
                min={10}
                max={300}
                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[11px]"
              />
            </div>
          </div>

          {/* Warning */}
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl">
            <p className="text-[10px] text-amber-700">
              <strong>⚠️ Importante:</strong> Use contas auxiliares, não a conta principal. 
              O servidor Baileys deve estar rodando em Docker para enviar mensagens.
              Recomendado: 15-45 segundos entre mensagens para evitar banimento.
            </p>
          </div>

          {/* Test Button */}
          <div className="flex items-center gap-3 pt-2">
            <button
              onClick={handleTestBaileys}
              disabled={baileysTestStatus === 'testing'}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {baileysTestStatus === 'testing' ? (
                <>
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Verificando...</span>
                </>
              ) : (
                <>
                  <Zap className="w-3.5 h-3.5" />
                  <span>Testar Conexão</span>
                </>
              )}
            </button>

            {baileysTestStatus !== 'idle' && baileysTestStatus !== 'testing' && (
              <div className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                baileysTestStatus === 'success' ? 'text-emerald-600' : 'text-red-600'
              }`}>
                {baileysTestStatus === 'success' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
                <span>{baileysTestMessage}</span>
              </div>
            )}
          </div>
        </div>
      </div>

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
