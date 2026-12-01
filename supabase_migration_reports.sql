-- Mega Halal: Hisobotlar va kun yopish (마감).
-- Supabase SQL Editor'da "Run" qiling. Hech narsa o'chirilmaydi.

-- 1) Sotilgan paytdagi kelgan narx har bir chek qatorida saqlanadi
-- (keyin kelgan narx o'zgarsa ham, o'sha kungi foyda to'g'ri hisoblanadi)
alter table pos_sale_items add column if not exists cost_price numeric;

create or replace function pos_sale_items_set_cost()
returns trigger
language plpgsql
as $$
begin
  if new.cost_price is null and new.product_id is not null then
    select cost_price into new.cost_price from products where id = new.product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_pos_sale_items_cost on pos_sale_items;
create trigger trg_pos_sale_items_cost before insert on pos_sale_items
  for each row execute function pos_sale_items_set_cost();

-- Oldingi sotuvlarga hozirgi kelgan narx yoziladi
update pos_sale_items i set cost_price = p.cost_price
  from products p where i.cost_price is null and p.id = i.product_id and p.cost_price is not null;

create index if not exists pos_sale_items_sale_idx on pos_sale_items(sale_id);
create index if not exists customer_debts_created_idx on customer_debts(created_at);

-- 2) Kun yopish yozuvlari
create table if not exists pos_day_close (
  id bigint generated always as identity primary key,
  close_date date not null unique,
  opening_cash numeric not null default 0,
  cash_expected numeric not null default 0,
  cash_counted numeric,
  diff numeric,
  totals jsonb,
  note text,
  staff_name text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 3) Hisobot: tanlangan sanalar oralig'i (Seul vaqti bilan) bo'yicha hamma narsa bitta so'rovda
create or replace function pos_report(p_from date, p_to date)
returns jsonb
language sql
stable
as $$
  with s as (
    select *, (created_at at time zone 'Asia/Seoul') as lt
    from pos_sales
    where created_at >= (p_from::timestamp at time zone 'Asia/Seoul')
      and created_at < ((p_to + 1)::timestamp at time zone 'Asia/Seoul')
  ),
  ok as (select * from s where status <> 'cancelled'),
  it as (
    select i.product_id, i.product_name, i.quantity, i.line_total,
      -- mijoz chegirmasi va bonus chek bo'yicha mahsulotlarga taqsimlanadi
      i.line_total * ok.total / nullif(sum(i.line_total) over (partition by i.sale_id), 0) as net,
      coalesce(i.cost_price, p.cost_price) as cost
    from pos_sale_items i
    join ok on ok.id = i.sale_id
    left join products p on p.id = i.product_id
  ),
  refunds as (
    select * from pos_sales
    where status = 'cancelled'
      and cancelled_at >= (p_from::timestamp at time zone 'Asia/Seoul')
      and cancelled_at < ((p_to + 1)::timestamp at time zone 'Asia/Seoul')
  ),
  debt_paid as (
    select * from customer_debts
    where amount < 0 and sale_id is null
      and created_at >= (p_from::timestamp at time zone 'Asia/Seoul')
      and created_at < ((p_to + 1)::timestamp at time zone 'Asia/Seoul')
  )
  select jsonb_build_object(
    'summary', (
      select jsonb_build_object(
        'count', count(*),
        'revenue', coalesce(sum(total), 0),
        'subtotal', coalesce(sum(subtotal), 0),
        'discount', coalesce(sum(item_discount + customer_discount), 0),
        'bonus_used', coalesce(sum(bonus_used), 0),
        'bonus_earned', coalesce(sum(bonus_earned), 0),
        'customers', count(distinct customer_id),
        'with_customer', count(customer_id)
      ) from ok
    ),
    'by_method', (
      select coalesce(jsonb_object_agg(payment_method, jsonb_build_object('count', n, 'sum', v)), '{}'::jsonb)
      from (select payment_method, count(*) n, sum(total) v from ok group by 1) x
    ),
    'cancelled', (select jsonb_build_object('count', count(*), 'sum', coalesce(sum(total), 0)) from s where status = 'cancelled'),
    'items', (
      select jsonb_build_object(
        'qty', coalesce(sum(quantity), 0),
        'revenue_with_cost', coalesce(round(sum(net) filter (where cost > 0)), 0),
        'cost', coalesce(round(sum(quantity * cost) filter (where cost > 0)), 0),
        'revenue_no_cost', coalesce(round(sum(net) filter (where cost is null or cost <= 0)), 0)
      ) from it
    ),
    'by_day', (
      select coalesce(jsonb_agg(jsonb_build_object('d', d, 'count', n, 'sum', v) order by d), '[]'::jsonb)
      from (select lt::date d, count(*) n, sum(total) v from ok group by 1) x
    ),
    'by_hour', (
      select coalesce(jsonb_agg(jsonb_build_object('h', h, 'count', n, 'sum', v) order by h), '[]'::jsonb)
      from (select extract(hour from lt)::int h, count(*) n, sum(total) v from ok group by 1) x
    ),
    'by_weekday', (
      select coalesce(jsonb_agg(jsonb_build_object('w', w, 'count', n, 'sum', v) order by w), '[]'::jsonb)
      from (select extract(isodow from lt)::int w, count(*) n, sum(total) v from ok group by 1) x
    ),
    'by_cashier', (
      select coalesce(jsonb_agg(jsonb_build_object('name', c, 'count', n, 'sum', v) order by v desc), '[]'::jsonb)
      from (select coalesce(cashier, '—') c, count(*) n, sum(total) v from ok group by 1) x
    ),
    'products', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', product_id, 'name', name, 'qty', qty, 'revenue', revenue, 'cost', cost
      )), '[]'::jsonb)
      from (
        select product_id, max(product_name) as name, sum(quantity) qty, round(sum(net)) revenue,
          case when bool_and(cost > 0) then round(sum(quantity * cost)) end as cost
        from it group by product_id, case when product_id is null then product_name end
      ) x
    ),
    -- Kassa qutisi uchun: o'sha kunlardagi BARCHA sotuvlar (keyin bekor qilinganlari ham),
    -- o'sha kunlarda qaytarilgan pullar va to'langan qarzlar — to'lov turi bo'yicha
    'drawer', jsonb_build_object(
      'sales', (select coalesce(jsonb_object_agg(payment_method, v), '{}'::jsonb) from (select payment_method, sum(total) v from s group by 1) x),
      'refunds', (select coalesce(jsonb_object_agg(payment_method, v), '{}'::jsonb) from (select payment_method, sum(total) v from refunds group by 1) x),
      'debt_paid', (select coalesce(jsonb_object_agg(coalesce(payment_method, 'cash'), v), '{}'::jsonb) from (select payment_method, -sum(amount) v from debt_paid group by 1) x)
    )
  );
$$;
