import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { admin } from './supabase';

function formatPtBrTimestamp(): string {
  const now = new Date();
  return (
    now.toLocaleDateString('pt-BR') +
    ' ' +
    now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  );
}

/** Notifica o dono (WhatsApp do .env) quando um link de acesso é criado/renovado. */
async function notifyAdminLink(message: string): Promise<void> {
  const phone = (process.env.NOTIFY_WHATSAPP || '5544999956011').replace(/\D/g, '');
  const evoUrl = (process.env.EVOLUTION_URL || 'http://localhost:8081').replace(/\/+$/, '');
  const evoKey = process.env.EVOLUTION_API_KEY || '';
  const instance = process.env.EVOLUTION_INSTANCE || 'bp-eventos';
  try {
    const res = await fetch(`${evoUrl}/message/sendText/${instance}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(evoKey ? { apikey: evoKey } : {}),
      },
      body: JSON.stringify({ number: phone, text: message }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      console.warn(`[notify] Evolution ${res.status}: ${t.substring(0, 160)}`);
    } else {
      console.log(`[notify] link enviado para ${phone}`);
    }
  } catch (e: any) {
    console.warn('[notify] falha ao enviar WhatsApp:', e?.message);
  }
}

function buildAccessLink(token: string, isReset: boolean): string {
  const base = (process.env.PUBLIC_APP_URL || '').replace(/\/+$/, '');
  const route = isReset ? 'reset-password' : 'create-password';
  if (base) return `${base}/#/${route}?token=${encodeURIComponent(token)}`;
  return `#/${route}?token=${encodeURIComponent(token)}`;
}

async function findPublicUserByEmail(email: string) {
  const clean = email.trim().toLowerCase();
  const { data, error } = await admin
    .from('users')
    .select('*')
    .ilike('email', clean)
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.[0] ?? null;
}

async function findAuthUserByEmail(email: string) {
  const clean = email.trim().toLowerCase();
  const perPage = 1000;
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(error.message);
    const users = data?.users ?? [];
    const match = users.find((u) => (u.email || '').toLowerCase() === clean);
    if (match) return match;
    if (users.length < perPage) break;
  }
  return null;
}

async function upsertAuthPassword(email: string, password: string) {
  const clean = email.trim().toLowerCase();
  const existing = await findAuthUserByEmail(clean);
  if (existing) {
    const upd = await admin.auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true,
    });
    if (upd.error) throw new Error(upd.error.message);
    return;
  }
  const created = await admin.auth.admin.createUser({
    email: clean,
    password,
    email_confirm: true,
  });
  if (created.error) throw new Error(created.error.message);
}

async function requireAdmin(req: Request, res: Response) {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ success: false, error: 'Sessão ausente. Faça login novamente.' });
    return null;
  }

  const { data, error } = await admin.auth.getUser(match[1]);
  if (error || !data?.user?.email) {
    res.status(401).json({ success: false, error: 'Sessão expirada ou inválida. Faça login novamente.' });
    return null;
  }

  const profile = await findPublicUserByEmail(data.user.email);
  if (!profile || profile.status !== 'active' || profile.role !== 'admin') {
    res.status(403).json({ success: false, error: 'Acesso restrito a administradores ativos.' });
    return null;
  }

  return { authUser: data.user, profile };
}

