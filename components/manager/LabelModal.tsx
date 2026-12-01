"use client";

import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { LABEL_TEMPLATES, LabelTemplate, labelsHtml, loadLabelOffset, printLabels, saveLabelOffset } from "@/lib/priceLabels";
import { MProduct, Supplier, fmt, sellPrice, storePrice } from "@/lib/manager";

// Narx yorlig'ini chiqarish oynasi: mahsulotlar, nechtadan, shablon, siljitish
export default function LabelModal({
  products,
  suppliers,
  onClose,
  onPrinted,
}: {
  products: MProduct[];
  suppliers: Supplier[];
  onClose: () => void;
  onPrinted: (ids: number[]) => void;
}) {
  const anySale = products.some((p) => sellPrice(p) < storePrice(p));
  const [template, setTemplate] = useState<LabelTemplate>(anySale ? "sale75" : "normal75");
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries(products.map((p) => [p.id, 1])));
  const [offset, setOffset] = useState(loadLabelOffset);
  const codeOf = useMemo(() => new Map(suppliers.map((s) => [s.name, s.code])), [suppliers]);

  const items = products
    .filter((p) => (qty[p.id] || 0) > 0)
    .map((p) => ({
      id: p.id,
      qty: qty[p.id] || 0,
      product: {
        name: p.name,
        price: sellPrice(p),
        oldPrice: sellPrice(p) < storePrice(p) ? storePrice(p) : null,
        brand: p.manufacturer,
        supplierCode: (p.supplier && (codeOf.get(p.supplier) || p.supplier)) || null,
        barcode: p.product_code,
      },
    }));
  const total = items.reduce((s, i) => s + i.qty, 0);
  const tpl = LABEL_TEMPLATES.find((t) => t.key === template)!;
  const preview = items[0] ? labelsHtml(template, [{ product: items[0].product, qty: 1 }], offset) : "";

  const print = async () => {
    if (!items.length) return;
    saveLabelOffset(offset);
    printLabels(template, items, offset);
    const ids = items.map((i) => i.id);
    await supabase.from("products").update({ label_printed_at: new Date().toISOString() }).in("id", ids);
    onPrinted(ids);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-xl font-bold">🏷 Narx yorlig&apos;i — {products.length} ta mahsulot</h2>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-gray-100">✕</button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto grid md:grid-cols-[1fr_320px] gap-5 p-6">
          <div className="min-h-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b border-gray-200">
                  <th className="py-2">Mahsulot</th>
                  <th className="py-2 text-right">Narx</th>
                  <th className="py-2 text-center w-28">Nechta</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="border-b border-gray-200">
                    <td className="py-2 pr-2">{p.name}</td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {sellPrice(p) < storePrice(p) && <s className="text-gray-400 mr-1">{fmt(storePrice(p))}</s>}
                      <b>{fmt(sellPrice(p))}</b>
                    </td>
                    <td className="py-2">
                      <div className="flex items-center justify-center gap-1">
                        <button onClick={() => setQty({ ...qty, [p.id]: Math.max(0, (qty[p.id] || 0) - 1) })} className="w-8 h-8 rounded-lg bg-gray-100">−</button>
                        <span className="w-8 text-center font-bold">{qty[p.id] || 0}</span>
                        <button onClick={() => setQty({ ...qty, [p.id]: (qty[p.id] || 0) + 1 })} className="w-8 h-8 rounded-lg bg-gray-100">+</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="space-y-4">
            <label className="block text-sm">
              Shablon
              <select value={template} onChange={(e) => setTemplate(e.target.value as LabelTemplate)} className="w-full h-11 border-2 rounded-xl px-2 mt-1 bg-white">
                {LABEL_TEMPLATES.map((t) => (
                  <option key={t.key} value={t.key}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <div className="text-sm text-gray-500 mb-1">Ko&apos;rinishi</div>
              <div className="rounded-xl p-3 flex justify-center" style={{ background: "#e5e7eb" }}>
                {preview && (
                  <iframe
                    title="preview"
                    srcDoc={preview}
                    style={{ width: `${tpl.w * 3.78}px`, height: `${tpl.h * 3.78}px`, border: 0, background: "#d9f99d", borderRadius: 8 }}
                  />
                )}
              </div>
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer text-gray-500">Yorliqqa to&apos;g&apos;rilash (siljitish, mm)</summary>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <label>
                  O&apos;ngga →
                  <input type="number" step="0.5" value={offset.dx} onChange={(e) => setOffset({ ...offset, dx: Number(e.target.value) })} className="w-full h-10 border rounded-lg px-2" />
                </label>
                <label>
                  Pastga ↓
                  <input type="number" step="0.5" value={offset.dy} onChange={(e) => setOffset({ ...offset, dy: Number(e.target.value) })} className="w-full h-10 border rounded-lg px-2" />
                </label>
              </div>
              <p className="text-xs text-gray-400 mt-1">Matn rangli qog&apos;ozga to&apos;g&apos;ri tushmasa, shu yerdan suring — eslab qolinadi.</p>
            </details>
            <p className="text-xs text-gray-400">
              Chop etish oynasida printer: <b>BIXOLON SRP-770II</b>, qog&apos;oz: <b>{tpl.w}×{tpl.h} mm</b>, chetlar: yo&apos;q.
            </p>
            <button onClick={print} disabled={!total} className="w-full h-14 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold">
              🖨 Chop etish ({total} ta)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
