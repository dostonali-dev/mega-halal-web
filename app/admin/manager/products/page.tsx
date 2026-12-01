"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { MProduct, Supplier, fetchAllProducts, fetchSuppliers, fmt, marginPct, priceChangedSinceLabel, storePrice } from "@/lib/manager";
import LabelModal from "@/components/manager/LabelModal";

type ColKey =
  | "name"
  | "product_code"
  | "supplier"
  | "category"
  | "cost_price"
  | "store_price"
  | "price"
  | "discount_price"
  | "margin"
  | "stock"
  | "manufacturer";

const COLS: { key: ColKey; label: string; w: string; num?: boolean }[] = [
  { key: "name", label: "Nomi", w: "min-w-[220px]" },
  { key: "product_code", label: "Shtrix-kod", w: "w-36" },
  { key: "supplier", label: "Firma", w: "w-32" },
  { key: "category", label: "Kategoriya", w: "w-36" },
  { key: "cost_price", label: "Kelgan narx", w: "w-28", num: true },
  { key: "store_price", label: "Magazin narx", w: "w-28", num: true },
  { key: "price", label: "Onlayn narx", w: "w-28", num: true },
  { key: "discount_price", label: "Chegirma narx", w: "w-28", num: true },
  { key: "margin", label: "Foyda %", w: "w-20", num: true },
  { key: "stock", label: "Qoldiq", w: "w-20", num: true },
  { key: "manufacturer", label: "Brend / kelib chiqishi", w: "w-40" },
];
const COLS_KEY = "megaManagerCols";
type Status = "all" | "changed" | "low" | "minus" | "nocost" | "nocode" | "nosupplier" | "off";
const STATUS_LABELS: Record<Status, string> = {
  all: "Hammasi",
  changed: "🏷 Narxi o'zgarganlar (yorliq kerak)",
  low: "Kam qolganlar (≤ 5)",
  minus: "Qoldig'i 0 / minus",
  nocost: "Kelgan narxi yo'q",
  nocode: "Shtrix-kodi yo'q",
  nosupplier: "Firmasi yo'q",
  off: "Sotuvda yo'q",
};