export function registerAuthRoutes(app: Express): void {
  // Checagem mínima de status para LoginView sem expor PII/tokens ou depender de leitura anônima em users
  app.post('/api/auth/login-check', async (req, res) => {
    try {
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!email) {
        return res.status(400).json({ success: false, error: 'E-mail é obrigatório.' });
      }
      const user = await findPublicUserByEmail(email);
      if (!user) {
        return res.json({ success: true, status: 'not_found' });
      }
      return res.json({ success: true, status: user.status });
    } catch (err: any) {
      console.error('login-check error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Valida um inviteToken ou resetToken e retorna somente o perfil alvo mínimo para exibir no modal
  app.post('/api/auth/validate-token', async (req, res) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
      if (!token) {
        return res.status(400).json({ success: false, error: 'Token é obrigatório.' });
      }

      let lookup = await admin.from('users').select('*').eq('inviteToken', token).limit(1);
      let isFirstAccess = true;
      if (!lookup.error && (!lookup.data || lookup.data.length === 0)) {
        lookup = await admin.from('users').select('*').eq('resetToken', token).limit(1);
        isFirstAccess = false;
      }
      if (lookup.error) throw new Error(lookup.error.message);

      const userRow = lookup.data?.[0];
      if (!userRow) {
        return res.status(404).json({
          success: false,
          error: 'Link inválido ou expirado. Solicite um novo link ao administrador.',
        });
      }
      if (userRow.status === 'blocked') {
        return res.status(403).json({
          success: false,
          error: 'Este usuário está bloqueado. Contate o administrador.',
        });
      }

      return res.json({
        success: true,
        isFirstAccess,
        user: {
          id: userRow.id,
          name: userRow.name,
          email: userRow.email,
          role: userRow.role,
          assignedGate: userRow.assignedGate,
          status: userRow.status,
        },
      });
    } catch (err: any) {
      console.error('validate-token error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Define senha por token (1º acesso / reset sem sessão) OU por Admin autenticado para outro membro (userId)
  app.post('/api/auth/set-password', async (req, res) => {
    try {
      const { token, userId, password } = req.body || {};
      if (!password || typeof password !== 'string' || password.length < 6) {
        return res.status(400).json({
          success: false,
          error: 'A senha deve ter no mínimo 6 caracteres.',
        });
      }

      let userRow: any = null;

      if (userId && typeof userId === 'string') {
        const caller = await requireAdmin(req, res);
        if (!caller) return;

        const { data, error } = await admin
          .from('users')
          .select('*')
          .eq('id', userId)
          .maybeSingle();
        if (error) throw new Error(error.message);
        if (!data) {
          return res.status(404).json({ success: false, error: 'Usuário não encontrado.' });
        }
        userRow = data;
      } else if (token && typeof token === 'string') {
        let lookup = await admin.from('users').select('*').eq('inviteToken', token).limit(1);
        if (!lookup.error && (!lookup.data || lookup.data.length === 0)) {
          lookup = await admin.from('users').select('*').eq('resetToken', token).limit(1);
        }
        if (lookup.error) throw new Error(lookup.error.message);
        userRow = lookup.data?.[0] ?? null;
        if (!userRow) {
          return res.status(404).json({
            success: false,
            error: 'Link inválido ou expirado. Solicite um novo link ao administrador.',
          });
        }
        if (userRow.status === 'blocked') {
          return res.status(403).json({
            success: false,
            error: 'Usuário bloqueado. Contate o administrador.',
          });
        }
      } else {
        return res.status(400).json({
          success: false,
          error: 'Token de convite/redefinição é obrigatório.',
        });
      }

      await upsertAuthPassword(userRow.email, password);

      const now = formatPtBrTimestamp();
      const { data: updatedRow, error: updErr } = await admin
        .from('users')
        .update({
          status: 'active',
          inviteToken: null,
          resetToken: null,
          passwordCreatedAt: now,
        })
        .eq('id', userRow.id)
        .select('*')
        .single();
      if (updErr) throw new Error(updErr.message);

      return res.json({ success: true, user: updatedRow });
    } catch (err: any) {
      console.error('set-password error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Admin: criar membro da equipe com token criptográfico de 1º acesso
  app.post('/api/auth/admin/create-user', async (req, res) => {
    try {
      const caller = await requireAdmin(req, res);
      if (!caller) return;

      const { name, email, role, assignedGate, assignedEventIds, staffFunction } = req.body || {};
      const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanName = typeof name === 'string' ? name.trim() : '';
      const cleanFunction = typeof staffFunction === 'string' ? staffFunction.trim() : '';

      if (!cleanName || !cleanEmail) {
        return res.status(400).json({ success: false, error: 'Nome e e-mail são obrigatórios.' });
      }
      if (!['admin', 'organizer', 'gate'].includes(role)) {
        return res.status(400).json({ success: false, error: 'Perfil inválido.' });
      }

      const existing = await findPublicUserByEmail(cleanEmail);
      if (existing) {
        return res.status(409).json({
          success: false,
          error: 'Já existe um membro cadastrado com este e-mail.',
        });
      }

      const inviteToken = `inv_${crypto.randomBytes(16).toString('hex')}`;
      const newUser = {
        id: `usr_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        name: cleanName,
        email: cleanEmail,
        role,
        assignedGate: assignedGate || (role === 'gate' ? 'Portaria Principal A' : 'Geral'),
        assignedEventIds: Array.isArray(assignedEventIds) ? assignedEventIds : [],
        staffFunction: cleanFunction,
        status: 'pending_password',
        inviteToken,
        invitedAt: formatPtBrTimestamp(),
      };

      const { data, error } = await admin.from('users').insert(newUser).select('*').single();
      if (error) throw new Error(error.message);

      const link = buildAccessLink(inviteToken, false);
      void notifyAdminLink(
        `✅ *Novo membro da equipe*\n\n` +
          `Nome: ${cleanName}\n` +
          `E-mail: ${cleanEmail}\n` +
          `Função: ${cleanFunction || role}\n` +
          `Perfil: ${role}\n\n` +
          `🔗 Link de 1º acesso:\n${link}`
      );

      return res.json({ success: true, user: data });
    } catch (err: any) {
      console.error('admin/create-user error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Admin: gerar link de redefinição de senha para membro
  app.post('/api/auth/admin/reset-link', async (req, res) => {
    try {
      const caller = await requireAdmin(req, res);
      if (!caller) return;

      const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
      if (!userId) {
        return res.status(400).json({ success: false, error: 'userId é obrigatório.' });
      }

      const token = `rst_${crypto.randomBytes(16).toString('hex')}`;
      const { data, error } = await admin
        .from('users')
        .update({ resetToken: token })
        .eq('id', userId)
        .select('*')
        .maybeSingle();

      if (error) throw new Error(error.message);
      if (!data) {
        return res.status(404).json({ success: false, error: 'Usuário não encontrado.' });
      }

      const link = buildAccessLink(token, true);
      void notifyAdminLink(
        `🔁 *Link de acesso renovado*\n\n` +
          `Membro: ${data.name}\n` +
          `E-mail: ${data.email}\n` +
          `Gerado em: ${formatPtBrTimestamp()}\n\n` +
          `🔗 Novo link:\n${link}`
      );

      return res.json({ success: true, token, user: data });
    } catch (err: any) {
      console.error('admin/reset-link error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Admin: remover membro de public.users E de auth.users
  app.delete('/api/auth/admin/users/:id', async (req, res) => {
    try {
      const caller = await requireAdmin(req, res);
      if (!caller) return;

      const targetId = req.params.id;
      if (caller.profile.id === targetId) {
        return res.status(400).json({
          success: false,
          error: 'Você não pode excluir o próprio usuário administrador conectado.',
        });
      }

      const { data: target, error: lookupErr } = await admin
        .from('users')
        .select('*')
        .eq('id', targetId)
        .maybeSingle();
      if (lookupErr) throw new Error(lookupErr.message);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Usuário não encontrado.' });
      }

      if (target.email) {
        const authUser = await findAuthUserByEmail(target.email);
        if (authUser) {
          const { error: delAuthErr } = await admin.auth.admin.deleteUser(authUser.id);
          if (delAuthErr) throw new Error(delAuthErr.message);
        }
      }

      const { error: delErr } = await admin.from('users').delete().eq('id', targetId);
      if (delErr) throw new Error(delErr.message);

      return res.json({ success: true });
    } catch (err: any) {
      console.error('admin/delete-user error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // Público: confirmação de RSVP do convidado (contorna RLS de escrita anônima com validação por código)
  app.post('/api/public/rsvp', async (req, res) => {
    try {
      const { guestId, code, isConfirmed } = req.body || {};
      if (!guestId || typeof guestId !== 'string' || typeof isConfirmed !== 'boolean') {
        return res.status(400).json({ success: false, error: 'Dados de RSVP inválidos.' });
      }

      const { data: guest, error } = await admin
        .from('guests')
        .select('*')
        .eq('id', guestId)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!guest) {
        return res.status(404).json({ success: false, error: 'Convidado não encontrado.' });
      }

      const cleanCode = typeof code === 'string' ? code.trim().toLowerCase() : '';
      const validCodes = [guest.publicCode, guest.qrPayloadToken, guest.id]
        .filter(Boolean)
        .map((c: string) => c.toLowerCase());
      if (!cleanCode || !validCodes.includes(cleanCode)) {
        return res.status(403).json({ success: false, error: 'Código do convite não confere.' });
      }

      if (guest.status === 'blocked') {
        return res.status(403).json({ success: false, error: 'Este convite está bloqueado.' });
      }
      if (guest.status === 'confirmed' || guest.status === 'cancelled') {
        return res.status(409).json({
          success: false,
          error: 'Sua resposta já foi registrada anteriormente. Não é possível alterar.',
          status: guest.status,
        });
      }

      // Data de corte: organizador define até quando aceita confirmação
      let rsvpClosed = false;
      let deadlineLabel = '';
      if (guest.eventId) {
        const { data: evt } = await admin
          .from('events')
          .select('"landingPageConfig"')
          .eq('id', guest.eventId)
          .maybeSingle();
        const cfg = evt?.landingPageConfig || {};
        if (cfg.allowRsvp === false) {
          return res.status(403).json({ success: false, error: 'Confirmação de presença desativada para este evento.' });
        }
        const deadline: string = cfg.rsvpDeadline || '';
        // aceita YYYY-MM-DD ou texto livre com data parseável
        const deadlineDate = /^\d{4}-\d{2}-\d{2}$/.test(deadline)
          ? new Date(deadline + 'T23:59:59')
          : (!deadline || /^\d+$/.test(deadline) ? null : new Date(deadline));
        if (deadlineDate && !Number.isNaN(deadlineDate.getTime())) {
          deadlineLabel = deadline;
          if (new Date() > deadlineDate) rsvpClosed = true;
        }
      }
      if (rsvpClosed) {
        return res.status(410).json({
          success: false,
          error: `Prazo de confirmação encerrado${deadlineLabel ? ` (${deadlineLabel})` : ''}. Entre em contato com a organização.`,
        });
      }

      const nextStatus = isConfirmed ? 'confirmed' : 'cancelled';
      const { error: updErr } = await admin
        .from('guests')
        .update({ status: nextStatus })
        .eq('id', guest.id);
      if (updErr) throw new Error(updErr.message);

      await admin.from('audit_logs').insert({
        id: `log_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        eventId: guest.eventId || '',
        timestamp: formatPtBrTimestamp(),
        action: 'guest_updated',
        guestId: guest.id,
        guestName: guest.name,
        publicCode: guest.publicCode,
        operator: 'Convidado (Página Pública)',
        device: 'Landing Page Pública',
        details: `Convidado ${guest.name} ${isConfirmed ? 'confirmou presença' : 'informou ausência'} pela Landing Page do Evento`,
        severity: isConfirmed ? 'success' : 'warning',
      });

      return res.json({ success: true, status: nextStatus });
    } catch (err: any) {
      console.error('public/rsvp error:', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });
}
