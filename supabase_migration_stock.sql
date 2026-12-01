-- Mega Halal: Kirim (매입전표) va Ombor (inventarizatsiya, hisobdan chiqarish,
-- qoldiq harakatlari tarixi). Supabase SQL Editor'da "Run" qiling.
-- Hech narsa o'chirilmaydi; kassa funksiyalari yangi versiyaga almashadi
-- (endi har bir sotuv qoldiq tarixiga ham yoziladi).

-- 1) Qoldiq harakatlari tarixi: har bir o'zgarish — kim, qachon, nima uchun
create table if not exists stock_movements (
  id bigint generated always as identity primary key,
  product_id bigint references products(id) on delete set null,
  product_name text,
  delta numeric not null,
  stock_after numeric,
  kind text not null, -- purchase | count | writeoff | sale | sale_cancel | purchase_cancel
  doc_id bigint,
  note text,
  staff_name text,
  created_at timestamptz default now()
);
create index if not exists stock_movements_product_idx on stock_movements(product_id, created_at desc);
create index if not exists stock_movements_created_idx on stock_movements(created_at desc);

-- 2) Kirim hujjatlari
create table if not exists purchases (
  id bigint generated always as identity primary key,
  supplier text,
  doc_date date not null default current_date,
  note text,
  total numeric not null default 0,
  item_count int not null default 0,
  staff_name text,
  status text not null default 'done',
  cancelled_at timestamptz,
  created_at timestamptz default now()
);
create index if not exists purchases_date_idx on purchases(doc_date desc);

create table if not exists purchase_items (
  id bigint generated always as identity primary key,
  purchase_id bigint not null references purchases(id) on delete cascade,
  product_id bigint references products(id) on delete set null,
  product_name text not null,
  barcode text,
  qty numeric not null,
  cost_price numeric not null default 0,
  line_total numeric not null default 0,
  new_store_price numeric
);
create index if not exists purchase_items_purchase_idx on purchase_items(purchase_id);
create index if not exists purchase_items_product_idx on purchase_items(product_id);

-- 3) Kirimni saqlash (atomik): qoldiq oshadi, kelgan narx yangilanadi,
-- kerak bo'lsa magazin narxi ham o'zgaradi, tarixga yoziladi
create or replace function pos_create_purchase(p_head jsonb, p_items jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_id bigint;
  v_item jsonb;
  v_pid bigint;
  v_qty numeric;
  v_cost numeric;
  v_new_price numeric;
  v_total numeric := 0;
  v_count int := 0;
  v_after numeric;
  v_staff text := p_head->>'staff_name';
begin
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Kirimda mahsulot yo''q';
  end if;

  insert into purchases (supplier, doc_date, note, staff_name)
  values (nullif(p_head->>'supplier', ''), coalesce(nullif(p_head->>'doc_date', '')::date, current_date), nullif(p_head->>'note', ''), v_staff)
  returning id into v_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := nullif(v_item->>'product_id', '')::bigint;
    v_qty := coalesce((v_item->>'qty')::numeric, 0);
    v_cost := coalesce((v_item->>'cost_price')::numeric, 0);
    v_new_price := nullif(v_item->>'new_store_price', '')::numeric;
    if v_qty <= 0 then continue; end if;

    insert into purchase_items (purchase_id, product_id, product_name, barcode, qty, cost_price, line_total, new_store_price)
    values (v_id, v_pid, v_item->>'product_name', v_item->>'barcode', v_qty, v_cost, round(v_qty * v_cost), v_new_price);
    v_total := v_total + round(v_qty * v_cost);
    v_count := v_count + 1;

    if v_pid is not null then
      update products set
        stock = coalesce(stock, 0) + v_qty,
        cost_price = case when v_cost > 0 then v_cost else cost_price end,
        in_stock = true,
        store_price = coalesce(v_new_price, store_price),
        price = case when v_new_price is not null and not coalesce(online_price_custom, false) then v_new_price else price end
      where id = v_pid
      returning stock into v_after;
      insert into stock_movements (product_id, product_name, delta, stock_after, kind, doc_id, note, staff_name)
      values (v_pid, v_item->>'product_name', v_qty, v_after, 'purchase', v_id, p_head->>'supplier', v_staff);
    end if;
  end loop;

  update purchases set total = v_total, item_count = v_count where id = v_id;
  return jsonb_build_object('purchase_id', v_id, 'total', v_total, 'items', v_count);
end;
$$;

-- 4) Kirimni bekor qilish (noto'g'ri kiritilgan bo'lsa): qoldiq qaytadi
create or replace function pos_cancel_purchase(p_id bigint, p_staff text default null)
returns void
language plpgsql
as $$
declare
  v_item record;
  v_after numeric;
begin
  if (select status from purchases where id = p_id for update) = 'cancelled' then
    raise exception 'Bu kirim allaqachon bekor qilingan';
  end if;
  for v_item in select * from purchase_items where purchase_id = p_id loop
    if v_item.product_id is not null then
      update products set stock = coalesce(stock, 0) - v_item.qty where id = v_item.product_id returning stock into v_after;
      insert into stock_movements (product_id, product_name, delta, stock_after, kind, doc_id, note, staff_name)
      values (v_item.product_id, v_item.product_name, -v_item.qty, v_after, 'purchase_cancel', p_id, 'Kirim #' || p_id || ' bekor qilindi', p_staff);
    end if;
  end loop;
  update purchases set status = 'cancelled', cancelled_at = now() where id = p_id;
end;
$$;

-- 5) Inventarizatsiya / hisobdan chiqarish
-- p_kind = 'count'   : item.qty — sanalgan haqiqiy son (qoldiq shunga tenglashadi)
-- p_kind = 'writeoff': item.qty — chiqariladigan son (qoldiqdan ayiriladi)
create or replace function stock_adjust(p_kind text, p_items jsonb, p_note text default null, p_staff text default null)
returns int
language plpgsql
as $$
declare
  v_item jsonb;
  v_pid bigint;
  v_qty numeric;
  v_cur numeric;
  v_delta numeric;
  v_n int := 0;
