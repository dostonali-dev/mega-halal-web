"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { fmt } from "@/lib/manager";
import { useStaff } from "@/components/StaffGate";

type Purchase = {
  id: number;
  supplier: string | null;
  doc_date: string;
  note: string | null;
  total: number;
  item_count: number;
  staff_name: string | null;
  status: string;
  created_at: string;
};
type Item = { id: number; product_name: string; barcode: string | null; qty: number; cost_price: number; line_total: number; new_store_price: number | null };

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
};

// Kirimlar ro'yxati (매입전표)
export default function PurchasesPage() {
  const { staff } = useStaff();
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(today());
  const [fSup, setFSup] = useState("");
  const [list, setList] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<Purchase | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [banner, setBanner] = useState<{ id: number; labels: boolean } | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("saved")) setBanner({ id: Number(sp.get("saved")), labels: sp.get("labels") === "1" });
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("purchases")
      .select("*")
      .gte("doc_date", from <= to ? from : to)
      .lte("doc_date", from <= to ? to : from)
      .order("doc_date", { ascending: false })
      .order("id", { ascending: false })
      .limit(1000);
    if (error) alert("Xato: " + error.message + "\n\nsupabase_migration_stock.sql ishga tushirilganmi?");
    setList((data as Purchase[]) || []);
    setLoading(false);
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = list.filter((p) => !fSup || p.supplier === fSup);
  const valid = shown.filter((p) => p.status !== "cancelled");
  const sum = valid.reduce((s, p) => s + Number(p.total), 0);
  const suppliersInList = useMemo(() => [...new Set(list.map((p) => p.supplier).filter(Boolean) as string[])].sort(), [list]);
  const supMap = new Map<string, number>();
  valid.forEach((p) => supMap.set(p.supplier || "—", (supMap.get(p.supplier || "—") || 0) + Number(p.total)));
  const bySupplier = [...supMap.entries()].sort((a, b) => b[1] - a[1]);

  const openDoc = async (p: Purchase) => {
    setOpen(p);
    setItems([]);
    const { data } = await supabase.from("purchase_items").select("*").eq("purchase_id", p.id).order("id");
    setItems((data as Item[]) || []);
  };

  const cancelDoc = async (p: Purchase) => {
    if (!confirm(`Kirim #${p.id} bekor qilinsinmi? Kirgan tovarlar qoldiqdan ayiriladi.`)) return;
    const { error } = await supabase.rpc("pos_cancel_purchase", { p_id: p.id, p_staff: staff?.name ?? null });
    if (error) return alert(error.message);
    setOpen(null);
    load();
  };

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/manager" className="w-10 h-10 rounded-xl bg-white border flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-2xl font-bold">Kirimlar</h1>
          <div className="flex-1" />
          <Link href="/admin/manager/purchases/new" className="h-11 px-5 rounded-xl bg-green-600 text-white font-bold flex items-center">
            + Yangi kirim
          </Link>
        </div>

        {banner && (
          <div className="rounded-xl bg-green-50 border border-green-200 px-4 py-3 flex items-center gap-3 flex-wrap">
            <span>✅ Kirim #{banner.id} saqlandi — qoldiq va kelgan narxlar yangilandi.</span>
            {banner.labels && (
              <Link href="/admin/manager/products?status=changed" className="h-9 px-3 rounded-lg bg-gray-900 text-white font-semibold flex items-center">
                🏷 Narxi o&apos;zgarganlarga yorliq chiqarish
              </Link>
            )}
          </div>
        )}

        <div className="flex gap-2 flex-wrap items-center">
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 rounded-xl border-2 px-2 bg-white select-text" />
          <span className="text-gray-400">—</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 rounded-xl border-2 px-2 bg-white select-text" />
          <select value={fSup} onChange={(e) => setFSup(e.target.value)} className="h-10 rounded-xl border-2 bg-white">
            <option value="">Barcha firmalar</option>
            {suppliersInList.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>

        <div className="grid sm:grid-cols-[220px_1fr] gap-3">
          <div className="rounded-2xl bg-white border p-4">
            <div className="text-xs text-gray-500">Jami kirim ({valid.length} hujjat)</div>
            <div className="text-2xl font-black text-blue-700">₩{fmt(sum)}</div>
          </div>
          <div className="rounded-2xl bg-white border p-4 flex flex-wrap gap-x-6 gap-y-1 text-sm">
            {bySupplier.slice(0, 8).map(([s, v]) => (
              <span key={s}>
                {s}: <b>₩{fmt(v)}</b>
              </span>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-2xl border overflow-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-amber-50 text-gray-600">
              <tr className="border-b border-gray-200">
                <th className="px-3 py-2 text-left">#</th>
                <th className="px-3 py-2 text-left">Sana</th>
                <th className="px-3 py-2 text-left">Firma</th>
                <th className="px-3 py-2 text-left">Izoh</th>
                <th className="px-3 py-2 text-right">Mahsulot</th>
                <th className="px-3 py-2 text-right">Summa</th>
                <th className="px-3 py-2 text-left">Kim</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={7} className="p-4 text-gray-400">
                    Yuklanmoqda...
                  </td>
                </tr>
              )}
              {!loading && shown.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-4 text-gray-400">
                    Bu oraliqda kirim yo&apos;q
                  </td>
                </tr>
              )}
              {shown.map((p) => (
                <tr key={p.id} onClick={() => openDoc(p)} className={`border-b border-gray-200 cursor-pointer hover:bg-yellow-50 ${p.status === "cancelled" ? "opacity-50" : ""}`}>
                  <td className="px-3 py-2 font-semibold">#{p.id}</td>
                  <td className="px-3 py-2">{p.doc_date}</td>
                  <td className="px-3 py-2">{p.supplier || "—"}</td>
                  <td className="px-3 py-2 text-gray-500">{p.note}</td>
                  <td className="px-3 py-2 text-right">{p.item_count}</td>
                  <td className={`px-3 py-2 text-right font-bold ${p.status === "cancelled" ? "line-through" : ""}`}>{fmt(p.total)}</td>
                  <td className="px-3 py-2 text-gray-500">
                    {p.staff_name}
                    {p.status === "cancelled" && <span className="ml-2 text-xs px-2 py-0.5 rounded bg-red-600 text-white">Bekor</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setOpen(null)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <div>
                <h2 className="text-xl font-bold">
                  Kirim #{open.id} · {open.supplier || "firmasiz"}
                </h2>
                <div className="text-sm text-gray-500">
                  {open.doc_date} · {open.staff_name} {open.note ? `· ${open.note}` : ""}
                </div>
              </div>
              <button onClick={() => setOpen(null)} className="w-10 h-10 rounded-xl bg-gray-100">
                ✕
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <table className="min-w-full text-sm">
                <thead className="text-gray-500">
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-2">Mahsulot</th>
                    <th className="text-right py-2">Soni</th>
                    <th className="text-right py-2">Kelgan narx</th>
                    <th className="text-right py-2">Summa</th>
                    <th className="text-right py-2">Yangi narx</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.id} className="border-b border-gray-200">
                      <td className="py-2">{i.product_name}</td>
                      <td className="py-2 text-right">{Number(i.qty)}</td>
                      <td className="py-2 text-right">{fmt(i.cost_price)}</td>
                      <td className="py-2 text-right font-semibold">{fmt(i.line_total)}</td>
                      <td className="py-2 text-right">{i.new_store_price ? fmt(i.new_store_price) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-6 py-4 border-t border-gray-200 flex items-center gap-3">
              <div className="flex-1 text-xl font-black">₩{fmt(open.total)}</div>
              {open.status !== "cancelled" && (
                <button onClick={() => cancelDoc(open)} className="h-11 px-4 rounded-xl bg-red-50 text-red-600 font-semibold">
                  Kirimni bekor qilish
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
