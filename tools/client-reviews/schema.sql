create table clients (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  email text not null unique check (email = lower(email)),
  website text not null default '',
  color text not null default '#12224a' check (color ~ '^#[0-9a-f]{6}$'),
  logo bytea, logo_type text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table reviews (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id) on delete cascade,
  status text not null default 'new' check (status in ('new','live','hidden')),
  name text not null, role text not null default '', business text not null default '',
  rating int not null check (rating between 1 and 5),
  body text not null,
  photo bytea, photo_type text,
  consent_at timestamptz not null, submitted_at timestamptz not null default now(), approved_at timestamptz
);
create index reviews_client on reviews (client_id, status, submitted_at desc);
-- client_id null means the owner
create table login_codes (
  id uuid primary key, email text not null, client_id uuid references clients(id) on delete cascade,
  code_hash text not null, attempts int not null default 0,
  created_at timestamptz not null default now(), expires_at timestamptz not null
);
create table sessions (
  token_hash text primary key, client_id uuid references clients(id) on delete cascade,
  expires_at timestamptz not null
);
