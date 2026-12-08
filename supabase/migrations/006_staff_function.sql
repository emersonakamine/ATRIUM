-- 006: funcao do colaborador no evento (Portaria, Cerimonial, etc.)
alter table public.users add column if not exists "staffFunction" text default '';
