"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { MProduct, fetchAllProducts, fmt } from "@/lib/manager";
import { formatSeoulDateTime } from "@/lib/dateUtils";
import { useStaff } from "@/components/StaffGate";
import ProductPicker from "@/components/manager/ProductPicker";

type Tab = "count" | "writeoff" | "history";
type Line = { key: string; p: MProduct; qty: string };
type Move = { id: number; product_name: string; delta: number; stock_after: number | null; kind: string; doc_id: number | null; note: string | null; staff_name: string | null; created_at: string };

const KIND_LABELS: Record<string, string> = {
  purchase: "📥 Kirim",
  purchase_cancel: "↩ Kirim bekor",
  sale: "🧾 Sotuv",
  sale_cancel: "↩ Sotuv bekor",
  count: "📋 Inventarizatsiya",
  writeoff: "🗑 Hisobdan chiqarish",
};
const REASONS = ["Buzilgan", "Muddati o'tgan", "Yo'qolgan", "O'zimiz ishlatdik", "Boshqa"];

// Ombor: inventarizatsiya (재고실사), hisobdan chiqarish (폐기), harakatlar tarixi
export default function StockPage() {
  const { staff } = useStaff();
  const [tab, setTab] = useState<Tab>("count");
  const [products, setProducts] = useState<MProduct[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [reason, setReason] = useState(REASONS[0]);
  const [busy, setBusy] = useState(false);
  const [moves, setMoves] = useState<Move[]>([]);
  const [hq, setHq] = useState("");
  const [hKind, setHKind] = useState("");
  const [toast, setToast] = useState("");

  const loadProducts = useCallback(async () => setProducts(await fetchAllProducts()), []);
  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const loadMoves = useCallback(async () => {
    let query = supabase.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(500);
    if (hKind) query = query.eq("kind", hKind);
    if (hq.trim()) query = query.ilike("product_name", `%${hq.trim()}%`);
    const { data, error } = await query;
    if (error) alert("Xato: " + error.message + "\n\nsupabase_migration_stock.sql ishga tushirilganmi?");
    setMoves((data as Move[]) || []);
  }, [hKind, hq]);

  useEffect(() => {
    if (tab === "history") loadMoves();
  }, [tab, loadMoves]);

  const switchTab = (t: Tab) => {
    if (lines.length && t !== tab && !confirm("Kiritilgan ro'yxat o'chadi. Davom etilsinmi?")) return;
    setLines([]);
    setTab(t);
  };

  // Inventarizatsiyada: skanerlangach kursor o'sha qatordagi son katagiga o'tadi,
  // son yozib Enter bosilsa — yana skanerga qaytadi
  const focusQty = (id: number) =>
    setTimeout(() => {
      const el = document.getElementById(`qty-${id}`) as HTMLInputElement | null;
      el?.focus();
      el?.select();
    }, 30);
  const backToScan = () => (document.querySelector(".pos-scan") as HTMLInputElement | null)?.focus();

  const add = (p: MProduct) => {
    focusQty(p.id);
    setLines((prev) => {
      const ex = prev.find((l) => l.p.id === p.id);
      if (ex) return tab === "writeoff" ? prev.map((l) => (l.key === ex.key ? { ...l, qty: String((Number(l.qty) || 0) + 1) } : l)) : prev;
      return [{ key: Math.random().toString(36).slice(2), p, qty: tab === "writeoff" ? "1" : "" }, ...prev];
    });
  };

  const save = async () => {
    const items = lines.filter((l) => l.qty !== "" && !isNaN(Number(l.qty))).map((l) => ({ product_id: l.p.id, product_name: l.p.name, qty: Number(l.qty) }));
    if (!items.length) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("stock_adjust", {
      p_kind: tab,
      p_items: items,
      p_note: tab === "writeoff" ? reason : "Inventarizatsiya",
      p_staff: staff?.name ?? null,
    });
    setBusy(false);
    if (error) return alert("Saqlanmadi: " + error.message);
    setLines([]);
    setToast(`✓ ${data} ta mahsulot qoldig'i yangilandi`);
    setTimeout(() => setToast(""), 2500);
    loadProducts();
  };

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900 pb-28">
      <div className="sticky top-0 z-20 bg-white border-b border-gray-200 px-4 py-3 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/manager" className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-xl font-bold">Ombor</h1>
          <div className="flex gap-2">
            {(
              [
                ["count", "📋 Inventarizatsiya"],
                ["writeoff", "🗑 Hisobdan chiqarish"],
                ["history", "🕘 Tarix"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => switchTab(k)} className={`h-10 px-4 rounded-xl font-semibold ${tab === k ? "bg-green-600 text-white" : "bg-gray-100"}`}>
                {l}
              </button>
            ))}
          </div>
        </div>
        {tab !== "history" ? (
          <>
            <ProductPicker products={products} onPick={add} keepFocus={false} />
            <p className="text-xs text-gray-500">
              {tab === "count"
                ? "Javondagi tovarni sanang: skanerlang va haqiqiy sonini yozing. Saqlanganda dastur qoldiqni shu songa tenglashtiradi va farqni tarixga yozadi."
                : "Buzilgan yoki muddati o'tgan tovarni skanerlang va sonini yozing — qoldiqdan ayiriladi."}
            </p>
          </>
        ) : (
          <div className="flex gap-2 flex-wrap">
            <input value={hq} onChange={(e) => setHq(e.target.value)} placeholder="🔍 Mahsulot nomi" className="h-10 flex-1 min-w-[200px] rounded-xl border-2 px-3 select-text" />
            <select value={hKind} onChange={(e) => setHKind(e.target.value)} className="h-10 rounded-xl border-2 bg-white">
              <option value="">Barcha turlar</option>
              {Object.entries(KIND_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="p-4">
        {tab !== "history" ? (
          lines.length === 0 ? (
            <div className="text-center text-gray-400 py-16">Mahsulotni skanerlang yoki qidiring</div>
          ) : (
            <div className="bg-white rounded-2xl border overflow-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-amber-50 text-gray-600">
                  <tr className="border-b border-gray-200">
                    <th className="px-3 py-2 text-left">Mahsulot</th>
                    <th className="px-3 py-2 text-right">Dasturdagi qoldiq</th>
                    <th className="px-3 py-2 text-right w-32">{tab === "count" ? "Sanaldi" : "Chiqariladi"}</th>
                    <th className="px-3 py-2 text-right">{tab === "count" ? "Farq" : "Qoladi"}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const cur = Number(l.p.stock) || 0;
                    const q = l.qty === "" ? null : Number(l.qty);
                    const diff = q == null ? null : tab === "count" ? q - cur : cur - q;
                    return (
                      <tr key={l.key} className="border-b border-gray-200">
                        <td className="px-3 py-2">
                          <div className="font-semibold">{l.p.name}</div>
                          <div className="text-xs text-gray-400">{l.p.product_code}</div>
                        </td>
                        <td className="px-3 py-2 text-right">{cur}</td>
                        <td className="px-3 py-2">
                          <input
                            id={`qty-${l.p.id}`}
                            value={l.qty}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                backToScan();
                              }
                            }}
                            onChange={(e) => setLines((prev) => prev.map((x) => (x.key === l.key ? { ...x, qty: e.target.value } : x)))}
                            inputMode="decimal"
                            className="w-28 h-10 border-2 rounded-lg px-2 text-right font-bold select-text"
                          />
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-semibold ${
                            diff == null ? "text-gray-300" : tab === "count" ? (diff < 0 ? "text-red-600" : diff > 0 ? "text-green-700" : "") : ""
                          }`}
                        >
                          {diff == null ? "—" : tab === "count" && diff > 0 ? `+${diff}` : diff}
                        </td>
                        <td className="px-2">
                          <button onClick={() => setLines((p) => p.filter((x) => x.key !== l.key))} className="w-9 h-9 rounded-lg text-red-500 hover:bg-red-50">
                            🗑
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="bg-white rounded-2xl border overflow-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-amber-50 text-gray-600">
                <tr className="border-b border-gray-200">
                  <th className="px-3 py-2 text-left">Vaqt</th>
                  <th className="px-3 py-2 text-left">Mahsulot</th>
                  <th className="px-3 py-2 text-left">Turi</th>
                  <th className="px-3 py-2 text-right">O&apos;zgarish</th>
                  <th className="px-3 py-2 text-right">Qoldi</th>
                  <th className="px-3 py-2 text-left">Izoh</th>
                  <th className="px-3 py-2 text-left">Kim</th>
                </tr>
              </thead>
              <tbody>
                {moves.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-4 text-gray-400">
                      Hali harakat yo&apos;q
                    </td>
                  </tr>
                )}
                {moves.map((m) => (
                  <tr key={m.id} className="border-b border-gray-200">
                    <td className="px-3 py-2 whitespace-nowrap text-gray-500">{formatSeoulDateTime(m.created_at)}</td>
                    <td className="px-3 py-2">{m.product_name}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {KIND_LABELS[m.kind] || m.kind}
                      {m.doc_id ? ` #${m.doc_id}` : ""}
                    </td>
                    <td className={`px-3 py-2 text-right font-bold ${Number(m.delta) < 0 ? "text-red-600" : "text-green-700"}`}>
                      {Number(m.delta) > 0 ? "+" : ""}
                      {Number(m.delta)}
                    </td>
                    <td className="px-3 py-2 text-right">{m.stock_after != null ? fmt(m.stock_after) : ""}</td>
                    <td className="px-3 py-2 text-gray-500">{m.note}</td>
                    <td className="px-3 py-2 text-gray-500">{m.staff_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {tab !== "history" && (
        <div className="fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-gray-200 px-4 py-3 flex items-center gap-3">
          <div className="flex-1 text-sm text-gray-500">{lines.length} ta mahsulot</div>
          {tab === "writeoff" && (
            <select value={reason} onChange={(e) => setReason(e.target.value)} className="h-12 rounded-xl border-2 bg-white">
              {REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          )}
          <button
            onClick={save}
            disabled={busy || !lines.some((l) => l.qty !== "")}
            className="h-12 px-8 rounded-xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold"
          >
            {busy ? "…" : tab === "count" ? "✓ Qoldiqni tenglashtirish" : "✓ Hisobdan chiqarish"}
          </button>
        </div>
      )}
      {toast && <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[60] bg-gray-900 text-white px-5 py-2 rounded-xl shadow-lg">{toast}</div>}
    </div>
  );
}
