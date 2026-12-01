-- Mega POS (kassa dasturi) uchun bazaga qo'shimchalar.
-- Supabase Dashboard > SQL Editor > New query bo'limiga butunligicha
-- joylashtirib, "Run" tugmasini bosing (bir marta ishga tushirilsa yetarli,
-- qayta ishga tushirilsa ham hech narsa buzilmaydi).
--
-- POS mahsulotlar (products), mijozlar (profiles) va bonus balansini
-- (profiles.bonus_balance) Mega ilova bilan BIRGA ishlatadi - alohida
-- nusxa yo'q. Kassada sotilgan tovar ilovadagi qoldiqdan ham kamayadi,
-- kassada yozilgan bonus mijozning ilovasida ham ko'rinadi.

-- 1) Mijozlar: shaxsiy chegirma foizi va qarz balansi
alter table profiles add column if not exists discount_percent numeric default 0;
alter table profiles add column if not exists debt_balance numeric default 0;

-- 2) Mahsulotlar: kassadagi "tez tugmalar" va shtrix-kod bo'yicha tez qidiruv
alter table products add column if not exists pos_quick boolean default false;
alter table products add column if not exists pos_quick_order int;
create index if not exists products_product_code_idx on products(product_code);

-- 3) Kassa sozlamalari (bitta qator)
create table if not exists pos_settings (
  id int primary key default 1 check (id = 1),
  bonus_percent numeric not null default 0.5,
  store_name text default 'Mega supermarket',
  updated_at timestamptz default now()
);
insert into pos_settings (id) values (1) on conflict (id) do nothing;

-- 4) Kassa savdolari (har bir chek)
create table if not exists pos_sales (
  id bigint generated always as identity primary key,
  customer_id uuid references profiles(id) on delete set null,
  customer_name text,
  customer_phone text,
  subtotal numeric not null,
  item_discount numeric not null default 0,
  customer_discount numeric not null default 0,
  bonus_used numeric not null default 0,
  total numeric not null,
  payment_method text not null check (payment_method in ('cash', 'transfer', 'card', 'debt')),
  cash_received numeric,
  change_amount numeric,
  bonus_earned numeric not null default 0,
  cashier text,
  status text not null default 'completed',
  created_at timestamptz default now()
);
create index if not exists pos_sales_created_at_idx on pos_sales(created_at desc);
create index if not exists pos_sales_customer_id_idx on pos_sales(customer_id);

-- 5) Chekdagi mahsulotlar
create table if not exists pos_sale_items (
  id bigint generated always as identity primary key,
  sale_id bigint not null references pos_sales(id) on delete cascade,
  product_id bigint references products(id) on delete set null,
  product_name text not null,
  barcode text,
  quantity numeric not null,
  unit_price numeric not null,
  discount numeric not null default 0,
  line_total numeric not null,
  created_at timestamptz default now()
);
create index if not exists pos_sale_items_sale_id_idx on pos_sale_items(sale_id);
create index if not exists pos_sale_items_product_id_idx on pos_sale_items(product_id);

-- 6) Qarz daftari: musbat summa = qarzga olindi, manfiy = qarz to'landi
create table if not exists customer_debts (
  id bigint generated always as identity primary key,
  customer_id uuid not null references profiles(id) on delete cascade,
  sale_id bigint references pos_sales(id) on delete set null,
  amount numeric not null,
  payment_method text,
  comment text,
  created_at timestamptz default now()
);
create index if not exists customer_debts_customer_id_idx on customer_debts(customer_id, created_at desc);

-- 7) Savdoni bitta atomik amalda saqlash: chek + mahsulotlar + qoldiqni
-- kamaytirish + bonus + qarz. Biror qadam xato bersa, HAMMASI bekor
-- bo'ladi (yarim saqlangan chek qolmaydi).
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

  -- Bonus faqat to'langan savdodan yoziladi (qarzga olinganidan emas)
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
        where id = (v_item->>'product_id')::bigint;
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

  return jsonb_build_object(
    'sale_id', v_sale_id,
    'bonus_earned', v_bonus_earned,
    'created_at', now()
  );
end;
$$;

-- 8) Qarzni to'lash (to'liq yoki qisman)
create or replace function pos_pay_debt(p_customer uuid, p_amount numeric, p_method text, p_comment text default null)
returns numeric
language plpgsql
as $$
declare
  v_new numeric;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Summa noto''g''ri';
  end if;
  insert into customer_debts (customer_id, amount, payment_method, comment)
    values (p_customer, -p_amount, p_method, coalesce(p_comment, 'Qarz to''landi'));
  update profiles set debt_balance = coalesce(debt_balance, 0) - p_amount
    where id = p_customer
    returning debt_balance into v_new;
  return v_new;
end;
$$;
