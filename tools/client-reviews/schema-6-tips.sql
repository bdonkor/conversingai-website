-- Tips by email during the free trial. Run once, after schema-5-invoices.sql.
alter table clients
  add column tip int not null default 0,                   -- how many of the tips have gone out
  add column tip_at timestamptz,                           -- when the last one went
  add column used_notice int not null default 0,           -- 1: told that few free reviews are left, 2: told they are used
  add column tips_off boolean not null default false;      -- they pressed the stop link
