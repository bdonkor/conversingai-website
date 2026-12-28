-- Free trial. Run once, after schema-3-yearly.sql.
-- A client who has never paid may use the service; the API limits them to 10 reviews.
create or replace function is_open(c clients) returns boolean language sql stable as
  $$ select $1.active and ($1.free or $1.paid_until is null or $1.paid_until + interval '3 days' > now()) $$;
