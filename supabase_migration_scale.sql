-- Mega Halal: tarozi (CAS CL5500) mahsulotlari va tarozi yorlig'idagi shtrix-kod formati.
-- Supabase SQL Editor'da "Run" qiling. Hech narsa o'chirilmaydi.

create table if not exists scale_items (
  id bigint generated always as identity primary key,
  scale text not null default 'kassa',      -- qaysi tarozi: kassa, sabzavot, gosht...
  plu int not null,                          -- tarozidagi raqam (품번)
  name text not null,
  origin text,                               -- 상품명2 (masalan "원산지:호주산")
  price numeric not null default 0,          -- tarozidagi narx (100g yoki 1kg uchun — tarozi sozlamasiga qarab)
  product_id bigint references products(id) on delete set null, -- ixtiyoriy: saytdagi mahsulot
  raw jsonb,                                 -- CL-Works faylidagi butun qator (qayta eksport uchun)
  is_active boolean not null default true,
  updated_at timestamptz default now(),
  unique (scale, plu)
);
create index if not exists scale_items_plu_idx on scale_items(plu);

-- Tarozi yorlig'idagi shtrix-kod formati (masalan: 21IIIIIPPPPPC). Bir nechtasi vergul bilan.
alter table pos_settings add column if not exists scale_formats text;
