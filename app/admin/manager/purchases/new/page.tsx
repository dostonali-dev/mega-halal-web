"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { MProduct, Supplier, fetchAllProducts, fetchSuppliers, fmt, storePrice } from "@/lib/manager";
import { useStaff } from "@/components/StaffGate";
import ProductPicker from "@/components/manager/ProductPicker";

type Line = {
  key: string;
  productId: number;
  name: string;
  barcode: string | null;
  qty: string;
  cost: string;
  newPrice: string; // bo'sh — narx o'zgarmaydi
  oldPrice: number;
  stock: number;
};
const DRAFT_KEY = "megaPurchaseDraft";

// Yangi kirim hujjati (매입전표): firmadan kelgan tovarni qabul qilish
export default function NewPurchasePage() {
  const router = useRouter();
  const { staff } = useStaff();
  const [products, setProducts] = useState<MProduct[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [supplier, setSupplier] = useState("");
  const [docDate, setDocDate] = useState(() => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }));
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [restored, setRestored] = useState(false);

  const load = useCallback(async () => {
    const [ps, ss, cs] = await Promise.all([fetchAllProducts(), fetchSuppliers(), supabase.from("categories").select("name").order("name")]);
    setProducts(ps);
    setSuppliers(ss);
    setCategories(((cs.data as { name: string }[]) || []).map((c) => c.name));
  }, []);

  useEffect(() => {
    load();
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null");
      if (d?.lines?.length) {
        setLines(d.lines);
        setSupplier(d.supplier || "");
        setNote(d.note || "");
      }
    } catch {
      /* qoralama yo'q */
    }
    setRestored(true);
  }, [load]);

  // Qoralama saqlanadi — sahifa yopilib qolsa ham kiritilganlar yo'qolmaydi
  useEffect(() => {
    if (!restored) return;
    try {
      if (lines.length) localStorage.setItem(DRAFT_KEY, JSON.stringify({ lines, supplier, note }));
      else localStorage.removeItem(DRAFT_KEY);
    } catch {
      /* shart emas */
    }
  }, [lines, supplier, note, restored]);

  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(""), 2500);
  };

  const addProduct = (p: MProduct) => {
    setLines((prev) => {
      const ex = prev.find((l) => l.productId === p.id);
      if (ex) return prev.map((l) => (l.key === ex.key ? { ...l, qty: String((Number(l.qty) || 0) + 1) } : l));
      return [
        ...prev,
        {
          key: Math.random().toString(36).slice(2),
          productId: p.id,
          name: p.name,
          barcode: p.product_code,
          qty: "1",
          cost: p.cost_price ? String(p.cost_price) : "",
          newPrice: "",
          oldPrice: storePrice(p),
          stock: Number(p.stock) || 0,
        },
      ];
    });
    if (!supplier && p.supplier) setSupplier(p.supplier);
  };

  const update = (key: string, patch: Partial<Line>) => setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const total = useMemo(() => lines.reduce((s, l) => s + Math.round((Number(l.qty) || 0) * (Number(l.cost) || 0)), 0), [lines]);
  const supplierNames = useMemo(() => {
    const s = new Set(suppliers.map((x) => x.name));
    products.forEach((p) => p.supplier && s.add(p.supplier));
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [suppliers, products]);

  const save = async () => {
    const items = lines
      .filter((l) => Number(l.qty) > 0)
      .map((l) => ({
        product_id: l.productId,
        product_name: l.name,
        barcode: l.barcode,
        qty: Number(l.qty),
        cost_price: Number(l.cost) || 0,
        new_store_price: Number(l.newPrice) > 0 && Number(l.newPrice) !== l.oldPrice ? Number(l.newPrice) : null,
      }));
    if (!items.length) return flash("Mahsulot qo'shing");
    if (items.some((i) => !i.cost_price) && !confirm("Ba'zi mahsulotlarning kelgan narxi yozilmagan. Shunday saqlansinmi?")) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("pos_create_purchase", {
      p_head: { supplier, doc_date: docDate, note, staff_name: staff?.name ?? null },
      p_items: items,
    });
    setBusy(false);
    if (error) return alert("Saqlanmadi: " + error.message);
    localStorage.removeItem(DRAFT_KEY);
    const priceChanged = items.some((i) => i.new_store_price != null);
    const res = data as { purchase_id: number };
    router.push(`/admin/manager/purchases?saved=${res.purchase_id}${priceChanged ? "&labels=1" : ""}`);
  };

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900 pb-28">
      <div className="sticky top-0 z-20 bg-white border-b border-gray-200 px-4 py-3 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/manager/purchases" className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-xl font-bold">Yangi kirim</h1>
          <select value={supplier} onChange={(e) => setSupplier(e.target.value)} className="h-10 rounded-xl border-2 bg-white min-w-[160px]">
            <option value="">— Firma —</option>
            {supplierNames.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} className="h-10 rounded-xl border-2 px-2 select-text" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Izoh (faktura №…)" className="h-10 flex-1 min-w-[160px] rounded-xl border-2 px-3 select-text" />
        </div>
        <ProductPicker products={products} onPick={addProduct} onUnknownBarcode={(c) => setNewCode(c)} />
      </div>

      <div className="p-4">
        {lines.length === 0 ? (
          <div className="text-center text-gray-400 py-16">
            <div className="text-5xl mb-2">📥</div>
            Kelgan tovarlarni skanerlang. Bazada yo&apos;q shtrix-kod skanerlansa, o&apos;sha zahoti yangi mahsulot qo&apos;shish oynasi chiqadi.
          </div>
        ) : (
          <div className="bg-white rounded-2xl border overflow-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-amber-50 text-gray-600">
                <tr className="border-b border-gray-200">
                  <th className="px-3 py-2 text-left">Mahsulot</th>
                  <th className="px-3 py-2 text-right">Qoldiq</th>
                  <th className="px-3 py-2 text-right w-24">Soni</th>
                  <th className="px-3 py-2 text-right w-28">Kelgan narx</th>
                  <th className="px-3 py-2 text-right">Summa</th>
                  <th className="px-3 py-2 text-right w-32">Magazin narx</th>
                  <th className="px-3 py-2 text-right">Foyda %</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((l) => {
                  const sell = Number(l.newPrice) > 0 ? Number(l.newPrice) : l.oldPrice;
                  const cost = Number(l.cost) || 0;
                  const m = sell && cost ? ((sell - cost) / sell) * 100 : null;
                  return (
                    <tr key={l.key} className="border-b border-gray-200">
                      <td className="px-3 py-2">
                        <div className="font-semibold">{l.name}</div>
                        <div className="text-xs text-gray-400">{l.barcode}</div>
                      </td>
                      <td className="px-3 py-2 text-right text-gray-500">{l.stock}</td>
                      <td className="px-3 py-2">
                        <input value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} inputMode="decimal" className="w-20 h-10 border-2 rounded-lg px-2 text-right font-bold select-text" />
                      </td>
                      <td className="px-3 py-2">
                        <input value={l.cost} onChange={(e) => update(l.key, { cost: e.target.value })} inputMode="numeric" placeholder="0" className="w-24 h-10 border-2 rounded-lg px-2 text-right select-text" />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{fmt((Number(l.qty) || 0) * cost)}</td>
                      <td className="px-3 py-2">
                        <input
                          value={l.newPrice}
                          onChange={(e) => update(l.key, { newPrice: e.target.value })}
                          inputMode="numeric"
                          placeholder={fmt(l.oldPrice)}
                          title="Bo'sh qoldirilsa — narx o'zgarmaydi"
                          className={`w-28 h-10 border-2 rounded-lg px-2 text-right select-text ${l.newPrice ? "font-bold" : ""}`}
                        />
                      </td>
                      <td className={`px-3 py-2 text-right ${m == null ? "text-gray-300" : m < 10 ? "text-red-600 font-semibold" : m < 20 ? "text-amber-600" : "text-green-700"}`}>
                        {m == null ? "—" : m.toFixed(1)}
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
            <p className="p-3 text-xs text-gray-400">
              &quot;Magazin narx&quot; bo&apos;sh qolsa — narx o&apos;zgarmaydi (kulrangda — hozirgi narx). Yangi narx yozilsa, saqlangandan keyin u mahsulotlarga yangi yorliq
              chiqarish taklif qilinadi.
            </p>
          </div>
        )}
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-20 bg-white border-t border-gray-200 px-4 py-3 flex items-center gap-4">
        <div className="flex-1">
          <div className="text-xs text-gray-500">{lines.length} xil mahsulot</div>
          <div className="text-2xl font-black text-blue-700">₩{fmt(total)}</div>
        </div>
        {lines.length > 0 && (
          <button onClick={() => confirm("Kiritilganlar o'chirilsinmi?") && setLines([])} className="h-12 px-4 rounded-xl bg-gray-100 font-semibold">
            Tozalash
          </button>
        )}
        <button onClick={save} disabled={busy || !lines.length} className="h-12 px-8 rounded-xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold">
          {busy ? "Saqlanmoqda…" : "✓ Kirimni saqlash"}
        </button>
      </div>

      {newCode && (
        <QuickProductModal
          code={newCode}
          supplier={supplier}
          categories={categories}
          onClose={() => setNewCode(null)}
          onCreated={(p) => {
            setProducts((prev) => [...prev, p]);
            addProduct(p);
            setNewCode(null);
            flash(`"${p.name}" bazaga qo'shildi`);
          }}
        />
      )}
      {toast && <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[60] bg-gray-900 text-white px-5 py-2 rounded-xl shadow-lg">{toast}</div>}
    </div>
  );
}

// Bazada yo'q shtrix-kod — shu yerning o'zida yangi mahsulot ochish
function QuickProductModal({
  code,
  supplier,
  categories,
  onClose,
  onCreated,
}: {
  code: string;
  supplier: string;
  categories: string[];
  onClose: () => void;
  onCreated: (p: MProduct) => void;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!name.trim() || !Number(price) || !category) return;
    setBusy(true);
    const row = {
      name: name.trim(),
      price: Number(price),
      store_price: Number(price),
      cost_price: Number(cost) || null,
      product_code: code,
      category,
      supplier: supplier || null,
      stock: 0,
      in_stock: true,
    };
    const { data, error } = await supabase.from("products").insert(row).select("*").single();
    setBusy(false);
    if (error) return alert("Qo'shilmadi: " + error.message);
    onCreated(data as MProduct);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md p-6 space-y-3" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">Yangi mahsulot</h2>
        <p className="text-sm text-gray-500">
          Shtrix-kod <b>{code}</b>{" "}bazada topilmadi. Ma&apos;lumotlarni kiriting — mahsulot bazaga (sayt va kassaga ham) qo&apos;shiladi. Rasm va tavsifni keyin Mahsulotlar
          bo&apos;limidan qo&apos;shsa bo&apos;ladi.
        </p>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Nomi *" className="w-full h-11 border-2 rounded-xl px-3 select-text" />
        <div className="grid grid-cols-2 gap-2">
          <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="numeric" placeholder="Kelgan narx" className="h-11 border-2 rounded-xl px-3 select-text" />
          <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" placeholder="Sotuv narxi *" className="h-11 border-2 rounded-xl px-3 select-text" />
        </div>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full h-11 border-2 rounded-xl bg-white">
          <option value="">— Kategoriya * —</option>
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <div className="flex gap-2 pt-2">
          <button onClick={onClose} className="flex-1 h-12 rounded-xl bg-gray-100 font-semibold">
            Bekor
          </button>
          <button onClick={save} disabled={busy || !name.trim() || !Number(price) || !category} className="flex-1 h-12 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-bold">
            Qo&apos;shish
          </button>
        </div>
      </div>
    </div>
  );
}
