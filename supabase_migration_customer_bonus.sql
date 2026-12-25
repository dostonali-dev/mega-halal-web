-- Mijozga alohida bonus foizi.
-- Chegirma (discount_percent) — xariddan DARHOL ayiriladi.
-- Bonus (bonus_percent)       — xariddan mijoz hisobiga TO'PLANADI; bo'sh bo'lsa umumiy foiz (pos_settings.bonus_percent).
-- Supabase SQL Editor'da Run qiling. Hech narsa o'chirilmaydi.

alter table profiles add column if not exists bonus_percent numeric;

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
    -- Mijozning o'z bonus foizi bo'lsa — o'sha, bo'lmasa umumiy (pos_settings)
    select coalesce(p.bonus_percent, s.bonus_percent) into v_bonus_pct
      from pos_settings s left join profiles p on p.id = v_customer
     where s.id = 1;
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

-- Mijozga "0.5% bonus" deb chegirma maydoniga yozilganlarni tuzatish:
-- chegirma 0.5% bo'lganlarning chegirmasi 0 qilinadi (umumiy 0.5% bonus baribir to'planadi).
update profiles set discount_percent = 0 where discount_percent = 0.5;
