// Kassa smenalari (교대): ochish, hisob-kitob, yopish, smena cheki
import { supabase } from "@/lib/supabase";
import { desktopBridge } from "@/lib/posReceipt";

export type ShiftTotals = {
  count: number;
  revenue: number;
  discount: number;
  bonus_used: number;
  by_method: Record<string, { count: number; sum: number }>;
  refunds: Record<string, { count: number; sum: number }>;
  debt_paid: Record<string, number>;
  cash_sales: number;
  cash_refunds: number;
  cash_debt_paid: number;
  cash_expected: number;
};

export type PosShift = {
  id: number;
  staff_id: string | null;
  staff_name: string | null;
  opened_at: string;
  closed_at: string | null;
  closed_by: string | null;
  opening_cash: number;
  opening_expected: number | null;
  cash_expected: number | null;
  cash_counted: number | null;
  diff: number | null;
  cash_left: number | null;
  bills: Record<string, number> | null;
  totals: ShiftTotals | null;
  note: string | null;
  status: "open" | "closed";
};

export const BILLS = [50000, 10000, 5000, 1000, 500, 100];
export const METHOD_NAMES: Record<string, string> = { cash: "Naqd", card: "Karta", transfer: "O'tkazma", debt: "Qarzga" };
const w = (v: number) => "₩" + Math.round(Number(v) || 0).toLocaleString("en-US");
export const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 5) : "");
export const dateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16) : "";

// ready=false — smena jadvali hali yaratilmagan (SQL ishga tushirilmagan)
export async function fetchOpenShift(): Promise<{ shift: PosShift | null; ready: boolean }> {
  const { data, error } = await supabase.from("pos_shifts").select("*").eq("status", "open").limit(1);
  if (error) return { shift: null, ready: false };
  return { shift: ((data as PosShift[]) || [])[0] || null, ready: true };
}

export async function fetchLastLeft(): Promise<number | null> {
  const { data } = await supabase.from("pos_shifts").select("cash_left").eq("status", "closed").order("closed_at", { ascending: false }).limit(1);
  const v = (data as { cash_left: number | null }[] | null)?.[0]?.cash_left;
  return v == null ? null : Number(v);
}

export async function openShift(staffId: string | null, staffName: string | null, opening: number): Promise<PosShift> {
  const { data, error } = await supabase.rpc("pos_open_shift", { p_staff_id: staffId, p_staff_name: staffName, p_opening: opening });
  if (error) throw error;
  return data as PosShift;
}

export async function closeShift(id: number, counted: number, left: number, bills: Record<string, number>, note: string, closedBy: string | null): Promise<PosShift> {
  const { data, error } = await supabase.rpc("pos_close_shift", { p_id: id, p_counted: counted, p_left: left, p_bills: bills, p_note: note, p_closed_by: closedBy });
  if (error) throw error;
  return data as PosShift;
}

