// Narx yorliqlari (가격표) — BIXOLON SRP-770II label printer uchun.
// Yorliq qog'ozining rangli foni oldindan bosilgan — biz faqat qora matnni
// chiqaramiz. Dizaynlar (qaysi maydon qayerda, qanday o'lchamda) bazadagi
// label_designs jadvalida saqlanadi va muharrirda o'zgartiriladi.
import { supabase } from "@/lib/supabase";
import { code128Svg } from "@/lib/code128";

export type LabelProduct = {
  name: string;
  price: number;
  oldPrice?: number | null; // chegirmadan oldingi narx (bo'lsa — chegirma)
  brand?: string | null;
  supplierCode?: string | null;
  barcode?: string | null;
};

export type LabelField = "name" | "price" | "oldPrice" | "brand" | "supplierCode" | "barcode" | "barcodeImg" | "date" | "text" | "line";

export const FIELD_LABELS: Record<LabelField, string> = {
  name: "Mahsulot nomi",
  price: "Narx",
  oldPrice: "Eski narx (chegirmada)",
  brand: "Brend / ishlab chiqaruvchi",
  supplierCode: "Firma kodi",
  barcode: "Shtrix-kod (raqam)",
  barcodeImg: "Shtrix-kod (chiziqli)",
  date: "Sana",
  text: "O'zim yozgan matn",
  line: "Chiziq / to'rtburchak",
};

export type LabelEl = {
  id: string;
  field: LabelField;
  x: number; // mm
  y: number;
  w: number;
  h: number;
  size: number; // shrift, mm
  bold?: boolean;
  align?: "left" | "center" | "right";
  strike?: boolean;
  won?: boolean; // narx yonida kichik ₩
  wrap?: boolean; // bir necha qatorga tushsin
  text?: string;
};

export type LabelDesign = {
  id: string; // bazadagi uuid yoki "builtin-…"
  name: string;
  width_mm: number;
  height_mm: number;
  elements: LabelEl[];
  sort_order?: number;
};

export type LabelOffset = { dx: number; dy: number };

const uid = () => Math.random().toString(36).slice(2, 9);
export const newElId = uid;

// Boshlang'ich (o'rnatilgan) dizaynlar — baza bo'sh bo'lsa ham ishlaydi
export const BUILTIN_DESIGNS: LabelDesign[] = [
  {
    id: "builtin-75",
    name: "75×37 — Asosiy",
    width_mm: 75,
    height_mm: 37,
    elements: [
      { id: "a1", field: "name", x: 3, y: 2, w: 69, h: 8.5, size: 6, bold: true, align: "center" },
      { id: "a2", field: "brand", x: 3, y: 11, w: 69, h: 5.5, size: 4.4, bold: true, align: "center" },
      { id: "a3", field: "oldPrice", x: 3, y: 20, w: 26, h: 6.5, size: 5.2, strike: true, won: true },
      { id: "a4", field: "supplierCode", x: 3, y: 28, w: 20, h: 5, size: 3.6 },
      { id: "a5", field: "price", x: 25, y: 21.5, w: 47, h: 13, size: 12, bold: true, align: "right", won: true },
    ],
  },
  {
    id: "builtin-40",
    name: "40×23 — Kichik",
    width_mm: 40,
    height_mm: 23,
    elements: [
      { id: "b1", field: "name", x: 2, y: 1.5, w: 36, h: 9, size: 3.4, bold: true, wrap: true },
      { id: "b2", field: "oldPrice", x: 2, y: 16, w: 14, h: 4.5, size: 3, strike: true },
      { id: "b3", field: "price", x: 14, y: 13, w: 24, h: 8.5, size: 7, bold: true, align: "right", won: true },
    ],
  },
  {
    id: "builtin-40b",
    name: "40×23 — Shtrix-kodli",
    width_mm: 40,
    height_mm: 23,
    elements: [
      { id: "c1", field: "name", x: 2, y: 1.5, w: 36, h: 7, size: 3.2, bold: true, wrap: true },
      { id: "c2", field: "barcodeImg", x: 2, y: 9, w: 36, h: 8, size: 3 },
      { id: "c3", field: "barcode", x: 2, y: 17.5, w: 36, h: 4, size: 2.8, align: "center" },
    ],
  },
];

const n = (v: number) => Math.round(Number(v) || 0).toLocaleString("en-US");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export const SAMPLE_PRODUCT: LabelProduct = {
  name: "HALAL YEGERSKAYA SAUSAGE",
  price: 7900,
  oldPrice: 8900,
  brand: "H Brothers",
  supplierCode: "AT",
  barcode: "8801234567893",
};

