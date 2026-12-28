-- Yearly payment. Run once, after schema-2-plans.sql.
alter table payments add column period text not null default 'month' check (period in ('month','year'));
