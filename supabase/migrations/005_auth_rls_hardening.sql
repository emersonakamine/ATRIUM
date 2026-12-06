-- Fase 5 (Hardening de Auth/RLS):
-- LoginView e SetPasswordModal agora usam signInWithPassword primeiro e endpoints
-- backend protegidos com service_role (/api/auth/*). Logo, public.users não precisa
-- mais de leitura anônima.

drop policy if exists "public_read_users" on public.users;
drop policy if exists "auth_read_users" on public.users;

create policy "auth_read_users" on public.users
  for select to authenticated using (true);