// Bitta element HTML'i. showAll — muharrirda eski narx kabi shartli maydonlar ham ko'rinsin
export function elementHtml(el: LabelEl, p: LabelProduct, showAll = false): string {
  const box = `position:absolute;left:${el.x}mm;top:${el.y}mm;width:${el.w}mm;height:${el.h}mm;`;
  if (el.field === "line") return `<div style="${box}border:${Math.max(0.2, el.size / 10)}mm solid #000;"></div>`;
  if (el.field === "barcodeImg") return p.barcode ? `<div style="${box}">${code128Svg(p.barcode, el.w, el.h)}</div>` : "";

  let text = "";
  let price = false;
  switch (el.field) {
    case "name":
      text = p.name;
      break;
    case "price":
      text = n(p.price);
      price = true;
      break;
    case "oldPrice":
      if (p.oldPrice && (p.oldPrice > p.price || showAll)) {
        text = n(p.oldPrice);
        price = true;
      }
      break;
    case "brand":
      text = p.brand || "";
      break;
    case "supplierCode":
      text = p.supplierCode || "";
      break;
    case "barcode":
      text = p.barcode || "";
      break;
    case "date":
      text = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
      break;
    case "text":
      text = el.text || "";
      break;
  }
  if (!text) return "";

  // Bitta qatorli matn sig'masa — shrift avtomatik kichrayadi
  let size = el.size;
  if (!el.wrap) {
    const chars = [...text].length + (price && el.won ? 0.6 : 0);
    const need = chars * size * (el.bold ? 0.6 : 0.55);
    if (need > el.w) size = Math.max(size * 0.45, el.w / (chars * (el.bold ? 0.6 : 0.55)));
  }
  const justify = el.align === "center" ? "center" : el.align === "right" ? "flex-end" : "flex-start";
  const style =
    `${box}display:flex;align-items:${el.wrap ? "flex-start" : "center"};justify-content:${justify};text-align:${el.align || "left"};` +
    `font-size:${size.toFixed(2)}mm;line-height:${el.wrap ? 1.15 : 1};font-weight:${el.bold ? 700 : 400};overflow:hidden;` +
    (el.wrap ? "white-space:normal;word-break:break-word;" : "white-space:nowrap;");
  const inner = `${el.strike ? `<s>${esc(text)}</s>` : esc(text)}${price && el.won ? `<span style="font-size:${(size * 0.38).toFixed(2)}mm;margin-left:0.3mm">₩</span>` : ""}`;
  return `<div style="${style}">${inner}</div>`;
}

export function labelInnerHtml(d: LabelDesign, p: LabelProduct, showAll = false) {
  return d.elements.map((el) => elementHtml(el, p, showAll)).join("");
}

export function labelsHtml(d: LabelDesign, items: { product: LabelProduct; qty: number }[], offset: LabelOffset = { dx: 0, dy: 0 }) {
  const pages: string[] = [];
  for (const { product, qty } of items) {
    for (let i = 0; i < qty; i++) {
      pages.push(`<div class="label"><div class="inner" style="transform:translate(${offset.dx}mm,${offset.dy}mm)">${labelInnerHtml(d, product)}</div></div>`);
    }
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Yorliqlar</title><style>
@page { size: ${d.width_mm}mm ${d.height_mm}mm; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${d.width_mm}mm; }
body { font-family: Arial, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; color: #000; }
.label { width: ${d.width_mm}mm; height: ${d.height_mm}mm; position: relative; overflow: hidden; page-break-after: always; break-after: page; }
.label:last-child { page-break-after: auto; break-after: auto; }
.inner { position: absolute; inset: 0; }
</style></head><body>${pages.join("")}</body></html>`;
}

export function printLabels(d: LabelDesign, items: { product: LabelProduct; qty: number }[], offset?: LabelOffset) {
  const html = labelsHtml(d, items, offset);
  const desk = (window as unknown as {
    megaDesktop?: { print: (job: { kind: "label"; html: string; widthMm: number; heightMm: number }) => Promise<{ ok: boolean; error?: string }> };
  }).megaDesktop;
  if (desk) {
    // Desktop dasturda — oynasiz, to'g'ridan-to'g'ri yorliq printeriga
    desk.print({ kind: "label", html, widthMm: d.width_mm, heightMm: d.height_mm }).then((r) => {
      if (!r.ok) alert("Yorliq chiqmadi: " + (r.error || "printer xatosi"));
    });
    return;
  }
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();
  const prev = document.activeElement as HTMLElement | null;
  setTimeout(() => {
    iframe.contentWindow?.print();
    prev?.focus();
    setTimeout(() => iframe.remove(), 3000);
  }, 300);
}

// ——— Dizaynlarni bazada saqlash ———
export async function fetchLabelDesigns(): Promise<{ designs: LabelDesign[]; dbReady: boolean }> {
  const { data, error } = await supabase.from("label_designs").select("*").order("sort_order").order("created_at");
  if (error) return { designs: BUILTIN_DESIGNS, dbReady: false };
  const rows = (data as LabelDesign[]) || [];
  return { designs: rows.length ? rows : BUILTIN_DESIGNS, dbReady: true };
}

export async function saveLabelDesign(d: LabelDesign): Promise<LabelDesign> {
  const row = { name: d.name, width_mm: d.width_mm, height_mm: d.height_mm, elements: d.elements, sort_order: d.sort_order ?? 0, updated_at: new Date().toISOString() };
  const isNew = d.id.startsWith("builtin-") || d.id.startsWith("new-");
  const q = isNew ? supabase.from("label_designs").insert(row) : supabase.from("label_designs").update(row).eq("id", d.id);
  const { data, error } = await q.select("*").single();
  if (error) throw error;
  return data as LabelDesign;
}

export async function deleteLabelDesign(id: string) {
  const { error } = await supabase.from("label_designs").delete().eq("id", id);
  if (error) throw error;
}

const OFFSET_KEY = "megaLabelOffset";
const LAST_KEY = "megaLabelDesign";
export function loadLabelOffset(): LabelOffset {
  try {
    const v = JSON.parse(localStorage.getItem(OFFSET_KEY) || "{}");
    return { dx: Number(v.dx) || 0, dy: Number(v.dy) || 0 };
  } catch {
    return { dx: 0, dy: 0 };
  }
}
export function saveLabelOffset(o: LabelOffset) {
  try {
    localStorage.setItem(OFFSET_KEY, JSON.stringify(o));
  } catch {
    /* shart emas */
  }
}
export function loadLastDesign(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}
export function saveLastDesign(id: string) {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    /* shart emas */
  }
}
