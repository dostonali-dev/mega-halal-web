"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  BUILTIN_DESIGNS,
  LabelDesign,
  SAMPLE_PRODUCT,
  deleteLabelDesign,
  fetchLabelDesigns,
  loadLabelOffset,
  loadLastDesign,
  newElId,
  printLabels,
  saveLabelDesign,
  saveLabelOffset,
  saveLastDesign,
} from "@/lib/priceLabels";
import { MProduct, Supplier, fmt, sellPrice, storePrice } from "@/lib/manager";
import LabelEditor, { LabelPreview } from "./LabelEditor";

// Narx yorlig'ini chiqarish oynasi: mahsulotlar, nechtadan, dizayn (shu yerda tahrirlanadi), siljitish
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
  const [designs, setDesigns] = useState<LabelDesign[]>(BUILTIN_DESIGNS);
  const [dbReady, setDbReady] = useState(false);
  const [designId, setDesignId] = useState<string>(BUILTIN_DESIGNS[0].id);
  const [editing, setEditing] = useState<LabelDesign | null>(null);
  const [qty, setQty] = useState<Record<number, number>>(() => Object.fromEntries(products.map((p) => [p.id, 1])));
  const [offset, setOffset] = useState(loadLabelOffset);
  const codeOf = useMemo(() => new Map(suppliers.map((s) => [s.name, s.code])), [suppliers]);

  useEffect(() => {
    fetchLabelDesigns().then(({ designs: ds, dbReady: ok }) => {
      setDesigns(ds);
      setDbReady(ok);
      const last = loadLastDesign();
      setDesignId(ds.find((x) => x.id === last)?.id || ds[0].id);
    });
  }, []);

  const design = designs.find((x) => x.id === designId) || designs[0];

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
  const sample = items[0]?.product || SAMPLE_PRODUCT;
  // Muharrirda eski narxni joylashtirish uchun namuna chegirmali bo'lsin
  const editSample = sample.oldPrice ? sample : { ...sample, oldPrice: Math.round((sample.price * 1.15) / 100) * 100 };

  const pickDesign = (id: string) => {
    setDesignId(id);
    saveLastDesign(id);
  };

  const print = async () => {
    if (!items.length) return;
    saveLabelOffset(offset);
    printLabels(design, items, offset);
    const ids = items.map((i) => i.id);
    await supabase.from("products").update({ label_printed_at: new Date().toISOString() }).in("id", ids);
    onPrinted(ids);
  };

  // Saqlangandan keyin ro'yxatni yangilash. Baza bo'sh bo'lib, o'rnatilgan dizayn
  // tahrirlangan bo'lsa — qolgan o'rnatilganlar ham bazaga ko'chiriladi
  const afterSave = async (saved: LabelDesign, replacedId?: string) => {
    let list = designs.filter((x) => x.id !== replacedId);
    if (designs.every((x) => x.id.startsWith("builtin-"))) {
      const rest = await Promise.all(list.filter((x) => x.id.startsWith("builtin-")).map((x, i) => saveLabelDesign({ ...x, sort_order: i + 2 })));
      list = rest;
    }
    const next = [...list.filter((x) => x.id !== saved.id), saved];
    setDesigns(next);
    pickDesign(saved.id);
    setEditing(null);
  };

  const newDesign = () =>
    setEditing({
      id: "new-" + newElId(),
      name: "Yangi dizayn",
      width_mm: design.width_mm,
      height_mm: design.height_mm,
      sort_order: designs.length + 1,
      elements: [
        { id: newElId(), field: "name", x: 2, y: 2, w: design.width_mm - 4, h: 7, size: 5, bold: true, align: "center" },
        { id: newElId(), field: "price", x: design.width_mm * 0.35, y: design.height_mm - 13, w: design.width_mm * 0.65 - 2, h: 11, size: 10, bold: true, align: "right", won: true },
      ],
    });

  const ppm = Math.min(270 / design.width_mm, 160 / design.height_mm, 7);

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-3" onClick={editing ? undefined : onClose}>
      <div className={`bg-white rounded-3xl shadow-2xl w-full ${editing ? "max-w-6xl" : "max-w-4xl"} max-h-[94vh] flex flex-col`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
          <h2 className="text-xl font-bold">{editing ? `✏️ Yorliq dizayni — ${editing.name}` : `🏷 Narx yorlig'i — ${products.length} ta mahsulot`}</h2>
          {!editing && (
            <button onClick={onClose} className="w-10 h-10 rounded-xl bg-gray-100">
              ✕
            </button>
          )}
        </div>

        {editing ? (
          <LabelEditor
            key={editing.id}
            initial={editing}
            product={editSample}
            dbReady={dbReady}
            onCancel={() => setEditing(null)}
            onSave={async (d) => {
              const saved = await saveLabelDesign(d);
              await afterSave(saved, d.id);
            }}
            onSaveAsNew={async (d) => {
              const saved = await saveLabelDesign({ ...d, id: "new-" + newElId(), sort_order: designs.length + 1 });
              await afterSave(saved);
            }}
            onDelete={async () => {
              await deleteLabelDesign(editing.id);
              const next = designs.filter((x) => x.id !== editing.id);
              setDesigns(next.length ? next : BUILTIN_DESIGNS);
              pickDesign((next[0] || BUILTIN_DESIGNS[0]).id);
              setEditing(null);
            }}
          />
        ) : (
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
                          <button onClick={() => setQty({ ...qty, [p.id]: Math.max(0, (qty[p.id] || 0) - 1) })} className="w-8 h-8 rounded-lg bg-gray-100">
                            −
                          </button>
                          <span className="w-8 text-center font-bold">{qty[p.id] || 0}</span>
                          <button onClick={() => setQty({ ...qty, [p.id]: (qty[p.id] || 0) + 1 })} className="w-8 h-8 rounded-lg bg-gray-100">
                            +
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-4">
              <label className="block text-sm">
                Dizayn
                <select value={design.id} onChange={(e) => pickDesign(e.target.value)} className="w-full h-11 border-2 rounded-xl px-2 mt-1 bg-white">
                  {designs.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.width_mm}×{t.height_mm})
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => setEditing(design)} className="h-11 rounded-xl bg-blue-50 text-blue-700 font-semibold">
                  ✏️ O&apos;zgartirish
                </button>
                <button onClick={newDesign} className="h-11 rounded-xl bg-gray-100 font-semibold">
                  + Yangi dizayn
                </button>
              </div>
              <div>
                <div className="text-sm text-gray-500 mb-1">Ko&apos;rinishi</div>
                <div className="rounded-xl p-3 flex justify-center" style={{ background: "#e5e7eb" }}>
                  <LabelPreview design={design} product={sample} ppm={ppm} />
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
                <p className="text-xs text-gray-400 mt-1">Hamma yorliq birdaniga bir tomonga siljib chiqsa, shu yerdan suring — eslab qolinadi.</p>
              </details>
              <p className="text-xs text-gray-400">
                Printer: <b>BIXOLON SRP-770II</b>, qog&apos;oz: <b>{design.width_mm}×{design.height_mm} mm</b>, chetlar: yo&apos;q.
              </p>
              <button onClick={print} disabled={!total} className="w-full h-14 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold">
                🖨 Chop etish ({total} ta)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
