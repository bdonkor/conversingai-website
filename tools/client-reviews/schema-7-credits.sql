-- Credits in place of monthly plans. Run once, after schema-6-tips.sql.
-- One credit is used the first time a review is approved. Credits do not expire.
-- No longer used, kept for old records: clients.plan, paid_until and notice, payments.plan and period, and the invoices table.
alter table clients
  add column credits int not null default 5 check (credits >= 0),   -- 5 free ones to start
  add column bought int not null default 0;                         -- all credits ever paid for
alter table reviews add column charged boolean not null default false;   -- approved once already, so showing it again is free
alter table payments alter column plan drop not null, add column credits int check (credits > 0);
-- Everyone from before keeps what was left of the 20 free reviews they were promised.
update clients c set credits = greatest(20 - (select count(*) from reviews r where r.client_id = c.id and r.status <> 'new'), 0) where not free;
update reviews set charged = true where approved_at is not null or status = 'live';
update payments set credits = case plan when 'starter' then 25 else 100 end where status = 'pending';
-- Reviews stay on the website for good, unless we switch the client off.
create or replace function is_open(c clients) returns boolean language sql stable as $$ select $1.active $$;
