-- Mega Halal: aralash to'lov (masalan 6,000 naqd + 4,000 karta).
-- Har bir chekda har bir to'lov turidan qancha tushgani alohida saqlanadi;
-- hisobot va smena kassasi shu ustunlar bo'yicha hisoblanadi.
-- Supabase SQL Editor'da "Run" qiling. Hech narsa o'chirilmaydi.

alter table pos_sales add column if not exists paid_cash numeric not null default 0;
alter table pos_sales add column if not exists paid_card numeric not null default 0;
alter table pos_sales add column if not exists paid_transfer numeric not null default 0;

-- "mixed" (aralash) to'lov turiga ruxsat
alter table pos_sales drop constraint if exists pos_sales_payment_method_check;
alter table pos_sales add constraint pos_sales_payment_method_check
  check (payment_method in ('cash', 'transfer', 'card', 'debt', 'mixed'));

-- Eski cheklar: to'lov turiga qarab to'ldiriladi
update pos_sales set paid_cash = total where payment_method = 'cash' and paid_cash = 0 and paid_card = 0 and paid_transfer = 0;
update pos_sales set paid_card = total where payment_method = 'card' and paid_cash = 0 and paid_card = 0 and paid_transfer = 0;
update pos_sales set paid_transfer = total where payment_method = 'transfer' and paid_cash = 0 and paid_card = 0 and paid_transfer = 0;

create or replace function pos_create_sale(p_sale jsonb, p_items jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_sale_id bigint;
  v_customer uuid := nullif(p_sale->>'customer_id', '')::uuid;
  v_method text := p_sale->>'payment_method';
  v_total numeric := round((p_sale->>'total')::numeric);
  v_bonus_used numeric := coalesce((p_sale->>'bonus_used')::numeric, 0);
  v_bonus_pct numeric;
  v_bonus_earned numeric := 0;
  v_balance numeric;
  v_item jsonb;
  v_after numeric;
  v_paid_cash numeric := 0;
  v_paid_card numeric := 0;
  v_paid_transfer numeric := 0;
begin
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Chekda mahsulot yo''q';
  end if;
  if v_method = 'debt' and v_customer is null then
    raise exception 'Qarzga berish uchun mijoz tanlanishi kerak';
  end if;
  if v_method not in ('cash', 'card', 'transfer', 'debt', 'mixed') then
    raise exception 'Noma''lum to''lov turi';
  end if;
  -- Har bir to'lov turidan qancha tushgani (aralash to'lovda — qismlar)
  if v_method = 'mixed' then
    v_paid_cash := round(coalesce((p_sale->>'paid_cash')::numeric, 0));
    v_paid_card := round(coalesce((p_sale->>'paid_card')::numeric, 0));
    v_paid_transfer := round(coalesce((p_sale->>'paid_transfer')::numeric, 0));
    if v_paid_cash < 0 or v_paid_card < 0 or v_paid_transfer < 0 or v_paid_cash + v_paid_card + v_paid_transfer <> v_total then
      raise exception 'Aralash to''lov qismlari jami summaga teng emas';
    end if;
  elsif v_method = 'cash' then v_paid_cash := v_total;
  elsif v_method = 'card' then v_paid_card := v_total;
  elsif v_method = 'transfer' then v_paid_transfer := v_total;
  end if;

  if v_customer is not null and v_bonus_used > 0 then
    select coalesce(bonus_balance, 0) into v_balance from profiles where id = v_customer for update;
    if v_balance < v_bonus_used then
      raise exception 'Bonus balansi yetarli emas';
    end if;
  end if;

  if v_customer is not null and v_method <> 'debt' then
    select bonus_percent into v_bonus_pct from pos_settings where id = 1;
    v_bonus_earned := floor(v_total * coalesce(v_bonus_pct, 0) / 100);
  end if;

  insert into pos_sales (
    customer_id, customer_name, customer_phone, subtotal, item_discount,
    customer_discount, bonus_used, total, payment_method, cash_received,
    change_amount, bonus_earned, cashier, paid_cash, paid_card, paid_transfer
  ) values (
    v_customer, p_sale->>'customer_name', p_sale->>'customer_phone',
    (p_sale->>'subtotal')::numeric, coalesce((p_sale->>'item_discount')::numeric, 0),
    coalesce((p_sale->>'customer_discount')::numeric, 0), v_bonus_used, v_total,
    v_method, (p_sale->>'cash_received')::numeric, (p_sale->>'change_amount')::numeric,
    v_bonus_earned, p_sale->>'cashier', v_paid_cash, v_paid_card, v_paid_transfer
  ) returning id into v_sale_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into pos_sale_items (sale_id, product_id, product_name, barcode, quantity, unit_price, discount, line_total)
    values (
      v_sale_id, nullif(v_item->>'product_id', '')::bigint, v_item->>'product_name', v_item->>'barcode',
      (v_item->>'quantity')::numeric, (v_item->>'unit_price')::numeric,
      coalesce((v_item->>'discount')::numeric, 0), (v_item->>'line_total')::numeric
    );
    if nullif(v_item->>'product_id', '') is not null then
      update products
        set stock = greatest(coalesce(stock, 0) - (v_item->>'quantity')::numeric, 0)
        where id = (v_item->>'product_id')::bigint
        returning stock into v_after;
      insert into stock_movements (product_id, product_name, delta, stock_after, kind, doc_id, staff_name)
      values ((v_item->>'product_id')::bigint, v_item->>'product_name', -(v_item->>'quantity')::numeric, v_after, 'sale', v_sale_id, p_sale->>'cashier');
    end if;
  end loop;

  if v_customer is not null then
    update profiles
      set bonus_balance = greatest(coalesce(bonus_balance, 0) - v_bonus_used + v_bonus_earned, 0)
      where id = v_customer;
  end if;

  if v_method = 'debt' then
    insert into customer_debts (customer_id, sale_id, amount, comment)
      values (v_customer, v_sale_id, v_total, 'Kassa: chek #' || v_sale_id);
    update profiles set debt_balance = coalesce(debt_balance, 0) + v_total where id = v_customer;
  end if;

  return jsonb_build_object('sale_id', v_sale_id, 'bonus_earned', v_bonus_earned, 'created_at', now());
