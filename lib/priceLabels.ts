// Narx yorliqlari (가격표) — BIXOLON SRP-770II label printer uchun.
// Yorliq qog'ozining rangli foni (yashil/sariq, qizil strelka) oldindan
// bosilgan — biz faqat qora matnni chiqaramiz. Har bir yorliq — alohida
// "sahifa" (@page o'lchami yorliq o'lchamiga teng), printer drayverida ham
// qog'oz o'lchami shunday tanlangan bo'lishi kerak.

export type LabelProduct = {
  name: string;
  price: number;
  oldPrice?: number | null; // chegirmadan oldingi narx (bo'lsa — chegirma yorlig'i)
  brand?: string | null; // 원산지 / brend (masalan "H Brothers")
  supplierCode?: string | null; // firma kodi (masalan "AT")
  barcode?: string | null;
};

export type LabelTemplate = "sale75" | "normal75" | "small40" | "small40np";

export const LABEL_TEMPLATES: { key: LabelTemplate; label: string; w: number; h: number }[] = [
  { key: "sale75", label: "75×37 — Chegirma (eski narx chizilgan)", w: 75, h: 37 },
  { key: "normal75", label: "75×37 — Oddiy narx", w: 75, h: 37 },
  { key: "small40", label: "40×23 — Kichik, narxli", w: 40, h: 23 },
  { key: "small40np", label: "40×23 — Kichik, narxsiz", w: 40, h: 23 },
];

export type LabelOffset = { dx: number; dy: number };

const n = (v: number) => Math.round(Number(v) || 0).toLocaleString("en-US");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

// Uzun nomlar bitta qatorga sig'ishi uchun shrift kichrayadi
function fit(text: string, base: number, maxChars: number, min: number) {
  const len = [...text].length;
  return len <= maxChars ? base : Math.max(min, (base * maxChars) / len);
}

function labelBody(t: LabelTemplate, p: LabelProduct) {
  const name = esc(p.name);
  if (t === "sale75" || t === "normal75") {
    const nameSize = fit(p.name, 6, 17, 3.4);
    const sale = t === "sale75" && p.oldPrice && p.oldPrice > p.price;
    return `
      <div class="abs center bold nowrap" style="top:2.5mm;left:3mm;right:3mm;font-size:${nameSize}mm">${name}</div>
      ${p.brand ? `<div class="abs center bold nowrap" style="top:11.5mm;left:3mm;right:3mm;font-size:4.4mm">${esc(p.brand)}</div>` : ""}
      ${
        sale
          ? `<div class="abs nowrap" style="top:21mm;left:3mm;font-size:5.2mm"><s>${n(p.oldPrice!)}</s><span style="font-size:3.4mm">₩</span></div>`
          : ""
      }
      ${p.supplierCode ? `<div class="abs nowrap" style="top:28.5mm;left:${sale ? 8 : 3}mm;font-size:3.6mm">${esc(p.supplierCode)}</div>` : ""}
      <div class="abs nowrap bold" style="bottom:2.5mm;right:3mm;font-size:${p.price >= 100000 ? 10 : 12}mm;line-height:1">${n(p.price)}<span style="font-size:4mm">₩</span></div>`;
  }
  // 40×23
  const nameSize = fit(p.name, 3.4, 22, 2.2);
  return `
    <div class="abs bold" style="top:1.5mm;left:2mm;right:2mm;font-size:${nameSize}mm;line-height:1.15;max-height:9mm;overflow:hidden">${name}</div>
    ${
      t === "small40"
        ? `<div class="abs bold nowrap" style="bottom:1.5mm;right:2mm;font-size:7mm;line-height:1">${n(p.price)}<span style="font-size:2.8mm">₩</span></div>
           ${p.oldPrice && p.oldPrice > p.price ? `<div class="abs nowrap" style="bottom:2mm;left:2mm;font-size:3mm"><s>${n(p.oldPrice)}</s></div>` : ""}`
        : `<div class="abs nowrap" style="bottom:2mm;left:2mm;font-size:3mm">${esc(p.barcode || "")}</div>`
    }`;
}

export function labelsHtml(t: LabelTemplate, items: { product: LabelProduct; qty: number }[], offset: LabelOffset = { dx: 0, dy: 0 }) {
  const tpl = LABEL_TEMPLATES.find((x) => x.key === t)!;
  const pages: string[] = [];
  for (const { product, qty } of items) {
    for (let i = 0; i < qty; i++) {
      pages.push(`<div class="label"><div class="inner" style="transform:translate(${offset.dx}mm,${offset.dy}mm)">${labelBody(t, product)}</div></div>`);
    }
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Yorliqlar</title><style>
@page { size: ${tpl.w}mm ${tpl.h}mm; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: ${tpl.w}mm; }
body { font-family: Arial, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif; color: #000; }
.label { width: ${tpl.w}mm; height: ${tpl.h}mm; position: relative; overflow: hidden; page-break-after: always; break-after: page; }
.label:last-child { page-break-after: auto; break-after: auto; }
.inner { position: absolute; inset: 0; }
.abs { position: absolute; }
.center { text-align: center; }
.bold { font-weight: 700; }
.nowrap { white-space: nowrap; overflow: hidden; }
</style></head><body>${pages.join("")}</body></html>`;
}

export function printLabels(t: LabelTemplate, items: { product: LabelProduct; qty: number }[], offset?: LabelOffset) {
  const desk = (window as unknown as {
    megaDesktop?: { print: (job: { kind: "label"; html: string; widthMm: number; heightMm: number }) => Promise<{ ok: boolean; error?: string }> };
  }).megaDesktop;
  if (desk) {
    // Desktop dasturda — oynasiz, to'g'ridan-to'g'ri yorliq printeriga
    const tpl = LABEL_TEMPLATES.find((x) => x.key === t)!;
    desk.print({ kind: "label", html: labelsHtml(t, items, offset), widthMm: tpl.w, heightMm: tpl.h }).then((r) => {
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
  doc.write(labelsHtml(t, items, offset));
  doc.close();
  const prev = document.activeElement as HTMLElement | null;
  setTimeout(() => {
    iframe.contentWindow?.print();
    prev?.focus();
    setTimeout(() => iframe.remove(), 3000);
  }, 300);
}

const OFFSET_KEY = "megaLabelOffset";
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
