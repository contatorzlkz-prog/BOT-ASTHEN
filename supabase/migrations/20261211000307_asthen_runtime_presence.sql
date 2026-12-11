begin;

create table if not exists public.asthen_runtime_presence (
  id text primary key constraint asthen_runtime_presence_singleton check (id = 'main'),
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.asthen_runtime_presence enable row level security;
revoke all on table public.asthen_runtime_presence from public, anon, authenticated;
grant select, insert, update, delete on table public.asthen_runtime_presence to service_role;

comment on table public.asthen_runtime_presence is
  'Heartbeat privado do ASTHEN BOT para mostrar o estado real entre instalações do ASTHEN Central.';

commit;