// Smena cheki (80mm). Kassir nusxasida kutilgan summa va farq chiqmaydi
export function shiftReceiptHtml(s: PosShift, storeName: string, showDiff: boolean) {
  const t = s.totals;
  const row = (l: string, v: string, b = false) => `<tr><td>${l}</td><td style="text-align:right;${b ? "font-weight:700" : ""}">${v}</td></tr>`;
  const methods = ["cash", "card", "transfer", "debt"].map((m) => row(`${METHOD_NAMES[m]} (${t?.by_method[m]?.count || 0})`, w(t?.by_method[m]?.sum || 0))).join("");
  const refunds = Object.entries(t?.refunds || {})
    .map(([m, v]) => row(`Qaytarildi: ${METHOD_NAMES[m] || m}`, "-" + w(v.sum)))
    .join("");
  const debtPaid = Object.entries(t?.debt_paid || {})
    .map(([m, v]) => row(`Qarz to'landi: ${METHOD_NAMES[m] || m}`, w(v)))
    .join("");
  const counted = Number(s.cash_counted || 0);
  const left = Number(s.cash_left || 0);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: 80mm auto; margin: 0; } body { width: 62mm; margin: 0; padding-left: 4mm; font-family: Arial, sans-serif; font-size: 12px; color:#000 }
h2 { text-align:center; margin: 6px 0 2px; font-size: 16px } table { width: 100%; border-collapse: collapse } td { padding: 2px 0 }
.hr { border-top: 1px dashed #000; margin: 6px 0 } .c { text-align:center }
</style></head><body>
<h2>SMENA YOPILDI</h2><div class="c">${storeName}</div>
<div class="c">Smena #${s.id} · ${s.staff_name || ""}</div>
<div class="c">${dateTime(s.opened_at)} — ${hhmm(s.closed_at)}</div>
<div class="hr"></div><table>
${row("Cheklar", String(t?.count || 0))}${row("Jami savdo", w(t?.revenue || 0), true)}${methods}
${row("Chegirma", w(t?.discount || 0))}${row("Bonus ishlatildi", w(t?.bonus_used || 0))}${refunds}${debtPaid}
</table><div class="hr"></div><table>
${row("Boshlang'ich naqd", w(s.opening_cash))}
${row("Sanaldi", w(counted), true)}
${row("Kassada qoldi", w(left))}
${row("Olib ketildi", w(counted - left), true)}
${showDiff ? row("Kerak edi", w(Number(s.cash_expected || 0))) + row("Farq", (Number(s.diff) > 0 ? "+" : "") + w(Number(s.diff || 0)).replace("₩-", "-₩"), true) : ""}
</table>${s.note ? `<div class="hr"></div><div>${s.note.replace(/</g, "&lt;")}</div>` : ""}
<div class="hr"></div><div>Topshirdi: ______________</div><br/><div>Qabul qildi: ______________</div><br/><br/></body></html>`;
}

// Kunlik (yoki davr) hisobot cheki — "Savdolar tarixi" oynasidan chop etiladi.
// pos_report() natijasidan: cheklar, to'lov turlari, qaytarishlar, kassadagi naqd, kassirlar, top mahsulotlar.
type DayRep = {
  summary: { count: number; revenue: number; discount: number; bonus_used: number };
  by_method: Record<string, { count: number; sum: number }>;
  cancelled: { count: number; sum: number };
  items: { qty: number };
  by_cashier: { name: string; count: number; sum: number }[];
  products: { name: string; qty: number; revenue: number }[];
  drawer?: { sales: Record<string, number>; refunds: Record<string, number>; debt_paid: Record<string, number> };
};

export function dayReportHtml(r: DayRep, from: string, to: string, storeName: string, printedBy: string | null) {
  const row = (l: string, v: string, b = false) => `<tr><td>${l}</td><td style="text-align:right;white-space:nowrap;${b ? "font-weight:700" : ""}">${v}</td></tr>`;
  const esc = (x: string) => String(x || "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const sm = r.summary || { count: 0, revenue: 0, discount: 0, bonus_used: 0 };
  const methods = ["cash", "card", "transfer", "debt"].map((m) => row(`${METHOD_NAMES[m]} (${r.by_method?.[m]?.count || 0})`, w(r.by_method?.[m]?.sum || 0))).join("");
  const d = r.drawer;
  const cashIn = Number(d?.sales?.cash || 0);
  const cashOut = Number(d?.refunds?.cash || 0);
  const cashDebt = Number(d?.debt_paid?.cash || 0);
  const debtPaid = Object.entries(d?.debt_paid || {})
    .filter(([, v]) => Number(v) > 0)
    .map(([m, v]) => row(`Qarz to'landi: ${METHOD_NAMES[m] || m}`, w(Number(v))))
    .join("");
  const cashiers = (r.by_cashier || []).map((c) => row(`${esc(c.name)} (${c.count})`, w(c.sum))).join("");
  const top = [...(r.products || [])]
    .sort((a, b) => Number(b.revenue) - Number(a.revenue))
    .slice(0, 10)
    .map((p, i) => `<tr><td>${i + 1}. ${esc(p.name)}</td><td style="text-align:right;white-space:nowrap">${Number(p.qty).toLocaleString("en-US", { maximumFractionDigits: 2 })} · ${w(p.revenue)}</td></tr>`)
    .join("");
  const now = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16);
  const period = from === to ? from : `${from} — ${to}`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { size: 80mm auto; margin: 0; } body { width: 62mm; margin: 0; padding: 2mm 0 6mm 4mm; font-family: "Malgun Gothic", Arial, sans-serif; font-size: 12px; color:#000 }
h2 { text-align:center; margin: 6px 0 2px; font-size: 16px } h3 { margin: 4px 0 2px; font-size: 12px } table { width: 100%; border-collapse: collapse } td { padding: 2px 0; vertical-align: top }
.hr { border-top: 1px dashed #000; margin: 6px 0 } .c { text-align:center } .small { font-size: 11px }
</style></head><body>
<h2>${from === to ? "KUNLIK HISOBOT" : "DAVR HISOBOTI"}</h2><div class="c">${esc(storeName)}</div>
<div class="c">${period}</div>
<div class="c small">Chop etildi: ${now}${printedBy ? " · " + esc(printedBy) : ""}</div>
<div class="hr"></div><table>
${row("Cheklar", String(sm.count || 0))}
${row("JAMI SAVDO", w(sm.revenue), true)}
${row("O'rtacha chek", w(sm.count ? sm.revenue / sm.count : 0))}
${row("Sotilgan dona", Number(r.items?.qty || 0).toLocaleString("en-US", { maximumFractionDigits: 2 }))}
</table><div class="hr"></div><h3>To'lov turlari</h3><table>${methods}</table>
<div class="hr"></div><table>
${row("Chegirma", w(sm.discount || 0))}
${row("Bonus ishlatildi", w(sm.bonus_used || 0))}
${row(`Bekor qilindi (${r.cancelled?.count || 0})`, "-" + w(r.cancelled?.sum || 0))}
${debtPaid}
</table>${
    d
      ? `<div class="hr"></div><h3>Naqd pul</h3><table>
${row("Naqd savdo", w(cashIn))}${row("Naqd qaytarildi", "-" + w(cashOut))}${cashDebt ? row("Qarzdan naqd", w(cashDebt)) : ""}
${row("Naqd jami", w(cashIn - cashOut + cashDebt), true)}
</table>`
      : ""
  }${cashiers ? `<div class="hr"></div><h3>Kassirlar</h3><table>${cashiers}</table>` : ""}${
    top ? `<div class="hr"></div><h3>Eng ko'p sotilgan (summa)</h3><table class="small">${top}</table>` : ""
  }
<div class="hr"></div><br/><br/></body></html>`;
}

export function printHtml80(html: string) {
  const desk = desktopBridge();
  if (desk) {
    desk.print({ kind: "receipt", html, widthMm: 80 }).then((r) => {
      if (!r.ok) alert("Chiqmadi: " + (r.error || "printer xatosi"));
    });
    return;
  }
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);
  const d = iframe.contentWindow!.document;
  d.open();
  d.write(html);
  d.close();
  const prev = document.activeElement as HTMLElement | null;
  setTimeout(() => {
    iframe.contentWindow?.print();
    prev?.focus();
    setTimeout(() => iframe.remove(), 3000);
  }, 300);
}
