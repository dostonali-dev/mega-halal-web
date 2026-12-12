"use client";

import { lookupScan } from "@/lib/barcode";
import { useMemo, useRef, useState } from "react";
import { MProduct, fmt, storePrice } from "@/lib/manager";

// Mahsulot tanlash: shtrix-kod skaneri (Enter) yoki nomi bo'yicha qidiruv
export default function ProductPicker({
  products,
  onPick,
  onUnknownBarcode,
  autoFocus = true,
  keepFocus = true,
}: {
  products: MProduct[];
  onPick: (p: MProduct) => void;
  onUnknownBarcode?: (code: string) => void;
  autoFocus?: boolean;
  keepFocus?: boolean; // false — tanlangandan keyin fokus boshqa joyga (masalan son katagiga) o'tadi
}) {
  const [q, setQ] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const byCode = useMemo(() => {
    const m = new Map<string, MProduct>();
    for (const p of products) for (const c of String(p.product_code || "").split(/[,;\s]+/)) if (c) m.set(c, p);
    return m;
  }, [products]);

  const results = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return products.filter((p) => words.every((w) => `${p.name} ${p.product_code || ""}`.toLowerCase().includes(w))).slice(0, 25);
  }, [products, q]);

  const pick = (p: MProduct) => {
    onPick(p);
    setQ("");
    if (keepFocus) setTimeout(() => inputRef.current?.focus(), 0);
  };

  const submit = () => {
    if (!q.trim()) return;
    const { item: exact, code } = lookupScan(byCode, q);
    if (exact) return pick(exact);
    if (/^\d{6,}$/.test(code) && onUnknownBarcode) {
      onUnknownBarcode(code);
      setQ("");
      return;
    }
    if (results[0]) pick(results[0]);
  };

  return (
    <div className="relative">
      <input
        ref={inputRef}
        autoFocus={autoFocus}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") setQ("");
        }}
        placeholder="▥ Shtrix-kodni skanerlang yoki nomini yozing…"
        className="pos-scan w-full h-12 rounded-xl border-2 px-4 text-lg bg-white select-text"
      />
      {results.length > 0 && (
        <div className="absolute z-30 top-14 left-0 right-0 bg-white rounded-xl shadow-2xl border max-h-[50vh] overflow-auto">
          {results.map((p) => (
            <button key={p.id} onClick={() => pick(p)} className="w-full flex items-center gap-3 px-4 py-2 border-b border-gray-200 text-left hover:bg-green-50">
              <div className="flex-1 min-w-0">
                <div className="font-semibold truncate">{p.name}</div>
                <div className="text-xs text-gray-500">
                  {p.product_code || "kodsiz"} · qoldiq {p.stock ?? 0} · {p.supplier || "firmasiz"}
                </div>
              </div>
              <div className="text-sm font-bold whitespace-nowrap">{fmt(storePrice(p))}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
