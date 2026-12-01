-- Mega Halal: kassa smenalari (교대). Har bir chek, qaytarish va qarz to'lovi
-- ochiq smenaga yoziladi. Smena yopilganda kassadagi pul sanaladi
-- ("ko'r sanash": kassir kutilgan summani ko'rmaydi).
-- Supabase SQL Editor'da "Run" qiling. Hech narsa o'chirilmaydi.

create table if not exists pos_shifts (
  id bigint generated always as identity primary key,
  staff_id uuid,
  staff_name text,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by text,
  opening_cash numeric not null default 0,
  opening_expected numeric,          -- oldingi smena kassada qoldirgan pul
  cash_expected numeric,
  cash_counted numeric,
  diff numeric,
  cash_left numeric,                 -- keyingi smenaga kassada qoldirildi
  bills jsonb,
  totals jsonb,
  note text,
  status text not null default 'open'
);
-- Bir vaqtda faqat bitta ochiq smena (bitta kassa)
create unique index if not exists pos_shifts_one_open on pos_shifts ((true)) where status = 'open';
create index if not exists pos_shifts_opened_idx on pos_shifts(opened_at desc);

alter table pos_sales add column if not exists shift_id bigint references pos_shifts(id) on delete set null;
alter table pos_sales add column if not exists cancelled_shift_id bigint references pos_shifts(id) on delete set null;
alter table customer_debts add column if not exists shift_id bigint references pos_shifts(id) on delete set null;
create index if not exists pos_sales_shift_idx on pos_sales(shift_id);
create index if not exists pos_sales_cancelled_shift_idx on pos_sales(cancelled_shift_id);
create index if not exists customer_debts_shift_idx on customer_debts(shift_id);

-- Yangi chek — ochiq smenaga
create or replace function pos_sales_set_shift()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' and new.shift_id is null then
    select id into new.shift_id from pos_shifts where status = 'open' limit 1;
  end if;
  if tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from 'cancelled' and new.cancelled_shift_id is null then
    select id into new.cancelled_shift_id from pos_shifts where status = 'open' limit 1;
  end if;
  return new;
end; $$;
drop trigger if exists trg_pos_sales_shift on pos_sales;
create trigger trg_pos_sales_shift before insert or update on pos_sales
  for each row execute function pos_sales_set_shift();

-- Qarz to'lovi — ochiq smenaga
create or replace function customer_debts_set_shift()
returns trigger language plpgsql as $$
begin
  if new.shift_id is null then
    select id into new.shift_id from pos_shifts where status = 'open' limit 1;
  end if;
  return new;
end; $$;
drop trigger if exists trg_customer_debts_shift on customer_debts;
create trigger trg_customer_debts_shift before insert on customer_debts
  for each row execute function customer_debts_set_shift();

-- Smena ochish. Ochiq smena bo'lsa — o'shani qaytaradi (yangisi ochilmaydi)
create or replace function pos_open_shift(p_staff_id uuid, p_staff_name text, p_opening numeric)
returns pos_shifts language plpgsql as $$
declare
  v pos_shifts%rowtype;
  v_prev numeric;
begin
  select * into v from pos_shifts where status = 'open' limit 1;
  if found then return v; end if;
  select cash_left into v_prev from pos_shifts where status = 'closed' order by closed_at desc limit 1;
  insert into pos_shifts (staff_id, staff_name, opening_cash, opening_expected)
  values (p_staff_id, p_staff_name, coalesce(p_opening, 0), v_prev)
  returning * into v;
  return v;
end; $$;

-- Smena hisob-kitobi (o'zgaruvchan — yopilgunga qadar)
create or replace function pos_shift_totals(p_id bigint)
returns jsonb language sql stable as $$
  with sh as (select * from pos_shifts where id = p_id),
  s as (select * from pos_sales where shift_id = p_id),
  ok as (select * from s where status <> 'cancelled'),
  rf as (select * from pos_sales where cancelled_shift_id = p_id),
  dp as (select * from customer_debts where shift_id = p_id and amount < 0 and sale_id is null)
  select jsonb_build_object(
    'count', (select count(*) from ok),
    'revenue', (select coalesce(sum(total), 0) from ok),
    'discount', (select coalesce(sum(item_discount + customer_discount), 0) from ok),
    'bonus_used', (select coalesce(sum(bonus_used), 0) from ok),
    'by_method', (select coalesce(jsonb_object_agg(payment_method, jsonb_build_object('count', n, 'sum', v)), '{}'::jsonb)
                  from (select payment_method, count(*) n, sum(total) v from ok group by 1) x),
    'refunds', (select coalesce(jsonb_object_agg(payment_method, jsonb_build_object('count', n, 'sum', v)), '{}'::jsonb)
                  from (select payment_method, count(*) n, sum(total) v from rf group by 1) x),
    'debt_paid', (select coalesce(jsonb_object_agg(coalesce(payment_method, 'cash'), v), '{}'::jsonb)
                  from (select payment_method, -sum(amount) v from dp group by 1) x),
    'cash_sales', (select coalesce(sum(total), 0) from s where payment_method = 'cash'),
    'cash_refunds', (select coalesce(sum(total), 0) from rf where payment_method = 'cash'),
    'cash_debt_paid', (select coalesce(-sum(amount), 0) from dp where coalesce(payment_method, 'cash') = 'cash'),
    'cash_expected', (select opening_cash from sh)
       + (select coalesce(sum(total), 0) from s where payment_method = 'cash')
       - (select coalesce(sum(total), 0) from rf where payment_method = 'cash')
       + (select coalesce(-sum(amount), 0) from dp where coalesce(payment_method, 'cash') = 'cash')
  );
$$;

-- Smenani yopish: kutilgan summa serverda hisoblanadi, farq yoziladi
create or replace function pos_close_shift(p_id bigint, p_counted numeric, p_left numeric, p_bills jsonb, p_note text, p_closed_by text)
returns pos_shifts language plpgsql as $$
declare
  v pos_shifts%rowtype;
  t jsonb;
begin
  select * into v from pos_shifts where id = p_id for update;
  if not found then raise exception 'Smena topilmadi'; end if;
  if v.status = 'closed' then raise exception 'Bu smena allaqachon yopilgan'; end if;
  t := pos_shift_totals(p_id);
  update pos_shifts set
    status = 'closed', closed_at = now(), closed_by = p_closed_by,
    cash_expected = (t->>'cash_expected')::numeric,
    cash_counted = p_counted,
    diff = p_counted - (t->>'cash_expected')::numeric,
    cash_left = least(coalesce(p_left, 0), p_counted),
    bills = p_bills, totals = t, note = nullif(p_note, '')
  where id = p_id
  returning * into v;
  return v;
end; $$;
