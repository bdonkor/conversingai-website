-- Renewal invoices. Run once, after schema-4-trial.sql.
create table invoices (
  id uuid primary key default gen_random_uuid(),
  number int generated always as identity (start with 1001),
  client_id uuid references clients(id) on delete set null,
  client_name text not null, email text not null,
  plan text not null check (plan in ('starter','unlimited')),
  period text not null check (period in ('month','year')),
  usd int not null, period_end timestamptz not null,
  -- replaced: the client paid for a different plan or period instead
  status text not null default 'open' check (status in ('open','paid','replaced')),
  issued_at timestamptz not null default now(), closed_at timestamptz
);
create unique index invoices_one_open on invoices (client_id) where status = 'open';
