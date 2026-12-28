-- Plans and payments. Run once, after schema.sql.
alter table clients
  add column free boolean not null default false,          -- added by us, no payment needed
  add column plan text check (plan in ('starter','unlimited')),
  add column paid_until timestamptz,
  add column notice int not null default 0;                -- last reminder sent for this paid period
update clients set free = true;                            -- everyone from before plans existed
create table payments (
  id uuid primary key default gen_random_uuid(),           -- the Paystack reference is 'cr-' and this id
  client_id uuid references clients(id) on delete set null,
  client_name text not null, email text not null,          -- kept if the client is deleted
  plan text not null check (plan in ('starter','unlimited')),
  amount int not null check (amount > 0),                  -- pesewas
  status text not null default 'pending' check (status in ('pending','paid')),
  created_at timestamptz not null default now(), paid_at timestamptz
);
create index payments_client on payments (client_id, status, created_at desc);
alter table login_codes add column signup jsonb;           -- a new client's details until the email is proved
-- May this client use the service now? Three days' grace after the paid month.
create function is_open(c clients) returns boolean language sql stable as
  $$ select $1.active and ($1.free or coalesce($1.paid_until + interval '3 days' > now(), false)) $$;
