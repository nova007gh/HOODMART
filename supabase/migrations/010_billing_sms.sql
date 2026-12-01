-- 010: per-store billing SMS contacts + renewal reminder jobs
--
-- The billing contact is the phone that receives renewal reminders (7 days and
-- 1 day before a trial/paid period ends). It is deliberately kept OUT of the
-- `stores` table and has RLS enabled with no policies, so store-facing
-- dashboards cannot read it. Only the service role (owner console + cron) can.

create table if not exists public.store_billing_contacts (
  store_id uuid primary key references public.stores(id) on delete cascade,
  phone text not null check (phone ~ '^233[0-9]{9}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.store_billing_contacts enable row level security;

-- No policies on purpose: service role only.

-- The shared SMS outbox gains a `renewal` kind.
alter table public.sms_report_outbox
  drop constraint if exists sms_report_outbox_kind_check;
alter table public.sms_report_outbox
  add constraint sms_report_outbox_kind_check
  check (kind = any (array['daily'::text, 'monthly'::text, 'renewal'::text]));

-- Every existing store gets the platform billing contact.
insert into public.store_billing_contacts (store_id, phone)
select id, '233244647510' from public.stores
on conflict (store_id) do nothing;

-- New stores get it automatically.
create or replace function public.ensure_store_billing_contact()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.store_billing_contacts (store_id, phone)
  values (new.id, '233244647510')
  on conflict (store_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_store_created_billing_contact on public.stores;
create trigger on_store_created_billing_contact
  after insert on public.stores
  for each row execute function public.ensure_store_billing_contact();
