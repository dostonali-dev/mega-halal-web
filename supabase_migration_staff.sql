-- Mega Halal: xodimlar (admin ilova) uchun haqiqiy login tizimi.
-- Supabase Dashboard > SQL Editor > New query bo'limiga joylashtirib,
-- "Run" tugmasini bosing (bir marta yetarli).
--
-- Har bir xodimning Supabase Auth'da o'z hisobi bo'ladi (parol shifrlangan
-- holda Supabase'da saqlanadi). Bu jadvalda faqat xodimning ismi, login
-- nomi va huquqlari turadi.

create table if not exists staff (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  name text not null,
  is_owner boolean not null default false,
  permissions text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz default now()
);

-- Xodim faqat o'zining qatorini o'qiy oladi. Ro'yxatni ko'rish va
-- o'zgartirish faqat server orqali (egasi tekshirilgandan keyin) bo'ladi.
alter table staff enable row level security;
drop policy if exists "staff_read_self" on staff;
create policy "staff_read_self" on staff for select using (auth.uid() = id);

-- Chekni kim bekor qilgani (cancelled_at/cancel_reason oldingi faylda ham
-- qo'shilgan — bu yerda qayta yozilgani zarar qilmaydi)
alter table pos_sales add column if not exists cancelled_at timestamptz;
alter table pos_sales add column if not exists cancel_reason text;
alter table pos_sales add column if not exists cancelled_by text;

drop function if exists pos_cancel_sale(bigint, text);
create or replace function pos_cancel_sale(p_sale_id bigint, p_reason text default null, p_cancelled_by text default null)
returns jsonb
language plpgsql
as $$
declare
  v_sale pos_sales%rowtype;
  v_item record;
begin
  select * into v_sale from pos_sales where id = p_sale_id for update;
  if not found then
    raise exception 'Chek topilmadi';
  end if;
  if v_sale.status = 'cancelled' then
    raise exception 'Bu chek allaqachon bekor qilingan';
  end if;

  for v_item in select product_id, quantity from pos_sale_items where sale_id = p_sale_id loop
    if v_item.product_id is not null then
      update products set stock = coalesce(stock, 0) + v_item.quantity where id = v_item.product_id;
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
