// Mega POS (kassa) uchun umumiy turlar va hisob-kitob funksiyalari.

export type PosProduct = {
  id: number;
  name: string;
  price: number;
  store_price?: number | null;
  discount_price?: number | null;
  product_code?: string | null;
  stock?: number | null;
  in_stock?: boolean | null;
  pos_quick?: boolean | null;
  pos_quick_order?: number | null;
  gram?: number | null;
  weight_unit?: string | null;
};

export type PosCustomer = {
  id: string;
  name: string;
  phone: string;
  discount_percent?: number | null;
  bonus_balance?: number | null;
  debt_balance?: number | null;
};

export type CartLine = {
  key: string;
  productId: number | null;
  name: string;
  barcode: string | null;
  unitPrice: number;
  qty: number;
  discountWon: number;
  discountPct: number;
};

export type CartTab = {
  id: string;
  number: number;
  lines: CartLine[];
  customer: PosCustomer | null;
  createdAt: number;
};

export type PaymentMethod = "cash" | "transfer" | "card" | "debt";

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: "Naqd",
  transfer: "O'tkazma",
  card: "Karta",
  debt: "Qarz",
};

export function productPrice(p: PosProduct): number {
  // Kassada do'kon narxi ishlatiladi (bo'lmasa — oddiy narx)
  const base = p.store_price != null ? Number(p.store_price) : Number(p.price) || 0;
  const d = Number(p.discount_price);
  if (d > 0 && d < base) return d;
  return base;
}

export function lineGross(l: CartLine) {
  return Math.round(l.unitPrice * l.qty);
}

export function lineDiscount(l: CartLine) {
  const gross = lineGross(l);
  // Foizli chegirma 10 wonga yaxlitlanadi (Koreyada 1 wonlik tanga yo'q)
  const d = Math.round(l.discountWon + Math.round((gross * l.discountPct) / 1000) * 10);
  return Math.min(Math.max(d, 0), gross);
}

export function lineTotal(l: CartLine) {
  return lineGross(l) - lineDiscount(l);
}

export type CartTotals = {
  subtotal: number;
  itemDiscount: number;
  customerDiscount: number;
  total: number;
  count: number;
};

export function cartTotals(tab: CartTab): CartTotals {
  const subtotal = tab.lines.reduce((s, l) => s + lineGross(l), 0);
  const itemDiscount = tab.lines.reduce((s, l) => s + lineDiscount(l), 0);
  const afterItems = subtotal - itemDiscount;
  const pct = Number(tab.customer?.discount_percent) || 0;
  // Mijoz chegirmasidan keyingi summa 10 wonga (mijoz foydasiga) yaxlitlanadi
  let total = afterItems - Math.round((afterItems * pct) / 100);
  if (pct > 0) total = Math.floor(total / 10) * 10;
  const customerDiscount = afterItems - total;
  const count = tab.lines.reduce((s, l) => s + l.qty, 0);
  return { subtotal, itemDiscount, customerDiscount, total, count };
}

export function won(n: number | null | undefined) {
  return "₩" + Math.round(Number(n) || 0).toLocaleString("en-US");
}

export function num(n: number | null | undefined) {
  return Math.round(Number(n) || 0).toLocaleString("en-US");
}

// 01055835583 -> 010****5583
export function maskPhone(phone: string | null | undefined) {
  const d = (phone || "").replace(/\D/g, "");
  if (d.length < 8) return d;
  return d.slice(0, 3) + "****" + d.slice(-4);
}

export function formatQty(q: number) {
  return Number.isInteger(q) ? String(q) : q.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
}

export function newTab(number: number): CartTab {
  return { id: Math.random().toString(36).slice(2), number, lines: [], customer: null, createdAt: Date.now() };
}

// CAS CL5500 tarozisi chiqaradigan narxli shtrix-kod. Formati tarozidagi
// sozlamaga bog'liq - yorliq namunasini ko'rgach shu yerda aniq sozlanadi.
// Hozircha null qaytaradi (oddiy shtrix-kod sifatida qidiriladi).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function parseScaleBarcode(_code: string): { plu: string; price: number } | null {
  return null;
}
