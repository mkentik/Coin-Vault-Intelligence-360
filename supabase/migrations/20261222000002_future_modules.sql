-- Structure only, for the future Marketplace, valuation and AI Profit Protection Engine.
-- Not exposed by the API, no grants, RLS on with no policies. Nothing here is active.
create schema market;
create schema valuation;
create schema ai;

create table market.sellers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  public_name text not null check (length(public_name) between 1 and 80),
  -- Three separate claims. One never implies another.
  identity_status text not null default 'unverified' check (identity_status in ('unverified','pending','verified','rejected')),
  trader_status text not null default 'undeclared' check (trader_status in ('undeclared','private','business')),
  created_at timestamptz not null default now()
);
create table market.listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references market.sellers(user_id) on delete cascade,
  title text not null check (length(title) between 1 and 200),
  asking_cents bigint not null check (asking_cents >= 0),
  currency char(3) not null default 'EUR',
  possession_status text not null default 'unproven' check (possession_status in ('unproven','proof_submitted','reviewed')),
  authentication_status text not null default 'none' check (authentication_status in ('none','third_party_claimed','expert_reviewed')),
  status text not null default 'draft' check (status in ('draft','review','published','sold','withdrawn','removed')),
  created_at timestamptz not null default now()
);
create table market.offers (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references market.listings(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'open' check (status in ('open','accepted','declined','withdrawn','expired')),
  created_at timestamptz not null default now()
);
create table market.messages (
  id bigint generated always as identity primary key,
  listing_id uuid not null references market.listings(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create table market.reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid references market.listings(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason text not null check (length(reason) between 1 and 1000),
  created_at timestamptz not null default now()
);

create table valuation.sources (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  url text not null,
  licence text not null,
  usage_allowed boolean not null default false,
  reviewed_at timestamptz
);
create table valuation.comparables (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references valuation.sources(id),
  kind text not null check (kind in ('asking','sold')), -- never mixed
  amount_cents bigint not null check (amount_cents >= 0),
  fees_cents bigint not null default 0 check (fees_cents >= 0),
  currency char(3) not null,
  grade text,
  observed_on date not null,
  source_url text not null
);

-- AI Profit Protection Engine. Amounts in micro-euros (1 EUR = 1 000 000).
create table ai.budgets (
  scope_key text not null,
  period_key text not null,
  cap_micro_eur bigint not null check (cap_micro_eur >= 0),
  reserved_micro_eur bigint not null default 0 check (reserved_micro_eur >= 0),
  settled_micro_eur bigint not null default 0 check (settled_micro_eur >= 0),
  kill_switch boolean not null default true,
  primary key (scope_key, period_key),
  check (reserved_micro_eur + settled_micro_eur <= cap_micro_eur),
  -- External AI spending limit is 0. Raising it takes a reviewed migration.
  constraint external_spend_is_zero check (cap_micro_eur = 0 and kill_switch)
);
insert into ai.budgets (scope_key, period_key, cap_micro_eur) values ('global', 'all', 0);
create table ai.tariffs (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  provider text not null,
  max_cost_micro_eur bigint not null check (max_cost_micro_eur >= 0),
  credits integer not null check (credits >= 0),
  valid_from timestamptz not null,
  valid_to timestamptz not null
);
create table ai.reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tariff_id uuid not null references ai.tariffs(id),
  idempotency_key text not null,
  reserved_micro_eur bigint not null check (reserved_micro_eur >= 0),
  settled_micro_eur bigint,
  status text not null check (status in ('reserved','settled','released','unknown')),
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

do $$
declare t record;
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('market','valuation','ai') loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
  end loop;
end $$;
