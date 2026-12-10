/**
 * SQL migrations, embedded as strings so they ship with the serverless bundle.
 * Runs identically on PGlite (local) and Supabase/Postgres (DATABASE_URL).
 * Append new migrations; never edit an applied one.
 */
export const migrations: { id: string; sql: string }[] = [
  {
    id: "0001_core_schema",
    sql: /* sql */ `
-- Amounts: NUMERIC(78,0) = integer base units (tUSD8 has 6 decimals). Never float.

create table profiles (
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  role text not null check (role in ('admin','approver','operator','viewer')),
  created_at timestamptz not null default now()
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  name text not null check (length(trim(name)) > 0),
  contact_name text,
  contact_email text,
  country text not null,
  status text not null default 'active' check (status in ('active','suspended','archived')),
  is_demo boolean not null default false,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- An approved payment destination. NOT proof of the supplier's legal identity.
create table supplier_wallets (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id),
  address text not null check (address ~ '^0x[0-9a-fA-F]{40}$'),
  chain_id integer not null default 44005,
  network text not null default 'QDay Aevum Testnet',
  status text not null default 'active' check (status in ('active','revoked')),
  approval_note text,
  approved_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references profiles(id),
  revoke_reason text
);
create unique index supplier_one_active_wallet on supplier_wallets(supplier_id) where status = 'active';
create index supplier_wallets_address on supplier_wallets(lower(address));

create table invoices (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers(id),
  reference text not null unique,
  description text,
  amount numeric(78,0) not null check (amount > 0),
  token_address text not null,
  chain_id integer not null default 44005,
  due_date date,
  document_name text,
  status text not null default 'draft' check (status in
    ('draft','awaiting_approval','approved','awaiting_payment','partially_paid','paid','exception','cancelled')),
  -- Cached sum of reconciled amounts applied to this invoice. Written only by reconciliation.
  settled_amount numeric(78,0) not null default 0 check (settled_amount >= 0),
  is_demo boolean not null default false,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index invoices_supplier on invoices(supplier_id);
create index invoices_status on invoices(status);

create table invoice_approvals (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id),
  decision text not null check (decision in ('approved','rejected')),
  approver_id uuid not null references profiles(id),
  -- Snapshot of what was approved: who gets paid and how much.
  wallet_id uuid references supplier_wallets(id),
  recipient_address text,
  amount numeric(78,0) not null,
  note text,
  created_at timestamptz not null default now()
);
create index invoice_approvals_invoice on invoice_approvals(invoice_id);

create table payment_attempts (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id),
  supplier_id uuid not null references suppliers(id),
  wallet_id uuid not null references supplier_wallets(id),
  payer_address text,
  recipient_address text not null,
  amount numeric(78,0) not null check (amount > 0),
  token_address text not null,
  chain_id integer not null,
  tx_hash text unique check (tx_hash is null or tx_hash ~ '^0x[0-9a-f]{64}$'),
  status text not null default 'initiated' check (status in
    ('initiated','submitted','confirming','confirmed','reverted','not_found','cancelled','sync_recovered')),
  verification jsonb,
  last_checked_at timestamptz,
  error text,
  is_demo boolean not null default false,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payment_attempts_invoice on payment_attempts(invoice_id);
-- At most one in-flight attempt per invoice: blocks accidental double submission.
create unique index payment_attempts_one_inflight on payment_attempts(invoice_id)
  where status in ('initiated','submitted','confirming');

-- One row per verified tUSD8 Transfer log. (chain, tx, logIndex) makes ingestion idempotent.
create table verified_transfers (
  id uuid primary key default gen_random_uuid(),
  chain_id integer not null,
  tx_hash text not null,
  log_index integer not null,
  block_number numeric(78,0) not null,
  block_hash text,
  token_address text not null,
  from_address text not null,
  to_address text not null,
  amount numeric(78,0) not null,
  source text not null check (source in ('attempt','scanner','demo_fixture')),
  is_demo boolean not null default false,
  verified_at timestamptz not null default now(),
  unique (chain_id, tx_hash, log_index)
);
create index verified_transfers_to on verified_transfers(lower(to_address));

-- One result per verified transfer (idempotent). Outcome is deterministic from evidence.
create table reconciliation_results (
  id uuid primary key default gen_random_uuid(),
  verified_transfer_id uuid unique references verified_transfers(id),
  payment_attempt_id uuid references payment_attempts(id),
  invoice_id uuid references invoices(id),
  outcome text not null check (outcome in
    ('exact','partial','overpayment','duplicate','wrong_recipient','wrong_token','reverted','unmatched')),
  expected_amount numeric(78,0),
  received_amount numeric(78,0) not null default 0,
  applied_amount numeric(78,0) not null default 0,
  excess_amount numeric(78,0) not null default 0,
  explanation text not null,
  details jsonb not null default '{}'::jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);
-- Reverted attempts have no transfer; keep them unique per attempt.
create unique index reconciliation_reverted_once on reconciliation_results(payment_attempt_id) where outcome = 'reverted';
create index reconciliation_invoice on reconciliation_results(invoice_id);

create sequence exception_ref_seq;
create table exceptions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique default ('EXC-' || lpad(nextval('exception_ref_seq')::text, 4, '0')),
  type text not null check (type in ('partial_payment','overpayment','duplicate_payment','unmatched_transfer',
    'wrong_recipient','failed_transaction','missing_confirmation','application_sync_failure')),
  severity text not null check (severity in ('low','medium','high','critical')),
  status text not null default 'open' check (status in ('open','investigating','awaiting_action','resolved','closed')),
  invoice_id uuid references invoices(id),
  supplier_id uuid references suppliers(id),
  payment_attempt_id uuid references payment_attempts(id),
  verified_transfer_id uuid references verified_transfers(id),
  reconciliation_result_id uuid references reconciliation_results(id),
  title text not null,
  description text not null,
  evidence jsonb not null default '{}'::jsonb,
  recommended_action text not null,
  resolution_notes text,
  -- Idempotency: the same evidence never opens the same exception twice.
  dedupe_key text not null unique,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index exceptions_status on exceptions(status);

create table exception_notes (
  id uuid primary key default gen_random_uuid(),
  exception_id uuid not null references exceptions(id),
  author_id uuid references profiles(id),
  body text not null,
  status_from text,
  status_to text,
  created_at timestamptz not null default now()
);

create table audit_logs (
  id bigserial primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid references profiles(id),
  actor_label text not null,
  action text not null,
  entity_type text not null,
  entity_id text,
  summary text not null,
  data jsonb not null default '{}'::jsonb
);
create index audit_logs_entity on audit_logs(entity_type, entity_id);

-- Append-only: reject UPDATE and DELETE at the database level.
create function audit_logs_append_only() returns trigger language plpgsql as $$
begin
  raise exception 'audit_logs is append-only';
end $$;
create trigger audit_logs_no_update before update or delete on audit_logs
  for each row execute function audit_logs_append_only();

create table scan_cursors (
  key text primary key,
  last_block numeric(78,0) not null,
  updated_at timestamptz not null default now()
);

-- Row-level security: the app server connects as the table owner (bypasses RLS).
-- No policies for anon/authenticated, so Supabase's public API exposes nothing.
alter table profiles enable row level security;
alter table suppliers enable row level security;
alter table supplier_wallets enable row level security;
alter table invoices enable row level security;
alter table invoice_approvals enable row level security;
alter table payment_attempts enable row level security;
alter table verified_transfers enable row level security;
alter table reconciliation_results enable row level security;
alter table exceptions enable row level security;
alter table exception_notes enable row level security;
alter table audit_logs enable row level security;
alter table scan_cursors enable row level security;

insert into profiles (id, display_name, role) values
  ('00000000-0000-4000-8000-000000000001', 'Maya Chen (Finance Operator)', 'operator'),
  ('00000000-0000-4000-8000-000000000002', 'Daniel Okafor (Finance Approver)', 'approver');
`,
  },
  {
    id: "0002_attempt_level_results",
    sql: /* sql */ `
-- Attempt-level results (reverted, or a confirmed tx with no tUSD8 transfer) are unique per attempt.
drop index if exists reconciliation_reverted_once;
create unique index reconciliation_attempt_level_once on reconciliation_results(payment_attempt_id)
  where verified_transfer_id is null;
`,
  },
  {
    id: "0003_accounts",
    sql: /* sql */ `
-- Accounts: a profile with an email and a password hash can sign in. Demo profiles have neither
-- and are reachable only through "Try the demo".
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check check (role in ('admin','approver','operator','viewer','supplier'));
alter table profiles add column email text;
alter table profiles add column password_hash text;
alter table profiles add column supplier_id uuid references suppliers(id);
alter table profiles add column is_demo boolean not null default false;
create unique index profiles_email on profiles(lower(email)) where email is not null;
alter table profiles add constraint profiles_supplier_has_link check (role <> 'supplier' or supplier_id is not null);
update profiles set is_demo = true where id in ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
alter table profiles add column name text;
update profiles set name = split_part(display_name, ' (', 1);

-- Sessions: the cookie holds a random token; only its SHA-256 is stored.
create table sessions (
  token_hash text primary key,
  profile_id uuid not null references profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_profile on sessions(profile_id);

-- Supplier portal invites: a one-time link created by the payer for one supplier.
create table supplier_invites (
  token_hash text primary key,
  supplier_id uuid not null references suppliers(id),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  used_by uuid references profiles(id)
);

alter table sessions enable row level security;
alter table supplier_invites enable row level security;
`,
  },
];
