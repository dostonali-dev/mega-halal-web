-- Mega POS: mijozga qaragan ikkinchi ekrandagi reklamalar.
-- Supabase Dashboard > SQL Editor > New query bo'limiga joylashtirib,
-- "Run" tugmasini bosing (bir marta yetarli).
--
-- Rasm/GIF/video fayllarning o'zi mavjud "banners" Storage bucket'ida,
-- "pos-ads/" papkasida saqlanadi (yangi bucket ochish shart emas).

create table if not exists pos_ads (
  id bigint generated always as identity primary key,
  media_url text not null,
  media_type text not null default 'image' check (media_type in ('image', 'video')),
  title text,
  duration_sec int not null default 5,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz default now()
);
create index if not exists pos_ads_sort_idx on pos_ads(is_active, sort_order);
