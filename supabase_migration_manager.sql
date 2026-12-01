-- Mega Halal: Menejer bo'limi (mahsulotlar jadvali, firmalar, narx yorlig'i).
-- Supabase Dashboard > SQL Editor > New query bo'limiga joylashtirib,
-- "Run" tugmasini bosing (bir marta yetarli). Hech narsa o'chirilmaydi.

-- 1) Firmalar (yetkazib beruvchilar). Mahsulotdagi "supplier" maydoni firma
-- nomini saqlaydi — mavjud mahsulotlar o'zgarmaydi.
create table if not exists suppliers (
  id bigint generated always as identity primary key,
  name text not null unique,
  code text,
  phone text,
  note text,
  created_at timestamptz default now()
);

-- Hozir mahsulotlarda yozilgan firma nomlarini ro'yxatga olib qo'yamiz
insert into suppliers (name)
  select distinct trim(supplier) from products
  where supplier is not null and trim(supplier) <> ''
on conflict (name) do nothing;

-- 2) Magazin narxi va onlayn narx.
-- "price" — saytdagi (onlayn) narx, sayt va ilova o'zgarmasdan shuni ishlatadi.
-- "store_price" — do'kondagi (kassa va narx yorlig'idagi) narx.
-- Odatda ikkalasi bir xil: magazin narxi kiritilsa, onlayn narx ham shunga
-- o'zgaradi. Onlayn narx alohida o'zgartirilsa (online_price_custom = true),
-- u o'z holicha qoladi.
alter table products add column if not exists store_price numeric;
alter table products add column if not exists online_price_custom boolean not null default false;
update products set store_price = price where store_price is null;

-- 3) Narx yorlig'i: do'kon narxi qachon o'zgargani va yorliq qachon
-- chiqarilgani ("Narxi o'zgarganlar" ro'yxati uchun).
alter table products add column if not exists price_changed_at timestamptz;
alter table products add column if not exists label_printed_at timestamptz;

create or replace function products_price_sync()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'INSERT' then
    if new.store_price is null then
      new.store_price := new.price;
    end if;
    return new;
  end if;

  -- Eski sahifalardan faqat "price" o'zgartirilsa (va onlayn narx alohida
  -- qilinmagan bo'lsa) — do'kon narxi ham shunga ergashadi
  if new.price is distinct from old.price
     and new.store_price is not distinct from old.store_price
     and not coalesce(new.online_price_custom, false) then
    new.store_price := new.price;
  end if;

  if new.store_price is distinct from old.store_price or new.discount_price is distinct from old.discount_price then
    new.price_changed_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_products_price_change on products;
drop trigger if exists trg_products_price_sync on products;
create trigger trg_products_price_sync
  before insert or update on products
  for each row execute function products_price_sync();