export default function ManagerProductsPage() {
  const [products, setProducts] = useState<MProduct[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [fCat, setFCat] = useState("");
  const [fSup, setFSup] = useState("");
  const [status, setStatus] = useState<Status>(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("status") === "changed" ? "changed" : "all"
  );
  const [sort, setSort] = useState<{ key: ColKey | "id"; dir: 1 | -1 }>({ key: "id", dir: -1 });
  const [limit, setLimit] = useState(200);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [editing, setEditing] = useState<{ id: number; key: ColKey } | null>(null);
  const [visible, setVisible] = useState<Set<ColKey>>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(COLS_KEY) || "null");
      if (Array.isArray(v)) return new Set(v as ColKey[]);
    } catch {
      /* standart */
    }
    return new Set(COLS.map((c) => c.key));
  });
  const [showCols, setShowCols] = useState(false);
  const [bulk, setBulk] = useState<"price" | "supplier" | "category" | null>(null);
  const [labelFor, setLabelFor] = useState<MProduct[] | null>(null);
  const [toast, setToast] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ps, ss, cs] = await Promise.all([fetchAllProducts(), fetchSuppliers(), supabase.from("categories").select("name").order("name")]);
      setProducts(ps);
      setSuppliers(ss);
      setCategories(((cs.data as { name: string }[]) || []).map((c) => c.name));
    } catch (e) {
      alert("Yuklanmadi: " + (e instanceof Error ? e.message : String(e)) + "\n\nsupabase_migration_manager.sql ishga tushirilganmi?");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    try {
      localStorage.setItem(COLS_KEY, JSON.stringify([...visible]));
    } catch {
      /* shart emas */
    }
  }, [visible]);

  const flash = (t: string) => {
    setToast(t);
    setTimeout(() => setToast(""), 2000);
  };

  const supplierNames = useMemo(() => {
    const s = new Set(suppliers.map((x) => x.name));
    products.forEach((p) => p.supplier && s.add(p.supplier));
    return [...s].sort((a, b) => a.localeCompare(b));
  }, [suppliers, products]);

  const filtered = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = products.filter((p) => {
      if (fCat && p.category !== fCat) return false;
      if (fSup === "__none" ? p.supplier : fSup && p.supplier !== fSup) return false;
      if (words.length) {
        const hay = `${p.name} ${p.product_code || ""} ${p.manufacturer || ""}`.toLowerCase();
        if (!words.every((w) => hay.includes(w))) return false;
      }
      switch (status) {
        case "changed":
          return priceChangedSinceLabel(p);
        case "low":
          return p.stock != null && p.stock > 0 && p.stock <= 5;
        case "minus":
          return (p.stock ?? 0) <= 0;
        case "nocost":
          return !Number(p.cost_price);
        case "nocode":
          return !p.product_code;
        case "nosupplier":
          return !p.supplier;
        case "off":
          return p.in_stock === false;
      }
      return true;
    });
    const val = (p: MProduct) => {
      if (sort.key === "margin") return marginPct(p) ?? -999;
      if (sort.key === "store_price") return storePrice(p);
      const v = (p as unknown as Record<string, unknown>)[sort.key];
      return typeof v === "string" ? v.toLowerCase() : Number(v ?? -1);
    };
    return list.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [products, q, fCat, fSup, status, sort]);

  const shown = filtered.slice(0, limit);
  const selectedProducts = products.filter((p) => selected.has(p.id));

  // --- Saqlash ---
  const patchLocal = (ids: number[], patch: Partial<MProduct>) =>
    setProducts((prev) => prev.map((p) => (ids.includes(p.id) ? { ...p, ...patch } : p)));

  const saveField = async (p: MProduct, key: ColKey, raw: string) => {
    setEditing(null);
    const text = raw.trim();
    const num = text === "" ? null : Number(text.replace(/[,\s]/g, ""));
    if ((COLS.find((c) => c.key === key)?.num || key === "store_price") && text !== "" && isNaN(num as number)) return flash("Raqam kiriting");
    let patch: Partial<MProduct> = {};
    switch (key) {
      case "store_price": {
        if (!num || num <= 0) return flash("Narx kiriting");
        patch = { store_price: num };
        if (!p.online_price_custom) patch.price = num; // onlayn narx ham ergashadi
        break;
      }
      case "price": {
        if (!num || num <= 0) return flash("Narx kiriting");
        patch = { price: num, online_price_custom: num !== storePrice(p) };
        break;
      }
      case "cost_price":
      case "discount_price":
      case "stock":
        patch = { [key]: num } as Partial<MProduct>;
        break;
      case "name":
        if (!text) return;
        patch = { name: text };
        break;
      default:
        patch = { [key]: text || null } as Partial<MProduct>;
    }
    const same = Object.entries(patch).every(([k, v]) => (p as unknown as Record<string, unknown>)[k] === v);
    if (same) return;
    const { error } = await supabase.from("products").update(patch).eq("id", p.id);
    if (error) return alert("Saqlanmadi: " + error.message);
    const priceTouched = "store_price" in patch || "discount_price" in patch;
    patchLocal([p.id], { ...patch, ...(priceTouched ? { price_changed_at: new Date().toISOString() } : {}) });
    flash("Saqlandi ✓");
  };

  const resetOnline = async (p: MProduct) => {
    const sp = storePrice(p);
    const { error } = await supabase.from("products").update({ price: sp, online_price_custom: false }).eq("id", p.id);
    if (error) return alert(error.message);
    patchLocal([p.id], { price: sp, online_price_custom: false });
  };

  const toggleSort = (key: ColKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }));
  const toggleSel = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const allShownSelected = shown.length > 0 && shown.every((p) => selected.has(p.id));

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const rows = (selected.size ? selectedProducts : filtered).map((p) => ({
      ID: p.id,
      Nomi: p.name,
      "Shtrix-kod": p.product_code || "",
      Firma: p.supplier || "",
      Kategoriya: p.category || "",
      "Kelgan narx": p.cost_price ?? "",
      "Magazin narx": storePrice(p),
      "Onlayn narx": p.price,
      "Chegirma narx": p.discount_price ?? "",
      "Foyda %": marginPct(p) != null ? Number(marginPct(p)!.toFixed(2)) : "",
      Qoldiq: p.stock ?? "",
      Brend: p.manufacturer || "",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Mahsulotlar");
    XLSX.writeFile(wb, `mahsulotlar-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // --- Katakcha ---
  const cell = (p: MProduct, key: ColKey) => {
    const isEditing = editing?.id === p.id && editing.key === key;
    if (key === "margin") {
      const m = marginPct(p);
      return <span className={m == null ? "text-gray-300" : m < 10 ? "text-red-600 font-semibold" : m < 20 ? "text-amber-600" : "text-green-700"}>{m == null ? "—" : m.toFixed(1)}</span>;
    }
    if (isEditing) {
      if (key === "supplier" || key === "category") {
        const opts = key === "supplier" ? supplierNames : categories;
        return (
          <select
            autoFocus
            defaultValue={p[key] || ""}
            onChange={(e) => saveField(p, key, e.target.value)}
            onBlur={() => setEditing(null)}
            className="w-full h-8 border-2 border-blue-500 rounded px-1 bg-white"
          >
            <option value="">—</option>
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        );
      }
      const initial = key === "store_price" ? storePrice(p) : (p as unknown as Record<string, unknown>)[key];
      return (
        <input
          autoFocus
          defaultValue={initial == null ? "" : String(initial)}
          inputMode={COLS.find((c) => c.key === key)?.num ? "decimal" : "text"}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => saveField(p, key, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setEditing(null);
          }}
          className="w-full h-8 border-2 border-blue-500 rounded px-1 text-right select-text"
          style={{ textAlign: COLS.find((c) => c.key === key)?.num ? "right" : "left" }}
        />
      );
    }
    let content: React.ReactNode;
    switch (key) {
      case "store_price":
        content = <b>{fmt(storePrice(p))}</b>;
        break;
      case "price":
        content = p.online_price_custom ? (
          <span className="text-blue-700 font-semibold">
            {fmt(p.price)}
            <button
              title="Magazin narxiga tenglashtirish"
              onClick={(e) => {
                e.stopPropagation();
                resetOnline(p);
              }}
              className="ml-1 text-xs text-gray-400 hover:text-blue-700"
            >
              ↺
            </button>
          </span>
        ) : (
          <span className="text-gray-400">{fmt(p.price)}</span>
        );
        break;
      case "cost_price":
      case "discount_price":
        content = fmt(p[key]);
        break;
      case "stock":
        content = <span className={(p.stock ?? 0) <= 0 ? "text-red-600 font-semibold" : ""}>{p.stock ?? ""}</span>;
        break;
      case "name":
        content = (
          <span>
            {p.name}
            {priceChangedSinceLabel(p) && <span title="Narxi o'zgargan — yangi yorliq kerak" className="ml-1">🏷</span>}
          </span>
        );
        break;
      default:
        content = (p as unknown as Record<string, unknown>)[key] as string;
    }
    return content || <span className="text-gray-300">—</span>;
  };

  const cols = COLS.filter((c) => visible.has(c.key));

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900">
      {/* Sarlavha va filtrlar */}
      <div className="sticky top-0 z-20 bg-white border-b border-gray-200 px-4 py-3 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/manager" className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-xl font-bold">Mahsulotlar jadvali</h1>
          <span className="text-sm text-gray-500">
            {filtered.length} / {products.length}
          </span>
          <div className="flex-1" />
          <Link href="/admin/products/new" className="h-10 px-4 rounded-xl bg-green-600 text-white font-semibold flex items-center">
            + Yangi mahsulot
          </Link>
          <button onClick={exportExcel} className="h-10 px-4 rounded-xl border bg-white font-semibold">
            ⬇ Excel
          </button>
          <div className="relative">
            <button onClick={() => setShowCols((v) => !v)} className="h-10 px-4 rounded-xl border bg-white font-semibold">
              ☰ Ustunlar
            </button>
            {showCols && (
              <div className="absolute right-0 top-12 z-30 bg-white border rounded-xl shadow-xl p-3 w-56 space-y-1">
                {COLS.map((c) => (
                  <label key={c.key} className="flex items-center gap-2 text-sm py-1">
                    <input
                      type="checkbox"
                      checked={visible.has(c.key)}
                      onChange={() =>
                        setVisible((v) => {
                          const n = new Set(v);
                          if (n.has(c.key)) n.delete(c.key);
                          else n.add(c.key);
                          return n;
                        })
                      }
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="🔍 Nomi, shtrix-kod yoki brend"
            className="h-10 flex-1 min-w-[200px] rounded-xl border-2 px-3 select-text"
          />
          <select value={fCat} onChange={(e) => setFCat(e.target.value)} className="h-10 rounded-xl border-2 px-2 bg-white">
            <option value="">Barcha kategoriyalar</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <select value={fSup} onChange={(e) => setFSup(e.target.value)} className="h-10 rounded-xl border-2 px-2 bg-white">
            <option value="">Barcha firmalar</option>
            <option value="__none">— Firmasi yo&apos;q —</option>
            {supplierNames.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value as Status)} className="h-10 rounded-xl border-2 px-2 bg-white">
            {(Object.keys(STATUS_LABELS) as Status[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        {selected.size > 0 && (
          <div className="flex items-center gap-2 flex-wrap rounded-xl bg-blue-50 px-3 py-2">
            <b>{selected.size} ta tanlandi</b>
            <button onClick={() => setLabelFor(selectedProducts)} className="h-9 px-3 rounded-lg bg-gray-900 text-white font-semibold">
              🏷 Yorliq
            </button>
            <button onClick={() => setBulk("price")} className="h-9 px-3 rounded-lg bg-white border font-semibold">
              ₩ Narxni o&apos;zgartirish
            </button>
            <button onClick={() => setBulk("supplier")} className="h-9 px-3 rounded-lg bg-white border font-semibold">
              Firmani o&apos;zgartirish
            </button>
            <button onClick={() => setBulk("category")} className="h-9 px-3 rounded-lg bg-white border font-semibold">
              Kategoriyaga ko&apos;chirish
            </button>
            <button onClick={() => setSelected(new Set())} className="h-9 px-3 rounded-lg text-gray-500">
              Bekor
            </button>
          </div>
        )}
        {status === "changed" && filtered.length > 0 && selected.size === 0 && (
          <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm">
            Bu mahsulotlarning narxi oxirgi yorliqdan keyin o&apos;zgargan.
            <button onClick={() => setLabelFor(filtered)} className="h-9 px-3 rounded-lg bg-gray-900 text-white font-semibold">
              🏷 Hammasiga yorliq chiqarish ({filtered.length})
            </button>
          </div>
        )}
      </div>

      {/* Jadval */}
      <div className="overflow-auto">
        <table className="min-w-full text-sm bg-white">
          <thead className="sticky top-0 bg-amber-50 z-10">
            <tr className="border-b border-gray-200 text-gray-600">
              <th className="px-2 py-2 w-8">
                <input
                  type="checkbox"
                  checked={allShownSelected}
                  onChange={() =>
                    setSelected((s) => {
                      const n = new Set(s);
                      if (allShownSelected) shown.forEach((p) => n.delete(p.id));
                      else shown.forEach((p) => n.add(p.id));
                      return n;
                    })
                  }
                />
              </th>
              <th className="px-2 py-2 w-10 text-left">#</th>
              {cols.map((c) => (
                <th
                  key={c.key}
                  onClick={() => toggleSort(c.key)}
                  className={`px-2 py-2 cursor-pointer select-none whitespace-nowrap ${c.w} ${c.num ? "text-right" : "text-left"}`}
                >
                  {c.label}
                  {sort.key === c.key && (sort.dir === 1 ? " ▲" : " ▼")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={cols.length + 2} className="p-6 text-gray-400">
                  Yuklanmoqda...
                </td>
              </tr>
            )}
            {shown.map((p, i) => (
              <tr key={p.id} className={`border-b border-gray-200 ${selected.has(p.id) ? "bg-blue-50" : i % 2 ? "bg-gray-50" : ""}`}>
                <td className="px-2 py-1 text-center">
                  <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggleSel(p.id)} />
                </td>
                <td className="px-2 py-1 text-gray-400">{i + 1}</td>
                {cols.map((c) => (
                  <td
                    key={c.key}
                    onClick={() => c.key !== "margin" && setEditing({ id: p.id, key: c.key })}
                    className={`px-2 py-1 ${c.num ? "text-right tabular-nums" : ""} ${c.key !== "margin" ? "cursor-text hover:bg-yellow-50" : ""}`}
                  >
                    {cell(p, c.key)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length > limit && (
          <div className="p-4 text-center">
            <button onClick={() => setLimit((l) => l + 500)} className="h-10 px-6 rounded-xl bg-white border font-semibold">
              Yana ko&apos;rsatish ({filtered.length - limit} ta qoldi)
            </button>
          </div>
        )}
        <p className="p-4 text-xs text-gray-400">
          Katakchani bosing → o&apos;zgartiring → Enter. &quot;Magazin narx&quot; o&apos;zgarsa, onlayn narx ham avtomatik o&apos;zgaradi. Onlayn narxni alohida
          o&apos;zgartirsangiz, u ko&apos;k rangda turadi va magazin narxiga ergashmaydi (↺ — qayta tenglashtirish).
        </p>
      </div>

      {bulk && (
        <BulkModal
          kind={bulk}
          products={selectedProducts}
          supplierNames={supplierNames}
          categories={categories}
          onClose={() => setBulk(null)}
          onDone={(patches) => {
            setProducts((prev) => prev.map((p) => (patches[p.id] ? { ...p, ...patches[p.id] } : p)));
            setBulk(null);
            flash("Saqlandi ✓");
          }}
        />
      )}
      {labelFor && (
        <LabelModal
          products={labelFor}
          suppliers={suppliers}
          onClose={() => setLabelFor(null)}
          onPrinted={(ids) => patchLocal(ids, { label_printed_at: new Date().toISOString() })}
        />
      )}
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] bg-gray-900 text-white px-5 py-2 rounded-xl shadow-lg">{toast}</div>}
    </div>
  );
}

// --- Ommaviy o'zgartirish oynasi ---
function BulkModal({
  kind,
  products,
  supplierNames,
  categories,
  onClose,
  onDone,
}: {
  kind: "price" | "supplier" | "category";
  products: MProduct[];
  supplierNames: string[];
  categories: string[];
  onClose: () => void;
  onDone: (patches: Record<number, Partial<MProduct>>) => void;
}) {
  const [target, setTarget] = useState<"store_price" | "cost_price" | "discount_price">("store_price");
  const [mode, setMode] = useState<"set" | "pct" | "won" | "clear">("pct");
  const [amount, setAmount] = useState("");
  const [round, setRound] = useState(10);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const compute = (p: MProduct): number | null => {
    const base = target === "store_price" ? storePrice(p) : Number(target === "cost_price" ? p.cost_price : p.discount_price || storePrice(p)) || 0;
    const a = Number(amount) || 0;
    let v = mode === "set" ? a : mode === "pct" ? base * (1 + a / 100) : base + a;
    if (round > 1) v = Math.round(v / round) * round;
    return v > 0 ? v : null;
  };

  const apply = async () => {
    setBusy(true);
    const patches: Record<number, Partial<MProduct>> = {};
    for (const p of products) {
      let patch: Partial<MProduct>;
      if (kind === "supplier") patch = { supplier: value || null };
      else if (kind === "category") patch = { category: value || null };
      else if (mode === "clear") patch = { [target]: null } as Partial<MProduct>;
      else {
        const v = compute(p);
        if (v == null) continue;
        patch = { [target]: v } as Partial<MProduct>;
        if (target === "store_price" && !p.online_price_custom) patch.price = v;
      }
      patches[p.id] = patch;
    }
    if (kind !== "price") {
      const ids = Object.keys(patches).map(Number);
      const { error } = await supabase.from("products").update(Object.values(patches)[0]).in("id", ids);
      setBusy(false);
      if (error) return alert(error.message);
      return onDone(patches);
    }
    const entries = Object.entries(patches);
    for (let i = 0; i < entries.length; i += 20) {
      const chunk = entries.slice(i, i + 20);
      const results = await Promise.all(chunk.map(([id, patch]) => supabase.from("products").update(patch).eq("id", Number(id))));
      const err = results.find((r) => r.error);
      if (err?.error) {
        setBusy(false);
        return alert("Xato: " + err.error.message);
      }
    }
    const now = new Date().toISOString();
    if (target !== "cost_price") Object.values(patches).forEach((p) => (p.price_changed_at = now));
    setBusy(false);
    onDone(patches);
  };

  const sample = products.slice(0, 5);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-lg p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-xl font-bold">
          {kind === "price" ? "Narxni o'zgartirish" : kind === "supplier" ? "Firmani o'zgartirish" : "Kategoriyaga ko'chirish"} — {products.length} ta
        </h2>
        {kind === "price" ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["store_price", "Magazin narx"],
                  ["cost_price", "Kelgan narx"],
                  ["discount_price", "Chegirma narx"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} onClick={() => setTarget(k)} className={`h-11 rounded-xl text-sm font-semibold ${target === k ? "bg-green-600 text-white" : "bg-gray-100"}`}>
                  {l}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  ["pct", "± %"],
                  ["won", "± ₩"],
                  ["set", "= Aniq"],
                  ["clear", "Tozalash"],
                ] as const
              ).map(([k, l]) => (
                <button key={k} onClick={() => setMode(k)} className={`h-11 rounded-xl text-sm font-semibold ${mode === k ? "bg-blue-600 text-white" : "bg-gray-100"}`}>
                  {l}
                </button>
              ))}
            </div>
            {mode !== "clear" && (
              <div className="flex gap-2">
                <input
                  autoFocus
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  inputMode="decimal"
                  placeholder={mode === "pct" ? "masalan 10 yoki -5" : mode === "won" ? "masalan 500 yoki -300" : "masalan 4990"}
                  className="flex-1 h-12 border-2 rounded-xl px-3 select-text"
                />
                <select value={round} onChange={(e) => setRound(Number(e.target.value))} className="h-12 border-2 rounded-xl px-2 bg-white">
                  <option value={1}>Yaxlitlamaslik</option>
                  <option value={10}>10 ₩ ga</option>
                  <option value={100}>100 ₩ ga</option>
                </select>
              </div>
            )}
            {mode !== "clear" && amount && (
              <div className="text-sm rounded-xl bg-gray-50 p-3 space-y-1">
                {sample.map((p) => (
                  <div key={p.id} className="flex justify-between gap-2">
                    <span className="truncate">{p.name}</span>
                    <span className="whitespace-nowrap">
                      {fmt(target === "store_price" ? storePrice(p) : target === "cost_price" ? p.cost_price : p.discount_price)} → <b>{fmt(compute(p))}</b>
                    </span>
                  </div>
                ))}
                {products.length > 5 && <div className="text-gray-400">… va yana {products.length - 5} ta</div>}
              </div>
            )}
          </>
        ) : (
          <select value={value} onChange={(e) => setValue(e.target.value)} className="w-full h-12 border-2 rounded-xl px-2 bg-white">
            <option value="">— tanlang —</option>
            {(kind === "supplier" ? supplierNames : categories).map((o) => (
              <option key={o}>{o}</option>
            ))}
          </select>
        )}
        <div className="flex gap-2">
          <button onClick={onClose} className="flex-1 h-12 rounded-xl bg-gray-100 font-semibold">
            Bekor
          </button>
          <button
            onClick={apply}
            disabled={busy || (kind === "price" ? mode !== "clear" && !amount : !value)}
            className="flex-1 h-12 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-bold"
          >
            {busy ? "..." : "Qo'llash"}
          </button>
        </div>
      </div>
    </div>
  );
}
