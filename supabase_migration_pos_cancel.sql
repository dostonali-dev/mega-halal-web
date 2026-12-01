-- Mega POS: chekni bekor qilish (mijoz mahsulotni qaytarib bersa).
-- Supabase Dashboard > SQL Editor > New query bo'limiga joylashtirib,
-- "Run" tugmasini bosing (bir marta yetarli).

alter table pos_sales add column if not exists cancelled_at timestamptz;
alter table pos_sales add column if not exists cancel_reason text;

-- Chekni to'liq bekor qilish: qoldiq omborga qaytadi, shu chekdan yozilgan
-- bonus olib tashlanadi, ishlatilgan bonus mijozga qaytariladi, qarzga
-- olingan bo'lsa qarz ham o'chiriladi. Hammasi bitta atomik amalda.
create or replace function pos_cancel_sale(p_sale_id bigint, p_reason text default null)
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
    set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason
    where id = p_sale_id;

  return jsonb_build_object('sale_id', p_sale_id, 'refund', v_sale.total, 'payment_method', v_sale.payment_method);
end;
$$;
