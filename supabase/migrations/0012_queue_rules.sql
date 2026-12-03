-- Automatic round queue + listing rules (approved 2026-12-03).
--
-- Run step 0 first (read-only); it must return no rows or the unique index in
-- step 4 fails. Then run the transaction. Step 8 lists manual rows that need a
-- brokerage label before they can be queued.

-- 0. Pre-check: duplicate EXR URLs would block the unique index.
select exr_listing_url, count(*) from listings
where exr_listing_url is not null group by 1 having count(*) > 1;

begin;

-- 1. Provenance, permission, takedown, queue flags.
alter table listings
  add column if not exists listing_brokerage   text,
  add column if not exists permission_received boolean not null default false,
  add column if not exists rent_kind           text not null default 'listed'
    check (rent_kind in ('listed', 'leased')),
  add column if not exists leased_at           date,
  add column if not exists removed_at          timestamptz,
  add column if not exists removal_reason      text,
  add column if not exists needs_attention     text[] not null default '{}',
  -- Building identity for the 30-day no-repeat rule: street address only,
  -- unit and anything after the first comma stripped, lowercased.
  add column if not exists building_key text generated always as (
    nullif(trim(regexp_replace(
      lower(split_part(split_part(coalesce(address, ''), ',', 1), '#', 1)),
      '[^a-z0-9]+', ' ', 'g')), '')
  ) stored;

-- 2. New sources: Leasing-OS one-time seed, and StreetEasy imports.
alter table listings drop constraint if exists listings_source_check;
alter table listings add constraint listings_source_check
  check (source in ('manual', 'exr', 'exr_archive', 'streeteasy'));

-- 3. Backfill brokerage for EXR-scraped rows only. Manual rows stay NULL
--    (some are StreetEasy imports of other brokers' units) and are excluded
--    from the queue until labeled.
update listings set listing_brokerage = 'EXR'
where source = 'exr' and listing_brokerage is null;

-- 4. Dedupe and lookup indexes.
create unique index if not exists listings_exr_url_key
  on listings (exr_listing_url) where exr_listing_url is not null;
create index if not exists listings_building_key_idx on listings (building_key);

-- 5. The single definition of "may become a round". security_invoker keeps
--    the zero-client-access rule: anon still reads nothing.
create or replace view featurable_listings with (security_invoker = true) as
select * from listings
where status = 'active'
  and review_status = 'ready'
  and removed_at is null
  and listing_brokerage is not null
  and jsonb_array_length(photos) > 0
  and actual_rent > 0
  and (is_off_market or permission_received);

-- 6. Hard gate: no round, scheduled or live, for a taken-down listing, an
--    unlabeled one, or an on-market one without permission (19 NYCRR 175.25).
create or replace function enforce_round_rules() returns trigger
language plpgsql as $$
declare l listings%rowtype;
begin
  select * into l from listings where id = new.listing_id;
  if l.removed_at is not null then
    raise exception 'Listing % was taken down', new.listing_id;
  end if;
  if l.listing_brokerage is null then
    raise exception 'Listing % has no listing_brokerage', new.listing_id;
  end if;
  if not (l.is_off_market or l.permission_received) then
    raise exception 'Listing % is on-market without broker permission (19 NYCRR 175.25)', new.listing_id;
  end if;
  return new;
end $$;

drop trigger if exists scheduled_round_rules on scheduled_challenges;
create trigger scheduled_round_rules
  before insert or update of listing_id on scheduled_challenges
  for each row execute function enforce_round_rules();

drop trigger if exists daily_round_rules on daily_challenges;
create trigger daily_round_rules
  before insert or update of listing_id on daily_challenges
  for each row execute function enforce_round_rules();

-- 7. Low-queue alert log: at most one email per day.
create table if not exists queue_alerts (
  alert_date  date primary key,
  days_queued int not null,
  sent_at     timestamptz not null default now()
);
alter table queue_alerts enable row level security;

commit;

-- 8. After commit (read-only): manual rows needing a brokerage label.
select id, neighborhood, actual_rent, listing_url
from listings where listing_brokerage is null and status = 'active';
