// Menejer bo'limi uchun umumiy turlar va yordamchilar
import { supabase } from "@/lib/supabase";

export type MProduct = {
  id: number;
  name: string;
  price: number; // onlayn (sayt) narxi
  store_price: number | null; // do'kon narxi (kassa, yorliq)
  online_price_custom: boolean | null;
  cost_price: number | null;
  discount_price: number | null;
  product_code: string | null;
  stock: number | null;
  in_stock: boolean | null;
  category: string | null;
  supplier: string | null;
  manufacturer: string | null;
  image: string | null;
  price_changed_at: string | null;
  label_printed_at: string | null;
  created_at?: string | null;
};

export type Supplier = { id: number; name: string; code: string | null; phone: string | null; note: string | null };

export function storePrice(p: Pick<MProduct, "price" | "store_price">) {
  return p.store_price != null ? Number(p.store_price) : Number(p.price) || 0;
}

// Do'kondagi sotuv narxi: chegirma narxi bo'lsa — o'sha
export function sellPrice(p: Pick<MProduct, "price" | "store_price" | "discount_price">) {
  const base = storePrice(p);
  const d = Number(p.discount_price);
  return d > 0 && d < base ? d : base;
}

// Foyda foizi (이익율): (sotuv − kelgan) / sotuv × 100
export function marginPct(p: Pick<MProduct, "price" | "store_price" | "discount_price" | "cost_price">) {
  const s = sellPrice(p);
  const c = Number(p.cost_price);
  if (!s || !c) return null;
  return ((s - c) / s) * 100;
}

export function priceChangedSinceLabel(p: Pick<MProduct, "price_changed_at" | "label_printed_at">) {
  if (!p.price_changed_at) return false;
  return !p.label_printed_at || new Date(p.price_changed_at) > new Date(p.label_printed_at);
}

export const PRODUCT_FIELDS =
  "id,name,price,store_price,online_price_custom,cost_price,discount_price,product_code,stock,in_stock,category,supplier,manufacturer,image,price_changed_at,label_printed_at,created_at";

export async function fetchAllProducts(): Promise<MProduct[]> {
  const all: MProduct[] = [];
  for (let from = 0; from < 100000; from += 1000) {
    const { data, error } = await supabase.from("products").select(PRODUCT_FIELDS).order("id").range(from, from + 999);
    if (error) throw error;
    all.push(...((data as MProduct[]) || []));
    if (!data || data.length < 1000) break;
  }
  return all;
}

export async function fetchSuppliers(): Promise<Supplier[]> {
  const { data } = await supabase.from("suppliers").select("*").order("name");
  return (data as Supplier[]) || [];
}

export const fmt = (v: number | null | undefined) => (v == null || isNaN(Number(v)) ? "" : Math.round(Number(v)).toLocaleString("en-US"));
