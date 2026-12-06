import React from 'react';
import { UserProfile } from '../types';
import { supabase } from '../services/supabase';
import { apiFetch, authFetch } from '../services/api';
import { safeSetDoc } from '../utils/firestoreWrite';
import {
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  Check,
  AlertCircle,
  ArrowRight,
  X,
  Sparkles,
  Link2,
} from 'lucide-react';

export type SetPasswordMode = 'token' | 'self' | 'admin_target';

interface ValidatedTokenUser {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'organizer' | 'gate';
  assignedGate?: string;
  status: string;
}

interface SetPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: SetPasswordMode;
  initialToken?: string;
  targetUser?: UserProfile | null;
  isFirstAccess?: boolean;
  onPasswordSetSuccess: (user: UserProfile) => void;
  onAdminPasswordUpdated?: (user: UserProfile) => void;
}

function extractToken(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/token=([^&#\s]+)/i);
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }
  return trimmed;
}

export const SetPasswordModal: React.FC<SetPasswordModalProps> = ({
  isOpen,
  onClose,
  mode,
  initialToken = '',
  targetUser = null,
  isFirstAccess = true,
  onPasswordSetSuccess,
  onAdminPasswordUpdated,
}) => {
  const [tokenInput, setTokenInput] = React.useState('');
  const [validatedUser, setValidatedUser] = React.useState<ValidatedTokenUser | null>(null);
  const [validatingToken, setValidatingToken] = React.useState(false);
  const [newPassword, setNewPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [successMsg, setSuccessMsg] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const validateTokenFromApi = React.useCallback(async (rawToken: string) => {
    const clean = extractToken(rawToken);
    if (!clean) {
      setValidatedUser(null);
      return null;
    }
    setValidatingToken(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/auth/validate-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: clean }),
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body.success || !body.user) {
        setValidatedUser(null);
        setErrorMsg(body.error || 'Token inválido ou expirado.');
        return null;
      }
      setValidatedUser(body.user);
      return body.user as ValidatedTokenUser;
    } catch {
      setValidatedUser(null);
      setErrorMsg('Erro ao validar link. Verifique sua conexão.');
      return null;
    } finally {
      setValidatingToken(false);
    }
  }, []);

  React.useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setNewPassword('');
    setConfirmPassword('');
    setValidatedUser(null);

    if (mode === 'token') {
      const clean = extractToken(initialToken || '');
      setTokenInput(clean);
      if (clean) {
        validateTokenFromApi(clean);
      }
    } else {
      setTokenInput('');
    }
  }, [isOpen, mode, initialToken, validateTokenFromApi]);

  if (!isOpen) return null;

  const hasMinLength = newPassword.length >= 6;
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const displayUser = mode === 'token' ? validatedUser : targetUser;

  const roleLabel = (role?: string) =>
    role === 'admin' ? 'Administrador' : role === 'organizer' ? 'Organizador' : 'Portaria';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!hasMinLength) {
      setErrorMsg('A senha precisa ter pelo menos 6 caracteres.');
      return;
    }
    if (!passwordsMatch) {
      setErrorMsg('As senhas digitadas não coincidem. Verifique os campos.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'self') {
        if (!targetUser) {
          setErrorMsg('Nenhum usuário conectado para atualizar a senha.');
          return;
        }
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        if (error) {
          setErrorMsg(error.message);
          return;
        }
        const updatedUser: UserProfile = {
          ...targetUser,
          status: 'active',
          inviteToken: undefined,
          resetToken: undefined,
          passwordCreatedAt:
            new Date().toLocaleDateString('pt-BR') +
            ' ' +
            new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
        };
        await safeSetDoc('users', updatedUser.id, updatedUser);
        setSuccessMsg('Sua senha foi atualizada com sucesso!');
        setTimeout(() => {
          onPasswordSetSuccess(updatedUser);
          onClose();
        }, 700);
        return;
      }

      if (mode === 'admin_target') {
        if (!targetUser) {
          setErrorMsg('Usuário alvo não encontrado.');
          return;
        }
        const res = await authFetch('/api/auth/set-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: targetUser.id, password: newPassword }),
        });
        const body = await res.json().catch(() => ({} as any));
        if (!res.ok || !body.success || !body.user) {
          setErrorMsg(body.error || 'Erro ao definir senha para o membro.');
          return;
        }
        setSuccessMsg(`Senha definida com sucesso para ${body.user.name}!`);
        setTimeout(() => {
          onAdminPasswordUpdated?.(body.user);
          onClose();
        }, 700);
        return;
      }

      // mode === 'token'
      const cleanToken = extractToken(tokenInput);
      if (!cleanToken) {
        setErrorMsg('Informe o token ou cole o link recebido do administrador.');
        return;
      }

      const res = await apiFetch('/api/auth/set-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: cleanToken, password: newPassword }),
      });
      const body = await res.json().catch(() => ({} as any));
      if (!res.ok || !body.success || !body.user) {
        setErrorMsg(body.error || 'Erro ao cadastrar a senha. Tente novamente.');
        return;
      }

      const updatedUser: UserProfile = body.user;
      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: updatedUser.email,
        password: newPassword,
      });
      if (signInErr) {
        setSuccessMsg('Senha cadastrada com sucesso! Faça login com sua nova senha.');
        setTimeout(() => {
          onClose();
        }, 1200);
        return;
      }

      if (window.location.hash.includes('token=')) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }

      setSuccessMsg('Senha cadastrada com sucesso! Entrando no sistema...');
      setTimeout(() => {
        onPasswordSetSuccess(updatedUser);
        onClose();
      }, 700);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-slate-900 text-slate-100 rounded-2xl max-w-md w-full p-6 sm:p-7 shadow-2xl border border-slate-700 animate-in fade-in zoom-in-95 duration-150 relative">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <div className="space-y-1.5 mb-5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[11px] font-semibold border border-blue-400/30">
            <Sparkles className="w-3 h-3" />
            <span>
              {mode === 'self'
                ? 'Alterar Minha Senha'
                : mode === 'admin_target'
                  ? 'Definição pelo Administrador'
                  : isFirstAccess
                    ? 'Primeiro Acesso / Ativação'
                    : 'Redefinição de Senha'}
            </span>
          </div>
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-400" />
            <span>
              {mode === 'self'
                ? 'Atualizar Minha Senha'
                : mode === 'admin_target'
                  ? 'Definir Senha do Membro'
                  : isFirstAccess
                    ? 'Criar Minha Senha de Acesso'
                    : 'Definir Nova Senha'}
            </span>
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            {mode === 'self'
              ? 'Escolha uma nova senha para a sua conta conectada.'
              : mode === 'admin_target'
                ? 'Defina diretamente a senha de acesso para este membro da equipe sem alterar a sua sessão.'
                : isFirstAccess
                  ? 'Informe o token (ou link) enviado pelo Administrador e crie sua senha pessoal.'
                  : 'Informe o token de redefinição e escolha uma nova senha.'}
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3 bg-red-500/15 border border-red-500/30 rounded-xl text-red-300 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-emerald-300 text-xs flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'token' && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                Token ou Link de Convite / Redefinição
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Link2 className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Cole o link ou token (ex: inv_...)"
                    value={tokenInput}
                    onChange={(e) => {
                      const extracted = extractToken(e.target.value);
                      setTokenInput(extracted);
                    }}
                    className="w-full pl-9 pr-3 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-xs text-white font-mono placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <button
                  type="button"
                  disabled={validatingToken || !tokenInput.trim()}
                  onClick={() => validateTokenFromApi(tokenInput)}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-xl text-xs font-semibold text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  {validatingToken ? '...' : 'Validar'}
                </button>
              </div>
            </div>
          )}

          {displayUser && (
            <div className="text-[11px] text-slate-300 bg-slate-800/70 p-3 rounded-xl border border-slate-700/60 space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-white">{displayUser.name}</span>
                <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 font-semibold">
                  {roleLabel(displayUser.role)}
                </span>
              </div>
              <div className="text-slate-400 font-mono">{displayUser.email}</div>
            </div>
          )}

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 flex items-center justify-between">
              <span>Nova Senha</span>
              <span className="text-[10px] text-slate-400 font-normal">Mínimo de 6 caracteres</span>
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Lock className="w-4 h-4" />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                placeholder="Crie sua nova senha..."
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full pl-9 pr-11 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                title={showPassword ? 'Ocultar senha' : 'Ver senha'}
                className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                id="btn-toggle-new-password-eye"
              >
                {showPassword ? <EyeOff className="w-4 h-4 text-blue-400" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300">
              Confirmar Nova Senha
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                <Lock className="w-4 h-4" />
              </div>
              <input
                type={showConfirmPassword ? 'text' : 'password'}
                required
                placeholder="Repita a mesma senha..."
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full pl-9 pr-11 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                title={showConfirmPassword ? 'Ocultar confirmação de senha' : 'Ver confirmação de senha'}
                className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                id="btn-toggle-confirm-password-eye"
              >
                {showConfirmPassword ? <EyeOff className="w-4 h-4 text-blue-400" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="p-3 bg-slate-800/80 rounded-xl border border-slate-700/60 space-y-1 text-xs">
            <div className="flex items-center gap-2 text-[11px]">
              <div
                className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${
                  hasMinLength ? 'bg-emerald-500 text-slate-950 font-bold' : 'bg-slate-700 text-slate-400'
                }`}
              >
                {hasMinLength ? '✓' : '•'}
              </div>
              <span className={hasMinLength ? 'text-emerald-300' : 'text-slate-400'}>
                Pelo menos 6 caracteres
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <div
                className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[9px] ${
                  passwordsMatch ? 'bg-emerald-500 text-slate-950 font-bold' : 'bg-slate-700 text-slate-400'
                }`}
              >
                {passwordsMatch ? '✓' : '•'}
              </div>
              <span className={passwordsMatch ? 'text-emerald-300' : 'text-slate-400'}>
                As duas senhas coincidem exatamente
              </span>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-semibold transition-colors cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || !hasMinLength || !passwordsMatch}
              className={`px-5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-md flex items-center gap-1.5 cursor-pointer ${
                hasMinLength && passwordsMatch && !busy
                  ? 'bg-blue-600 hover:bg-blue-500 text-white shadow-blue-600/30 active:scale-95'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700'
              }`}
              id="btn-save-password"
            >
              <span>{busy ? 'Salvando...' : 'Salvar Senha'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
