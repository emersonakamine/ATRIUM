import React from 'react';
import { supabase } from '../services/supabase';
import {
  KeyRound,
  Mail,
  ArrowRight,
  X,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

interface ForgotPasswordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSetPasswordWithToken: () => void;
}

export const ForgotPasswordModal: React.FC<ForgotPasswordModalProps> = ({
  isOpen,
  onClose,
  onOpenSetPasswordWithToken,
}) => {
  const [email, setEmail] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) {
      setSent(false);
      setErrorMsg(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    setBusy(true);

    try {
      const cleanEmail = email.trim().toLowerCase();
      const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo: window.location.origin,
      });

      if (error) {
        setErrorMsg(
          'Não foi possível enviar o e-mail automático. Solicite um link de redefinição diretamente ao Administrador na aba Equipe & Permissões.'
        );
        return;
      }

      setSent(true);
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

        <div className="space-y-1 mb-5">
          <h2 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-blue-400" />
            <span>Recuperar Senha de Acesso</span>
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Informe seu e-mail cadastrado para receber instruções de recuperação ou utilize o token gerado pelo Administrador.
          </p>
        </div>

        {sent ? (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 bg-emerald-500/15 border border-emerald-500/30 rounded-xl text-xs text-emerald-200 space-y-2">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>Solicitação Registrada</span>
              </div>
              <p className="text-slate-300 leading-relaxed">
                Se o e-mail <strong>{email.trim().toLowerCase()}</strong> estiver cadastrado e o envio por e-mail estiver ativo no servidor, você receberá um link na caixa de entrada. Caso não chegue em alguns minutos, solicite ao Administrador um link direto em <strong>Equipe & Permissões</strong>.
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSetPasswordWithToken();
                }}
                className="flex-1 py-2.5 px-3 bg-slate-800 hover:bg-slate-700 text-blue-300 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Já tenho um link / token
              </button>
              <button
                type="button"
                onClick={onClose}
                className="py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Voltar ao Login
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <div className="p-3 bg-red-500/15 border border-red-500/30 rounded-xl text-red-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300">
                Seu E-mail Cadastrado
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Mail className="w-4 h-4" />
                </div>
                <input
                  type="email"
                  required
                  placeholder="exemplo@empresa.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 bg-slate-800 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="p-3 bg-slate-800/70 rounded-xl border border-slate-700/50 text-[11px] text-slate-400 space-y-1.5">
              <div className="font-semibold text-slate-300">Já recebeu um link ou token do Administrador?</div>
              <p>
                Você pode{' '}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSetPasswordWithToken();
                  }}
                  className="text-blue-400 hover:text-blue-300 font-semibold underline cursor-pointer"
                >
                  informar seu token de redefinição aqui
                </button>{' '}
                para criar uma nova senha imediatamente.
              </p>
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
                disabled={busy}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-600/30 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                id="btn-send-reset-email"
              >
                <span>{busy ? 'Enviando...' : 'Enviar E-mail de Recuperação'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