begin
  if p_kind not in ('count', 'writeoff') then
    raise exception 'Noto''g''ri tur';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_pid := (v_item->>'product_id')::bigint;
    v_qty := (v_item->>'qty')::numeric;
    select coalesce(stock, 0) into v_cur from products where id = v_pid for update;
    if not found then continue; end if;
    v_delta := case when p_kind = 'count' then v_qty - v_cur else -abs(v_qty) end;
    if v_delta = 0 then continue; end if;
    update products set stock = v_cur + v_delta where id = v_pid;
    insert into stock_movements (product_id, product_name, delta, stock_after, kind, note, staff_name)
    values (v_pid, v_item->>'product_name', v_delta, v_cur + v_delta, p_kind, coalesce(v_item->>'note', p_note), p_staff);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- 6) Kassa funksiyalari: endi har bir sotuv va bekor qilish qoldiq tarixiga yoziladi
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
begin
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'Chekda mahsulot yo''q';
  end if;
  if v_method = 'debt' and v_customer is null then
    raise exception 'Qarzga berish uchun mijoz tanlanishi kerak';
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
    change_amount, bonus_earned, cashier
  ) values (
    v_customer, p_sale->>'customer_name', p_sale->>'customer_phone',
    (p_sale->>'subtotal')::numeric, coalesce((p_sale->>'item_discount')::numeric, 0),
    coalesce((p_sale->>'customer_discount')::numeric, 0), v_bonus_used, v_total,
    v_method, (p_sale->>'cash_received')::numeric, (p_sale->>'change_amount')::numeric,
    v_bonus_earned, p_sale->>'cashier'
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

create or replace function pos_cancel_sale(p_sale_id bigint, p_reason text default null, p_cancelled_by text default null)
returns jsonb
language plpgsql
as $$
declare
  v_sale pos_sales%rowtype;
  v_item record;
  v_after numeric;
begin
  select * into v_sale from pos_sales where id = p_sale_id for update;
  if not found then
    raise exception 'Chek topilmadi';
  end if;
  if v_sale.status = 'cancelled' then
    raise exception 'Bu chek allaqachon bekor qilingan';
  end if;

  for v_item in select product_id, product_name, quantity from pos_sale_items where sale_id = p_sale_id loop
    if v_item.product_id is not null then
      update products set stock = coalesce(stock, 0) + v_item.quantity where id = v_item.product_id returning stock into v_after;
      insert into stock_movements (product_id, product_name, delta, stock_after, kind, doc_id, note, staff_name)
      values (v_item.product_id, v_item.product_name, v_item.quantity, v_after, 'sale_cancel', p_sale_id, p_reason, p_cancelled_by);
    end if;
  end loop;

  if v_sale.customer_id is not null then
    update profiles
      set bonus_balance = greatest(coalesce(bonus_balance, 0) - v_sale.bonus_earned + v_sale.bonus_used, 0)
      where id = v_sale.customer_id;
    if v_sale.payment_method = 'debt' then
      insert into customer_debts (customer_id, sale_id, amount, comment)
        values (v_sale.customer_id, p_sale_id, -v_sale.total, 'Chek #' || p_sale_id || ' bekor qilindi');
      update profiles set debt_balance = coalesce(debt_balance, 0) - v_sale.total where id = v_sale.customer_id;
    end if;
  end if;

  update pos_sales
    set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason, cancelled_by = p_cancelled_by
    where id = p_sale_id;

  return jsonb_build_object('sale_id', p_sale_id, 'refund', v_sale.total, 'payment_method', v_sale.payment_method);
end;
$$;
