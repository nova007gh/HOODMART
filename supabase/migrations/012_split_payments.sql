-- Split payments: one sale can be paid with several methods
-- (e.g. GH₵50 cash + GH₵60 mobile money for a GH₵100 bill).
--
-- `sales.paymentMethod` keeps holding "cash" / "mobile" / "card" for simple
-- sales and "split" when more than one method was used. The individual legs
-- are stored as JSON so reports can attribute the amount to each method.

alter table public.sales
  add column if not exists payments jsonb not null default '[]'::jsonb;

comment on column public.sales.payments is
  'Payment legs for split sales: [{ method, amount, label, reference, network, number, last4 }]';
