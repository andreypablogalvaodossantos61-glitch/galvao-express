-- ============================================================
-- MotoCaixa SP — Schema do Banco de Dados (Supabase / Postgres)
-- Como usar:
--   1. Crie um projeto gratuito em https://supabase.com
--   2. Abra "SQL Editor" no menu esquerdo
--   3. Cole todo este arquivo e clique em "Run"
-- ============================================================

-- 1. Configurações do usuário (meta diária, parcela da moto, % reserva, odômetro)
create table if not exists public.user_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  daily_goal numeric(10,2) not null default 150.00,
  reserve_pct numeric(5,2) not null default 12.00,
  installment_monthly numeric(10,2) not null default 900.00,
  work_days_month integer not null default 24,
  installment_due_day integer not null default 10,
  installment_paid_months text[] not null default '{}',
  odometer integer not null default 0,
  driver_name text not null default 'Caixa do Pai',
  updated_at timestamptz not null default now()
);

-- 2. Lançamentos (Ganhos e Gastos do dia a dia)
create table if not exists public.transactions (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  tx_date date not null,
  tx_time text not null default '',
  tx_type text not null check (tx_type in ('in', 'out')),
  amount numeric(10,2) not null check (amount > 0),
  category text not null,
  method text not null,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_date
  on public.transactions (user_id, tx_date desc);

-- 3. Valores a Receber (Corridas/entregas particulares que o cliente paga depois)
create table if not exists public.receivables (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  client_name text not null,
  amount numeric(10,2) not null check (amount > 0),
  work_date date not null,
  due_date date,
  category text not null default 'Particular SP',
  note text not null default '',
  status text not null default 'pending' check (status in ('pending', 'paid')),
  paid_method text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_receivables_user_status
  on public.receivables (user_id, status, work_date desc);

-- 4. Manutenção da Moto Própria (óleo, freio, relação, pneu)
create table if not exists public.maintenance_items (
  id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  interval_km integer not null check (interval_km > 0),
  last_km integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- ============================================================
-- Segurança (Row Level Security — cada conta só vê seus próprios dados)
-- ============================================================
alter table public.user_settings enable row level security;
alter table public.transactions enable row level security;
alter table public.receivables enable row level security;
alter table public.maintenance_items enable row level security;

drop policy if exists "settings_own" on public.user_settings;
create policy "settings_own" on public.user_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "transactions_own" on public.transactions;
create policy "transactions_own" on public.transactions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "receivables_own" on public.receivables;
create policy "receivables_own" on public.receivables
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "maintenance_own" on public.maintenance_items;
create policy "maintenance_own" on public.maintenance_items
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- Sincronização em Tempo Real (Celular <-> PC instantâneo)
-- ============================================================
do $$
begin
  alter publication supabase_realtime add table public.user_settings;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.transactions;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.receivables;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.maintenance_items;
exception when duplicate_object then null;
end $$;
