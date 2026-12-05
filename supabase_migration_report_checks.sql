-- Kassa hisoboti: har bir mahsulot nechta chekda sotilgani (객수).
-- Supabase SQL Editor'da Run qiling. Hech narsa o'chirilmaydi.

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
    select i.sale_id, i.product_id, i.product_name, p.supplier, p.category, i.quantity, i.line_total,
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
        'id', product_id, 'name', name, 'qty', qty, 'revenue', revenue, 'cost', cost, 'checks', checks
      )), '[]'::jsonb)
      from (
        select product_id, max(product_name) as name, sum(quantity) qty, round(sum(net)) revenue, count(distinct sale_id) checks,
          case when bool_and(cost > 0) then round(sum(quantity * cost)) end as cost
        from it group by product_id, case when product_id is null then product_name end
      ) x
    ),
    -- Firma va katalog bo'yicha (객수 — nechta chekda bo'lgani, takrorlanmasdan)
    'by_supplier', (
      select coalesce(jsonb_agg(jsonb_build_object('name', g, 'qty', qty, 'revenue', revenue, 'cost', cost, 'checks', checks)), '[]'::jsonb)
      from (
        select coalesce(nullif(supplier, ''), case when product_id is null then 'Erkin narxli' else 'Firmasiz' end) g,
          sum(quantity) qty, round(sum(net)) revenue, count(distinct sale_id) checks,
          case when bool_and(cost > 0) then round(sum(quantity * cost)) end as cost
        from it group by 1
      ) x
    ),
    'by_category', (
      select coalesce(jsonb_agg(jsonb_build_object('name', g, 'qty', qty, 'revenue', revenue, 'cost', cost, 'checks', checks)), '[]'::jsonb)
      from (
        select coalesce(nullif(category, ''), case when product_id is null then 'Erkin narxli' else 'Katalogsiz' end) g,
          sum(quantity) qty, round(sum(net)) revenue, count(distinct sale_id) checks,
          case when bool_and(cost > 0) then round(sum(quantity * cost)) end as cost
        from it group by 1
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
