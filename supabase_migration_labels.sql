-- Mega Halal: narx yorlig'i dizaynlari (muharrirda yaratiladi va o'zgartiriladi).
-- Supabase SQL Editor'da "Run" qiling. Hech narsa o'chirilmaydi.
create table if not exists label_designs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  width_mm numeric not null default 75,
  height_mm numeric not null default 37,
  elements jsonb not null default '[]'::jsonb,
  sort_order int not null default 0,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Boshlang'ich dizaynlar (jadval bo'sh bo'lsa)
insert into label_designs (name, width_mm, height_mm, sort_order, elements)
select * from (values
  ('75×37 — Asosiy', 75, 37, 1, '[
    {"id":"a1","field":"name","x":3,"y":2,"w":69,"h":8.5,"size":6,"bold":true,"align":"center"},
    {"id":"a2","field":"brand","x":3,"y":11,"w":69,"h":5.5,"size":4.4,"bold":true,"align":"center"},
    {"id":"a3","field":"oldPrice","x":3,"y":20,"w":26,"h":6.5,"size":5.2,"strike":true,"won":true},
    {"id":"a4","field":"supplierCode","x":3,"y":28,"w":20,"h":5,"size":3.6},
    {"id":"a5","field":"price","x":25,"y":21.5,"w":47,"h":13,"size":12,"bold":true,"align":"right","won":true}]'::jsonb),
  ('40×23 — Kichik', 40, 23, 2, '[
    {"id":"b1","field":"name","x":2,"y":1.5,"w":36,"h":9,"size":3.4,"bold":true,"wrap":true},
    {"id":"b2","field":"oldPrice","x":2,"y":16,"w":14,"h":4.5,"size":3,"strike":true},
    {"id":"b3","field":"price","x":14,"y":13,"w":24,"h":8.5,"size":7,"bold":true,"align":"right","won":true}]'::jsonb),
  ('40×23 — Shtrix-kodli', 40, 23, 3, '[
    {"id":"c1","field":"name","x":2,"y":1.5,"w":36,"h":7,"size":3.2,"bold":true,"wrap":true},
    {"id":"c2","field":"barcodeImg","x":2,"y":9,"w":36,"h":8,"size":3},
    {"id":"c3","field":"barcode","x":2,"y":17.5,"w":36,"h":4,"size":2.8,"align":"center"}]'::jsonb)
) as v(name, width_mm, height_mm, sort_order, elements)
where not exists (select 1 from label_designs);
