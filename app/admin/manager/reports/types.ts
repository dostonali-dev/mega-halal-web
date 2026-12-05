export type GroupRow = { name: string; qty: number; revenue: number; cost: number | null; checks: number };

export type Report = {
  summary: { count: number; revenue: number; subtotal: number; discount: number; bonus_used: number; bonus_earned: number; customers: number; with_customer: number };
  by_method: Record<string, { count: number; sum: number }>;
  cancelled: { count: number; sum: number };
  items: { qty: number; revenue_with_cost: number; cost: number; revenue_no_cost: number };
  by_day: { d: string; count: number; sum: number }[];
  by_hour: { h: number; count: number; sum: number }[];
  by_weekday: { w: number; count: number; sum: number }[];
  by_cashier: { name: string; count: number; sum: number }[];
  products: { id: number | null; name: string; qty: number; revenue: number; cost: number | null; checks?: number }[];
  by_supplier?: GroupRow[];
  by_category?: GroupRow[];
  drawer: { sales: Record<string, number>; refunds: Record<string, number>; debt_paid: Record<string, number> };
};

export const METHOD_LABELS: Record<string, string> = { cash: "💵 Naqd", card: "💳 Karta", transfer: "🏦 O'tkazma", debt: "📒 Qarzga" };

export const seoulDate = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
export const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
export const won = (v: number) => "₩" + Math.round(Number(v) || 0).toLocaleString("en-US");
