"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { MProduct, Supplier, fetchAllProducts, fetchSuppliers, fmt } from "@/lib/manager";

type Form = { id?: number; name: string; code: string; phone: string; note: string; oldName?: string };

// Firmalar (yetkazib beruvchilar) — 공급사관리
export default function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<MProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Form | null>(null);
  const [del, setDel] = useState<Supplier | null>(null);
  const [moveTo, setMoveTo] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, p] = await Promise.all([fetchSuppliers(), fetchAllProducts()]);
      setSuppliers(s);
      setProducts(p);
    } catch (e) {
      alert("Yuklanmadi: " + (e instanceof Error ? e.message : String(e)));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const m = new Map<string, { count: number; value: number; nostock: number }>();
    for (const p of products) {
      if (!p.supplier) continue;
      const s = m.get(p.supplier) || { count: 0, value: 0, nostock: 0 };
      s.count++;
      s.value += (Number(p.cost_price) || 0) * Math.max(0, Number(p.stock) || 0);
      if ((p.stock ?? 0) <= 0) s.nostock++;
      m.set(p.supplier, s);
    }
    return m;
  }, [products]);

  const list = suppliers.filter((s) => !q || `${s.name} ${s.code || ""} ${s.phone || ""}`.toLowerCase().includes(q.toLowerCase()));
  const noSupplier = products.filter((p) => !p.supplier).length;

  const save = async () => {
    if (!form?.name.trim()) return;
    setBusy(true);
    const row = { name: form.name.trim(), code: form.code.trim() || null, phone: form.phone.trim() || null, note: form.note.trim() || null };
    const { error } = form.id ? await supabase.from("suppliers").update(row).eq("id", form.id) : await supabase.from("suppliers").insert(row);
    if (!error && form.id && form.oldName && form.oldName !== row.name) {
      // Nomi o'zgarsa — shu firmaning barcha mahsulotlari ham yangi nomga o'tadi
      await supabase.from("products").update({ supplier: row.name }).eq("supplier", form.oldName);
    }
    setBusy(false);
    if (error) return alert(error.message.includes("duplicate") ? "Bu nomli firma allaqachon bor." : error.message);
    setForm(null);
    load();
  };

  const remove = async () => {
    if (!del) return;
    setBusy(true);
    if ((stats.get(del.name)?.count || 0) > 0) {
      const { error } = await supabase.from("products").update({ supplier: moveTo || null }).eq("supplier", del.name);
      if (error) {
        setBusy(false);
        return alert(error.message);
      }
    }
    await supabase.from("suppliers").delete().eq("id", del.id);
    setBusy(false);
    setDel(null);
    setMoveTo("");
    load();
  };

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900 p-4 md:p-6">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/manager" className="w-10 h-10 rounded-xl bg-white border flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-2xl font-bold">Firmalar</h1>
          <span className="text-gray-500">{suppliers.length} ta</span>
          <div className="flex-1" />
          <button onClick={() => setForm({ name: "", code: "", phone: "", note: "" })} className="h-11 px-5 rounded-xl bg-green-600 text-white font-bold">
            + Yangi firma
          </button>
        </div>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Firma nomi, kodi yoki telefoni" className="w-full h-11 rounded-xl border-2 px-3 bg-white select-text" />
        {noSupplier > 0 && (
          <Link href="/admin/manager/products" className="block rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm">
            ⚠ {noSupplier} ta mahsulotning firmasi belgilanmagan — Mahsulotlar jadvalida &quot;Firmasi yo&apos;q&quot; filtri orqali to&apos;ldiring.
          </Link>
        )}
        <div className="bg-white rounded-2xl border overflow-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-amber-50 text-gray-600">
              <tr className="border-b border-gray-200">
                <th className="text-left px-3 py-2">Firma</th>
                <th className="text-left px-3 py-2">Kod</th>
                <th className="text-left px-3 py-2">Telefon</th>
                <th className="text-right px-3 py-2">Mahsulot</th>
                <th className="text-right px-3 py-2">Tugagan</th>
                <th className="text-right px-3 py-2">Ombordagi qiymat</th>
                <th className="px-3 py-2" />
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
              {list.map((s) => {
                const st = stats.get(s.name);
                return (
                  <tr key={s.id} className="border-b border-gray-200">
                    <td className="px-3 py-2">
                      <div className="font-semibold">{s.name}</div>
                      {s.note && <div className="text-xs text-gray-500">{s.note}</div>}
                    </td>
                    <td className="px-3 py-2">{s.code || <span className="text-gray-300">—</span>}</td>
                    <td className="px-3 py-2">
                      {s.phone ? (
                        <a href={`tel:${s.phone}`} className="text-blue-700">
                          {s.phone}
                        </a>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">{st?.count || 0}</td>
                    <td className="px-3 py-2 text-right">{st?.nostock ? <span className="text-red-600">{st.nostock}</span> : 0}</td>
                    <td className="px-3 py-2 text-right">{fmt(st?.value || 0)}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        onClick={() => setForm({ id: s.id, name: s.name, code: s.code || "", phone: s.phone || "", note: s.note || "", oldName: s.name })}
                        className="h-9 px-3 rounded-lg bg-gray-100 font-semibold"
                      >
                        Tahrirlash
                      </button>
                      <button onClick={() => setDel(s)} className="h-9 px-3 rounded-lg text-red-600 font-semibold">
                        O&apos;chirish
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setForm(null)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-xl font-bold">{form.id ? "Firmani tahrirlash" : "Yangi firma"}</h2>
            {(
              [
                ["name", "Firma nomi *"],
                ["code", "Qisqa kod (yorliqda chiqadi, masalan AT)"],
                ["phone", "Telefon"],
                ["note", "Izoh (agent ismi, qaysi kunlari keladi…)"],
              ] as const
            ).map(([k, l]) => (
              <label key={k} className="block text-sm">
                {l}
                <input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className="w-full h-11 border-2 rounded-xl px-3 mt-1 select-text" />
              </label>
            ))}
            {form.id && form.oldName !== form.name.trim() && form.name.trim() && (
              <p className="text-xs text-amber-700">Nom o&apos;zgarsa, shu firmaning barcha mahsulotlari ham yangi nomga o&apos;tkaziladi.</p>
            )}
            <div className="flex gap-2 pt-2">
              <button onClick={() => setForm(null)} className="flex-1 h-12 rounded-xl bg-gray-100 font-semibold">
                Bekor
              </button>
              <button onClick={save} disabled={busy || !form.name.trim()} className="flex-1 h-12 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-bold">
                Saqlash
              </button>
            </div>
          </div>
        </div>
      )}

      {del && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setDel(null)}>
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h2 className="text-xl font-bold">&quot;{del.name}&quot; ni o&apos;chirish</h2>
            {(stats.get(del.name)?.count || 0) > 0 ? (
              <>
                <p className="text-sm">
                  Bu firmada <b>{stats.get(del.name)?.count}</b> ta mahsulot bor. Ular qaysi firmaga o&apos;tkazilsin?
                </p>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} className="w-full h-12 border-2 rounded-xl px-2 bg-white">
                  <option value="">— Firmasiz qoldirish —</option>
                  {suppliers
                    .filter((s) => s.id !== del.id)
                    .map((s) => (
                      <option key={s.id}>{s.name}</option>
                    ))}
                </select>
              </>
            ) : (
              <p className="text-sm">Bu firmada mahsulot yo&apos;q.</p>
            )}
            <div className="flex gap-2 pt-2">
              <button onClick={() => setDel(null)} className="flex-1 h-12 rounded-xl bg-gray-100 font-semibold">
                Bekor
              </button>
              <button onClick={remove} disabled={busy} className="flex-1 h-12 rounded-xl bg-red-600 text-white font-bold">
                O&apos;chirish
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
