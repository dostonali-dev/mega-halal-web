// 80mm termoprinter (BIXOLON) uchun chek. Brauzerning chop etish oynasi
// orqali ishlaydi; kassa kompyuterida Chrome "--kiosk-printing" bilan
// ochilsa, oynasiz to'g'ridan-to'g'ri standart printerga ketadi.

import { formatQty } from "@/lib/pos";

export type ReceiptData = {
  saleId: number;
  createdAt: string;
  storeName: string;
  lines: { name: string; qty: number; unitPrice: number; total: number }[];
  subtotal: number;
  itemDiscount: number;
  customerDiscount: number;
  bonusUsed: number;
  total: number;
  method: string;
  cashReceived: number | null;
  change: number | null;
  parts?: { label: string; amount: number }[]; // aralash to'lov qismlari
  customerName: string | null;
  bonusEarned: number;
  cancelled?: boolean;
};

const n = (v: number) => Math.round(Number(v) || 0).toLocaleString("en-US");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export function receiptHtml(d: ReceiptData) {
  const date = new Date(d.createdAt).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16);
  const row = (l: string, r: string, cls = "") => `<div class="row ${cls}"><span>${l}</span><span>${r}</span></div>`;
  const items = d.lines
    .map(
      (l) => `<div class="item"><div class="name">${esc(l.name)}</div>${row(`${formatQty(l.qty)} x ${n(l.unitPrice)}`, n(l.total))}</div>`
    )
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Chek #${d.saleId}</title><style>
@page { size: 80mm auto; margin: 0; }
* { box-sizing: border-box; }
/* BIXOLON SRP-330II/350: qog'oz 80 mm, lekin chop etish kengligi ~72 mm va chapdan boshlanadi —
   shuning uchun mazmun chapga tekislanib, 64 mm ichida qoladi (o'ng tomoni qirqilmasin) */
body { margin: 0; padding: 2mm 0 6mm 1mm; width: 65mm; font-family: "Malgun Gothic", "Apple SD Gothic Neo", Arial, sans-serif; font-size: 12px; color: #000; }
.center { text-align: center; }
.store { font-size: 20px; font-weight: 800; letter-spacing: 1px; }
.muted { font-size: 11px; }
.line { border-top: 1px dashed #000; margin: 6px 0; }
.row { display: flex; justify-content: space-between; gap: 8px; }
.item { margin: 3px 0; }
.name { font-weight: 600; }
.total { font-size: 18px; font-weight: 800; margin-top: 4px; }
.big { font-size: 15px; font-weight: 700; }
.cancel { font-size: 18px; font-weight: 800; text-align: center; border: 2px solid #000; padding: 4px; margin: 6px 0; }
</style></head><body>
<div class="center store">${esc(d.storeName.toUpperCase())}</div>
<div class="center muted">Halal supermarket · megahalal.net</div>
<div class="line"></div>
${row("Chek #" + d.saleId, date, "muted")}
${d.customerName ? row("Mijoz", esc(d.customerName), "muted") : ""}
${d.cancelled ? '<div class="cancel">BEKOR QILINGAN · 취소</div>' : ""}
<div class="line"></div>
${items}
<div class="line"></div>
${row("Jami summa", n(d.subtotal))}
${d.itemDiscount > 0 ? row("Mahsulot chegirmasi", "-" + n(d.itemDiscount)) : ""}
${d.customerDiscount > 0 ? row("Mijoz chegirmasi", "-" + n(d.customerDiscount)) : ""}
${d.bonusUsed > 0 ? row("Bonus bilan to'landi", "-" + n(d.bonusUsed)) : ""}
${row("TO'LOV · 합계", "₩" + n(d.total), "total")}
<div class="line"></div>
${row("To'lov usuli", esc(d.method))}
${(d.parts || []).map((p) => row("&nbsp;&nbsp;" + esc(p.label), n(p.amount))).join("")}
${d.cashReceived != null ? row("Berildi", n(d.cashReceived)) : ""}
${d.change != null && d.change > 0 ? row("Qaytim", n(d.change), "big") : ""}
${d.bonusEarned > 0 ? row("Yozilgan bonus", "+" + n(d.bonusEarned)) : ""}
<div class="line"></div>
<div class="center big">Rahmat! · 감사합니다</div>
<div class="center muted">Mega ilovasida har xariddan bonus yig'ing</div>
</body></html>`;
}

type DesktopBridge = {
  print: (job: { kind: "receipt" | "label"; html: string; widthMm: number; heightMm?: number }) => Promise<{ ok: boolean; error?: string }>;
  openCustomerDisplay: () => Promise<void>;
  openDrawer?: (reason: "manual" | "cash") => Promise<{ ok: boolean; error?: string }>;
};

// "Mega Kassa" desktop dasturi ichida ochilgan bo'lsa — uning ko'prigi
export function desktopBridge(): DesktopBridge | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { megaDesktop?: DesktopBridge }).megaDesktop as DesktopBridge) || null;
}

export function printReceipt(d: ReceiptData) {
  const desk = desktopBridge();
  if (desk) {
    // Desktop dasturda — oynasiz, to'g'ridan-to'g'ri chek printeriga
    desk.print({ kind: "receipt", html: receiptHtml(d), widthMm: 80 }).then((r) => {
      if (!r.ok) alert("Chek chiqmadi: " + (r.error || "printer xatosi"));
    });
    return;
  }
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(receiptHtml(d));
  doc.close();
  // Chop etilgandan keyin fokus kassaga qaytadi — skaner darhol ishlayversin
  const prev = document.activeElement as HTMLElement | null;
  const go = () => {
    iframe.contentWindow?.print();
    prev?.focus();
    setTimeout(() => iframe.remove(), 2000);
  };
  // Shriftlar yuklanishini kutib, keyin chop etamiz
  setTimeout(go, 250);
}
