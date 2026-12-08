-- =====================================================================
-- 1) Xodim lavozimi (bosh sahifada ism yonida: Developer, Boshliq, Kassir…)
-- 2) Onlayn narx ustamasi: sayt/ilova narxi = magazin narxi + N%
--    (kategoriya bo'yicha alohida foiz va yaxlitlash bilan).
-- Supabase SQL Editor'da bir marta Run qiling. Hech narsa o'chirilmaydi.
-- =====================================================================

-- 1) Lavozim
alter table staff add column if not exists title text;
update staff set title = 'Developer' where is_owner and title is null;

-- 2) Onlayn ustama sozlamasi:
--   pct        — umumiy foiz (0 = sayt narxi magazin narxi bilan bir xil)
--   round      — yaxlitlash qadami (10 / 100 / 1000 ₩, yuqoriga)
--   categories — kategoriya bo'yicha alohida foiz, masalan {"Go'sht": 0, "Ichimliklar": 10}
alter table pos_settings add column if not exists online_markup jsonb not null default '{"pct": 0, "round": 10, "categories": {}}'::jsonb;

-- Magazin narxidan onlayn narxni hisoblash
create or replace function online_price_for(p_store numeric, p_category text)
returns numeric
language sql
stable
as $$
  select case
    when p_store is null then null
    else (
      with cfg as (
        select
          coalesce((s.online_markup -> 'categories' ->> p_category)::numeric, (s.online_markup ->> 'pct')::numeric, 0) as pct,
          greatest(coalesce((s.online_markup ->> 'round')::numeric, 10), 1) as step
        from pos_settings s where s.id = 1
      )
      select case
        when coalesce((select pct from cfg), 0) = 0 then p_store
        else ceil(p_store * (1 + (select pct from cfg) / 100) / (select step from cfg)) * (select step from cfg)
      end
    )
  end;
$$;

-- Narxlar sinxroni (eski funksiyaning yangi varianti):
--  * magazin narxi o'zgarsa — onlayn narx ustama bilan qayta hisoblanadi
--    (agar onlayn narx qo'lda alohida qo'yilmagan bo'lsa);
--  * eski sahifalardan faqat "price" o'zgartirilsa — bu magazin narxi deb olinadi.
create or replace function products_price_sync()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.store_price is null then
      new.store_price := new.price;
    end if;
    if not coalesce(new.online_price_custom, false) then
      new.price := coalesce(online_price_for(new.store_price, new.category), new.price);
    end if;
    return new;
  end if;

  if new.price is distinct from old.price
     and new.store_price is not distinct from old.store_price
     and not coalesce(new.online_price_custom, false)
     and new.price is distinct from online_price_for(new.store_price, new.category) then
    new.store_price := new.price;
  end if;

  if not coalesce(new.online_price_custom, false)
     and (new.store_price is distinct from old.store_price
          or new.category is distinct from old.category
          or coalesce(old.online_price_custom, false)) then
    new.price := coalesce(online_price_for(new.store_price, new.category), new.price);
  end if;

  if new.store_price is distinct from old.store_price or new.discount_price is distinct from old.discount_price then
    new.price_changed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_products_price_sync on products;
create trigger trg_products_price_sync
  before insert or update on products
  for each row execute function products_price_sync();

-- Sozlama o'zgargandan keyin barcha mahsulotlarga qo'llash.
-- Qo'lda alohida onlayn narx qo'yilganlar (online_price_custom) tegilmaydi.
create or replace function apply_online_markup()
returns int
language plpgsql
as $$
declare
  n int;
begin
  update products p
     set price = online_price_for(p.store_price, p.category)
   where not coalesce(p.online_price_custom, false)
     and p.store_price is not null
     and p.price is distinct from online_price_for(p.store_price, p.category);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Qo'lda qo'yilgan onlayn narxlarni umumiy qoidaga qaytarish
create or replace function reset_online_custom(p_ids bigint[] default null)
returns int
language plpgsql
as $$
declare
  n int;
begin
  update products
     set online_price_custom = false
   where coalesce(online_price_custom, false)
     and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end;
$$;
