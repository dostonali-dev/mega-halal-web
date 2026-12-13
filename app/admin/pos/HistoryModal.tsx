"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { addSeoulDays, formatSeoulDateTime, seoulDateToUTCISOStart, todaySeoulDateKey } from "@/lib/dateUtils";
import { PAYMENT_LABELS, PaymentMethod, formatQty, won } from "@/lib/pos";
import { printReceipt } from "@/lib/posReceipt";
import { dayReportHtml, printHtml80 } from "@/lib/posShift";

type Sale = {
  id: number;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  subtotal: number;
  item_discount: number;
  customer_discount: number;
  bonus_used: number;
  total: number;
  payment_method: PaymentMethod;
  cash_received: number | null;
  change_amount: number | null;
  paid_cash?: number | null;
  paid_card?: number | null;
  paid_transfer?: number | null;
  bonus_earned: number;
  status: string;
  created_at: string;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  cancelled_by?: string | null;
  cashier?: string | null;
};
type Item = { sale_id: number; product_name: string; quantity: number; unit_price: number; line_total: number };

function formatPhone(p: string | null) {
  const d = (p || "").replace(/\D/g, "");
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  return d;
}

export default function HistoryModal({
  storeName,
  canCancel,
  staffName,
  onClose,
  onChanged,
}: {
  storeName: string;
  canCancel: boolean;
  staffName: string | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const today = todaySeoulDateKey();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [query, setQuery] = useState("");
  const [sales, setSales] = useState<Sale[]>([]);
  const [items, setItems] = useState<Record<number, Item[]>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [phoneShown, setPhoneShown] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [cancelSale, setCancelSale] = useState<Sale | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("pos_sales")
      .select("*")
      .gte("created_at", seoulDateToUTCISOStart(from <= to ? from : to))
      .lt("created_at", seoulDateToUTCISOStart(addSeoulDays(from <= to ? to : from, 1)))
      .order("created_at", { ascending: false })
      .limit(2000);
    if (error) alert("Xato: " + error.message);
    setSales((data as Sale[]) || []);
    setLoading(false);
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const loadItems = async (saleId: number) => {
    if (items[saleId]) return items[saleId];
    const { data } = await supabase
      .from("pos_sale_items")
      .select("sale_id, product_name, quantity, unit_price, line_total")
      .eq("sale_id", saleId)
      .order("id");
    const list = (data as Item[]) || [];
    setItems((prev) => ({ ...prev, [saleId]: list }));
    return list;
  };

  const toggle = (s: Sale) => {
    if (open === s.id) return setOpen(null);
    setOpen(s.id);
    loadItems(s.id);
  };

  // Qidiruv: chek raqami (#123 yoki 123), mijoz ismi yoki telefon raqami
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^#/, "");
    if (!q) return sales;
    const digits = q.replace(/\D/g, "");
    return sales.filter(
      (s) =>
        String(s.id) === q ||
        (s.customer_name || "").toLowerCase().includes(q) ||
        (digits.length >= 3 && (s.customer_phone || "").includes(digits))
    );
  }, [sales, query]);

  const valid = filtered.filter((s) => s.status !== "cancelled");
  const sum = valid.reduce((a, s) => a + Number(s.total), 0);
  // Aralash to'lovli cheklar naqd/karta/o'tkazma qismlariga bo'lib qo'shiladi
  const byMethod = valid.reduce<Record<string, number>>((acc, s) => {
    if (s.payment_method === "mixed") {
      acc.cash = (acc.cash || 0) + Number(s.paid_cash || 0);
      acc.card = (acc.card || 0) + Number(s.paid_card || 0);
      acc.transfer = (acc.transfer || 0) + Number(s.paid_transfer || 0);
    } else acc[s.payment_method] = (acc[s.payment_method] || 0) + Number(s.total);
    return acc;
  }, {});
  const cancelledCount = filtered.length - valid.length;

  // Tanlangan kun/davr hisobotini 80mm chek qilib chiqarish
  const [reportBusy, setReportBusy] = useState(false);
  const printDayReport = async () => {
    setReportBusy(true);
    const { data, error } = await supabase.rpc("pos_report", { p_from: from, p_to: to });
    setReportBusy(false);
    if (error || !data) return alert("Hisobot olinmadi: " + (error?.message || ""));
    printHtml80(dayReportHtml(data, from, to, storeName, staffName));
  };

  const reprint = async (s: Sale) => {
    const its = await loadItems(s.id);
    printReceipt({
      saleId: s.id,
      createdAt: s.created_at,
      storeName,
      lines: its.map((i) => ({ name: i.product_name, qty: Number(i.quantity), unitPrice: Number(i.unit_price), total: Number(i.line_total) })),
      subtotal: Number(s.subtotal),
      itemDiscount: Number(s.item_discount),
      customerDiscount: Number(s.customer_discount),
      bonusUsed: Number(s.bonus_used),
      total: Number(s.total),
      method: PAYMENT_LABELS[s.payment_method],
      cashReceived: s.cash_received,
      change: s.change_amount,
      parts:
        s.payment_method === "mixed"
          ? [
              { label: "Naqd", amount: Number(s.paid_cash || 0) },
              { label: "Karta", amount: Number(s.paid_card || 0) },
              { label: "O'tkazma", amount: Number(s.paid_transfer || 0) },
            ].filter((p) => p.amount > 0)
          : undefined,
      customerName: s.customer_name,
      bonusEarned: Number(s.bonus_earned),
      cancelled: s.status === "cancelled",
    });
  };

  const doCancel = async () => {
    if (!cancelSale) return;
    setBusy(true);
    const { error } = await supabase.rpc("pos_cancel_sale", {
      p_sale_id: cancelSale.id,
      p_reason: reason.trim() || null,
      p_cancelled_by: staffName,
    });
    setBusy(false);
    if (error) return alert("Bekor qilinmadi: " + error.message);
    setSales((prev) =>
      prev.map((s) => (s.id === cancelSale.id ? { ...s, status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: reason.trim() || null, cancelled_by: staffName } : s))
    );
    setCancelSale(null);
    setReason("");
    onChanged();
  };

  const setRange = (days: number) => {
    setFrom(addSeoulDays(today, -days));
    setTo(days === 1 ? addSeoulDays(today, -1) : today);
  };

  const refundText = (s: Sale) =>
    s.payment_method === "cash"
      ? `Mijozga ${won(s.total)} naqd pul qaytaring.`
      : s.payment_method === "card"
      ? `Koreys POS terminalida kartaga ${won(s.total)} qaytarishni (취소) qiling.`
      : s.payment_method === "transfer"
      ? `Mijozga ${won(s.total)} o'tkazib bering.`
      : `Mijozning qarzidan ${won(s.total)} avtomatik ayiriladi.`;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white text-gray-900 rounded-3xl shadow-2xl w-full max-w-4xl h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 shrink-0">
          <h2 className="text-xl font-bold">Savdolar tarixi</h2>
          <div className="flex items-center gap-2">
            <button
              onClick={printDayReport}
              disabled={reportBusy}
              className="h-10 px-4 rounded-xl bg-gray-900 text-white font-semibold disabled:opacity-50"
              title="Tanlangan kun (davr) bo'yicha hisobotni chek qilib chiqarish"
            >
              {reportBusy ? "…" : from === to ? "🧾 Kunlik hisobot cheki" : "🧾 Davr hisobot cheki"}
            </button>
            <button onClick={onClose} className="w-10 h-10 rounded-xl bg-gray-100">✕</button>
          </div>
        </div>

        {/* Filtrlar */}
        <div className="px-6 pt-4 space-y-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-11 rounded-xl border-2 px-3 select-text" />
            <span className="text-gray-400">—</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-11 rounded-xl border-2 px-3 select-text" />
            <button onClick={() => setRange(0)} className={`h-11 px-4 rounded-xl ${from === today && to === today ? "bg-green-600 text-white" : "bg-gray-100"}`}>
              Bugun
            </button>
            <button onClick={() => setRange(1)} className="h-11 px-4 rounded-xl bg-gray-100">Kecha</button>
            <button onClick={() => setRange(6)} className="h-11 px-4 rounded-xl bg-gray-100">7 kun</button>
            <button onClick={() => setRange(29)} className="h-11 px-4 rounded-xl bg-gray-100">30 kun</button>
          </div>
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="🔍 Chek raqami, mijoz ismi yoki telefon raqami"
            className="w-full h-12 rounded-xl border-2 px-4 select-text"
          />
          <div className="grid grid-cols-3 md:grid-cols-6 gap-2">
            <div className="rounded-2xl bg-blue-50 p-3 col-span-3 md:col-span-1">
              <div className="text-xs text-gray-500">Jami ({valid.length} chek)</div>
              <div className="text-lg font-bold text-blue-700">{won(sum)}</div>
            </div>
            {(["cash", "card", "transfer", "debt"] as PaymentMethod[]).map((m) => (
              <div key={m} className="rounded-2xl bg-gray-50 p-3">
                <div className="text-xs text-gray-500">{PAYMENT_LABELS[m]}</div>
                <div className="font-semibold">{won(byMethod[m] || 0)}</div>
              </div>
            ))}
            <div className="rounded-2xl bg-red-50 p-3">
              <div className="text-xs text-gray-500">Bekor qilingan</div>
              <div className="font-semibold text-red-600">{cancelledCount}</div>
            </div>
          </div>
        </div>

        {/* Ro'yxat */}
        <div className="flex-1 min-h-0 overflow-auto px-6 py-4 space-y-2">
          {loading ? (
            <div className="text-gray-400">Yuklanmoqda...</div>
          ) : filtered.length === 0 ? (
            <div className="text-gray-400">Bu oraliqda savdo topilmadi</div>
          ) : (
            filtered.map((s) => {
              const cancelled = s.status === "cancelled";
              return (
                <div key={s.id} className={`rounded-xl border ${cancelled ? "bg-red-50/40" : ""}`}>
                  <div onClick={() => toggle(s)} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 p-3 cursor-pointer">
                    <b className="w-16">#{s.id}</b>
                    <span className="text-gray-500 text-sm sm:w-36">{formatSeoulDateTime(s.created_at)}</span>
                    <span className="flex-1 min-w-[140px]">
                      {s.customer_name ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setPhoneShown(phoneShown === s.id ? null : s.id);
                          }}
                          className="font-semibold text-green-700 underline decoration-dotted"
                        >
                          {s.customer_name}
                        </button>
                      ) : (
                        <span className="text-gray-400">Mehmon</span>
                      )}
                      {phoneShown === s.id && s.customer_phone && (
                        <a href={`tel:${s.customer_phone}`} onClick={(e) => e.stopPropagation()} className="ml-3 font-bold text-blue-700">
                          📞 {formatPhone(s.customer_phone)}
                        </a>
                      )}
                    </span>
                    <span className="text-sm text-gray-500">{PAYMENT_LABELS[s.payment_method]}</span>
                    <b className={`w-28 text-right ${cancelled ? "line-through text-gray-400" : ""}`}>{won(s.total)}</b>
                    {cancelled && <span className="text-xs px-2 py-1 rounded-lg bg-red-600 text-white">Bekor</span>}
                  </div>
                  {open === s.id && (
                    <div className="px-4 pb-4">
                      <ul className="text-sm text-gray-700 space-y-1 border-t border-gray-200 pt-3">
                        {(items[s.id] || []).map((it, i) => (
                          <li key={i} className="flex justify-between">
                            <span>
                              {it.product_name} × {formatQty(Number(it.quantity))}
                            </span>
                            <span>{won(it.line_total)}</span>
                          </li>
                        ))}
                        {Number(s.item_discount) + Number(s.customer_discount) > 0 && (
                          <li className="flex justify-between text-green-700">
                            <span>Chegirma</span>
                            <span>−{won(Number(s.item_discount) + Number(s.customer_discount))}</span>
                          </li>
                        )}
                        {s.bonus_earned > 0 && <li className="text-green-700">Bonus yozilgan: {won(s.bonus_earned)}</li>}
                        {s.cashier && <li className="text-gray-500">Kassir: {s.cashier}</li>}
                        {cancelled && (
                          <li className="text-red-600">
                            Bekor qilingan: {formatSeoulDateTime(s.cancelled_at)}
                            {s.cancelled_by ? ` · ${s.cancelled_by}` : ""}
                            {s.cancel_reason ? ` · ${s.cancel_reason}` : ""}
                          </li>
                        )}
                      </ul>
                      <div className="flex gap-2 mt-3">
                        <button onClick={() => reprint(s)} className="h-11 px-4 rounded-xl bg-gray-900 text-white font-semibold">
                          🧾 Chek chiqarish
                        </button>
                        {!cancelled && canCancel && (
                          <button onClick={() => setCancelSale(s)} className="h-11 px-4 rounded-xl bg-red-600 text-white font-semibold">
                            ↩ Bekor qilish (qaytarish)
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {cancelSale && (
        <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={(e) => { e.stopPropagation(); setCancelSale(null); }}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-xl font-bold">Chek #{cancelSale.id} ni bekor qilish</h3>
            <div className="rounded-2xl bg-red-50 p-4 space-y-1">
              <div className="text-3xl font-black text-red-600">{won(cancelSale.total)}</div>
              <div>{refundText(cancelSale)}</div>
            </div>
            <ul className="text-sm text-gray-600 list-disc pl-5 space-y-1">
              <li>Mahsulotlar qoldig&apos;i omborga qaytadi</li>
              {cancelSale.customer_id && <li>Shu chekdan yozilgan bonus olib tashlanadi, ishlatilgan bonus qaytariladi</li>}
            </ul>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Sababi (ixtiyoriy): masalan, mahsulot buzuq chiqdi"
              className="w-full h-12 rounded-xl border-2 px-4 select-text"
            />
            <div className="flex gap-2">
              <button onClick={() => setCancelSale(null)} className="flex-1 h-14 rounded-2xl bg-gray-100 font-semibold">Yo&apos;q</button>
              <button onClick={doCancel} disabled={busy} className="flex-1 h-14 rounded-2xl bg-red-600 disabled:bg-gray-300 text-white font-bold">
                {busy ? "..." : "Ha, bekor qilish"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