end;
$$;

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
      select coalesce(jsonb_object_agg(m, jsonb_build_object('count', n, 'sum', v)), '{}'::jsonb)
      from (
        select 'cash' m, count(*) filter (where paid_cash > 0) n, coalesce(sum(paid_cash), 0) v from ok
        union all select 'card', count(*) filter (where paid_card > 0), coalesce(sum(paid_card), 0) from ok
        union all select 'transfer', count(*) filter (where paid_transfer > 0), coalesce(sum(paid_transfer), 0) from ok
        union all select 'debt', count(*) filter (where payment_method = 'debt'), coalesce(sum(total) filter (where payment_method = 'debt'), 0) from ok
      ) x where v > 0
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
      'sales', (select jsonb_build_object('cash', coalesce(sum(paid_cash), 0), 'card', coalesce(sum(paid_card), 0), 'transfer', coalesce(sum(paid_transfer), 0),
                 'debt', coalesce(sum(total) filter (where payment_method = 'debt'), 0)) from s),
      'refunds', (select jsonb_build_object('cash', coalesce(sum(paid_cash), 0), 'card', coalesce(sum(paid_card), 0), 'transfer', coalesce(sum(paid_transfer), 0),
                 'debt', coalesce(sum(total) filter (where payment_method = 'debt'), 0)) from refunds),
      'debt_paid', (select coalesce(jsonb_object_agg(coalesce(payment_method, 'cash'), v), '{}'::jsonb) from (select payment_method, -sum(amount) v from debt_paid group by 1) x)
    )
  );
$$;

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
    'by_method', (select coalesce(jsonb_object_agg(m, jsonb_build_object('count', n, 'sum', v)), '{}'::jsonb) from (
        select 'cash' m, count(*) filter (where paid_cash > 0) n, coalesce(sum(paid_cash), 0) v from ok
        union all select 'card', count(*) filter (where paid_card > 0), coalesce(sum(paid_card), 0) from ok
        union all select 'transfer', count(*) filter (where paid_transfer > 0), coalesce(sum(paid_transfer), 0) from ok
        union all select 'debt', count(*) filter (where payment_method = 'debt'), coalesce(sum(total) filter (where payment_method = 'debt'), 0) from ok
      ) x where v > 0),
    'refunds', (select coalesce(jsonb_object_agg(m, jsonb_build_object('count', n, 'sum', v)), '{}'::jsonb) from (
        select 'cash' m, count(*) filter (where paid_cash > 0) n, coalesce(sum(paid_cash), 0) v from rf
        union all select 'card', count(*) filter (where paid_card > 0), coalesce(sum(paid_card), 0) from rf
        union all select 'transfer', count(*) filter (where paid_transfer > 0), coalesce(sum(paid_transfer), 0) from rf
        union all select 'debt', count(*) filter (where payment_method = 'debt'), coalesce(sum(total) filter (where payment_method = 'debt'), 0) from rf
      ) x where v > 0),
    'debt_paid', (select coalesce(jsonb_object_agg(coalesce(payment_method, 'cash'), v), '{}'::jsonb)
                  from (select payment_method, -sum(amount) v from dp group by 1) x),
    'cash_sales', (select coalesce(sum(paid_cash), 0) from s),
    'cash_refunds', (select coalesce(sum(paid_cash), 0) from rf),
    'cash_debt_paid', (select coalesce(-sum(amount), 0) from dp where coalesce(payment_method, 'cash') = 'cash'),
    'cash_expected', (select opening_cash from sh)
       + (select coalesce(sum(paid_cash), 0) from s)
       - (select coalesce(sum(paid_cash), 0) from rf)
       + (select coalesce(-sum(amount), 0) from dp where coalesce(payment_method, 'cash') = 'cash')
  );
$$;
