"use client";

import { useEffect, useRef, useState } from "react";
import { FIELD_LABELS, LabelDesign, LabelEl, LabelField, LabelProduct, elementHtml, labelInnerHtml, newElId } from "@/lib/priceLabels";

const PX_PER_MM = 96 / 25.4;
const snap = (v: number) => Math.round(v * 2) / 2; // 0.5 mm qadam
const r1 = (v: number) => Math.round(v * 10) / 10;

// Yorliqni ekranda (chop etiladigan ko'rinishning o'zida) chizish
export function LabelPreview({ design, product, ppm, showAll = false }: { design: LabelDesign; product: LabelProduct; ppm: number; showAll?: boolean }) {
  return (
    <div className="relative overflow-hidden rounded-md shadow" style={{ width: design.width_mm * ppm, height: design.height_mm * ppm, background: "#d9f99d" }}>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: `${design.width_mm}mm`,
          height: `${design.height_mm}mm`,
          transform: `scale(${ppm / PX_PER_MM})`,
          transformOrigin: "0 0",
          fontFamily: 'Arial, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif',
          color: "#000",
        }}
        dangerouslySetInnerHTML={{ __html: labelInnerHtml(design, product, showAll) }}
      />
    </div>
  );
}

const TEXT_FIELDS: LabelField[] = ["name", "brand", "supplierCode", "barcode", "date", "text"];
const PRICE_FIELDS: LabelField[] = ["price", "oldPrice"];

function defaultsFor(field: LabelField, d: LabelDesign): Omit<LabelEl, "id" | "field"> {
  const w = Math.min(d.width_mm - 4, field === "price" ? d.width_mm * 0.6 : d.width_mm - 4);
  const base = { x: 2, y: Math.max(1, d.height_mm / 2 - 3), w, h: 6, size: 4 };
  switch (field) {
    case "price":
      return { ...base, h: 10, size: 9, bold: true, align: "right", won: true, x: d.width_mm - w - 2 };
    case "oldPrice":
      return { ...base, w: d.width_mm * 0.35, size: 4, strike: true };
    case "name":
      return { ...base, y: 2, size: 5, bold: true, align: "center" };
    case "barcodeImg":
      return { ...base, h: 8, w: Math.min(36, d.width_mm - 4) };
    case "line":
      return { ...base, h: 0.6, size: 3 };
    case "text":
      return { ...base, text: "Matn" };
    default:
      return base;
  }
}

// Yorliq dizayni muharriri: maydonlarni surish, kattalashtirish, xossalarini o'zgartirish
export default function LabelEditor({
  initial,
  product,
  dbReady,
  onSave,
  onSaveAsNew,
  onDelete,
  onCancel,
}: {
  initial: LabelDesign;
  product: LabelProduct;
  dbReady: boolean;
  onSave: (d: LabelDesign) => Promise<void>;
  onSaveAsNew: (d: LabelDesign) => Promise<void>;
  onDelete?: () => Promise<void>;
  onCancel: () => void;
}) {
  const [d, setD] = useState<LabelDesign>(() => JSON.parse(JSON.stringify(initial)));
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [boxW, setBoxW] = useState(600);
  const drag = useRef<{ id: string; mode: "move" | "resize"; sx: number; sy: number; ox: number; oy: number; ow: number; oh: number } | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ppm = Math.max(3, Math.min((boxW - 32) / d.width_mm, 340 / d.height_mm, 16));
  const selEl = d.elements.find((e) => e.id === sel) || null;

  const patchDesign = (p: Partial<LabelDesign>) => {
    setD((prev) => ({ ...prev, ...p }));
    setDirty(true);
  };
  const patchEl = (id: string, p: Partial<LabelEl>) => {
    setD((prev) => ({ ...prev, elements: prev.elements.map((e) => (e.id === id ? { ...e, ...p } : e)) }));
    setDirty(true);
  };
  const removeEl = (id: string) => {
    setD((prev) => ({ ...prev, elements: prev.elements.filter((e) => e.id !== id) }));
    setSel(null);
    setDirty(true);
  };
  const addEl = (field: LabelField) => {
    const el: LabelEl = { id: newElId(), field, ...defaultsFor(field, d) };
    setD((prev) => ({ ...prev, elements: [...prev.elements, el] }));
    setSel(el.id);
    setDirty(true);
  };

  // Klaviatura: strelkalar bilan surish (Shift — 2 mm), Delete — o'chirish
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!sel) return;
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA") return;
      const step = e.shiftKey ? 2 : 0.5;
      const map: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (map[e.key]) {
        e.preventDefault();
        setD((prev) => ({ ...prev, elements: prev.elements.map((x) => (x.id === sel ? { ...x, x: r1(x.x + map[e.key][0]), y: r1(x.y + map[e.key][1]) } : x)) }));
        setDirty(true);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeEl(sel);
      } else if (e.key === "Escape") setSel(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const startDrag = (e: React.PointerEvent, el: LabelEl, mode: "move" | "resize") => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setSel(el.id);
    drag.current = { id: el.id, mode, sx: e.clientX, sy: e.clientY, ox: el.x, oy: el.y, ow: el.w, oh: el.h };
  };
  const moveDrag = (e: React.PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const dx = (e.clientX - g.sx) / ppm;
    const dy = (e.clientY - g.sy) / ppm;
    if (g.mode === "move") {
      patchEl(g.id, {
        x: Math.min(Math.max(snap(g.ox + dx), -g.ow + 2), d.width_mm - 2),
        y: Math.min(Math.max(snap(g.oy + dy), -g.oh + 1), d.height_mm - 1),
      });
    } else {
      patchEl(g.id, { w: Math.max(2, snap(g.ow + dx)), h: Math.max(0.5, snap(g.oh + dy)) });
    }
  };
  const endDrag = () => {
    drag.current = null;
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setDirty(false);
    } catch (err) {
      alert("Saqlanmadi: " + (err as Error).message);
    }
    setBusy(false);
  };

  const isBuiltin = d.id.startsWith("builtin-") || d.id.startsWith("new-");
  const btn = (on: boolean) => `h-10 min-w-10 px-3 rounded-lg font-bold ${on ? "bg-gray-900 text-white" : "bg-gray-100"}`;

  return (
    <div className="flex-1 min-h-0 grid lg:grid-cols-[1fr_340px] gap-5 p-5 overflow-auto">
      {/* Chap: yorliq kanvasi */}
      <div ref={wrapRef} className="min-w-0 space-y-3">
        <div className="rounded-2xl p-4 flex justify-center items-center min-h-[260px]" style={{ background: "#e5e7eb" }} onPointerDown={() => setSel(null)}>
          <div className="relative" style={{ width: d.width_mm * ppm, height: d.height_mm * ppm }}>
            <LabelPreview design={d} product={product} ppm={ppm} showAll />
            {d.elements.map((el) => {
              const active = el.id === sel;
              const empty = !elementHtml(el, product, true);
              return (
                <div
                  key={el.id}
                  onPointerDown={(e) => startDrag(e, el, "move")}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  title={FIELD_LABELS[el.field]}
                  className={`absolute cursor-move touch-none ${active ? "outline outline-2 outline-blue-600 bg-blue-500/10" : "outline outline-1 outline-dashed outline-gray-500/60 hover:bg-blue-500/5"}`}
                  style={{ left: el.x * ppm, top: el.y * ppm, width: el.w * ppm, height: Math.max(el.h * ppm, 4) }}
                >
                  {empty && <span className="absolute inset-0 flex items-center justify-center text-[10px] text-gray-500 overflow-hidden whitespace-nowrap">{FIELD_LABELS[el.field]}</span>}
                  {active && (
                    <div
                      onPointerDown={(e) => startDrag(e, el, "resize")}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      className="absolute -right-2.5 -bottom-2.5 w-5 h-5 rounded-full bg-blue-600 border-2 border-white cursor-nwse-resize touch-none"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        <p className="text-xs text-gray-500">
          Maydonni bosib suring. Ko&apos;k nuqta — kattalashtirish. Kompyuterda: strelkalar bilan 0.5 mm, Shift bilan 2 mm suriladi, Delete — o&apos;chiradi. Eski narx muharrirda
          doim ko&apos;rinadi, chop etishda esa faqat chegirmadagi mahsulotda chiqadi.
        </p>

        <div className="flex flex-wrap gap-2">
          <span className="text-sm text-gray-500 self-center mr-1">+ Qo&apos;shish:</span>
          {(Object.keys(FIELD_LABELS) as LabelField[]).map((f) => (
            <button key={f} onClick={() => addEl(f)} className="h-9 px-3 rounded-lg bg-white border text-sm hover:bg-green-50">
              {FIELD_LABELS[f]}
            </button>
          ))}
        </div>
      </div>

      {/* O'ng: sozlamalar */}
      <div className="space-y-4">
        <div className="rounded-2xl border p-4 space-y-2">
          <input value={d.name} onChange={(e) => patchDesign({ name: e.target.value })} placeholder="Dizayn nomi" className="w-full h-11 border-2 rounded-xl px-3 font-semibold select-text" />
          <div className="flex items-center gap-2 text-sm">
            <span className="text-gray-500">O&apos;lcham:</span>
            <input type="number" value={d.width_mm} onChange={(e) => patchDesign({ width_mm: Math.max(10, Number(e.target.value) || 10) })} className="w-16 h-9 border rounded-lg px-2" />
            ×
            <input type="number" value={d.height_mm} onChange={(e) => patchDesign({ height_mm: Math.max(10, Number(e.target.value) || 10) })} className="w-16 h-9 border rounded-lg px-2" />
            mm
          </div>
          <div className="flex gap-2">
            {[
              [75, 37],
              [40, 23],
              [58, 40],
            ].map(([w, h]) => (
              <button key={`${w}x${h}`} onClick={() => patchDesign({ width_mm: w, height_mm: h })} className="h-8 px-2 rounded-lg bg-gray-100 text-xs">
                {w}×{h}
              </button>
            ))}
          </div>
        </div>

        {selEl ? (
          <div className="rounded-2xl border-2 border-blue-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <b>{FIELD_LABELS[selEl.field]}</b>
              <button onClick={() => removeEl(selEl.id)} className="h-9 px-3 rounded-lg bg-red-50 text-red-600 text-sm font-semibold">
                🗑 O&apos;chirish
              </button>
            </div>
            {selEl.field === "text" && (
              <input value={selEl.text || ""} onChange={(e) => patchEl(selEl.id, { text: e.target.value })} className="w-full h-10 border-2 rounded-lg px-3 select-text" placeholder="Matn" />
            )}
            {selEl.field !== "barcodeImg" && (
              <div className="flex items-center gap-2">
                <span className="text-sm text-gray-500 w-20">{selEl.field === "line" ? "Qalinlik" : "Shrift"}</span>
                <button onClick={() => patchEl(selEl.id, { size: Math.max(1, r1(selEl.size - 0.5)) })} className="w-10 h-10 rounded-lg bg-gray-100 text-lg">
                  −
                </button>
                <input type="number" step="0.5" value={selEl.size} onChange={(e) => patchEl(selEl.id, { size: Number(e.target.value) || 1 })} className="w-16 h-10 border rounded-lg px-2 text-center" />
                <button onClick={() => patchEl(selEl.id, { size: r1(selEl.size + 0.5) })} className="w-10 h-10 rounded-lg bg-gray-100 text-lg">
                  +
                </button>
                <span className="text-xs text-gray-400">mm</span>
              </div>
            )}
            {(TEXT_FIELDS.includes(selEl.field) || PRICE_FIELDS.includes(selEl.field)) && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => patchEl(selEl.id, { bold: !selEl.bold })} className={btn(!!selEl.bold)}>
                  B
                </button>
                {(["left", "center", "right"] as const).map((a) => (
                  <button key={a} onClick={() => patchEl(selEl.id, { align: a })} className={btn((selEl.align || "left") === a)} title={a}>
                    {a === "left" ? "⇤" : a === "center" ? "↔" : "⇥"}
                  </button>
                ))}
                <button onClick={() => patchEl(selEl.id, { strike: !selEl.strike })} className={btn(!!selEl.strike)}>
                  <s>S</s>
                </button>
                {PRICE_FIELDS.includes(selEl.field) && (
                  <button onClick={() => patchEl(selEl.id, { won: !selEl.won })} className={btn(!!selEl.won)}>
                    ₩
                  </button>
                )}
                {TEXT_FIELDS.includes(selEl.field) && (
                  <button onClick={() => patchEl(selEl.id, { wrap: !selEl.wrap })} className={btn(!!selEl.wrap)} title="Bir necha qatorga tushsin">
                    ↵ Qator
                  </button>
                )}
              </div>
            )}
            <div className="grid grid-cols-4 gap-2 text-xs text-gray-500">
              {(["x", "y", "w", "h"] as const).map((k) => (
                <label key={k}>
                  {k === "x" ? "Chapdan" : k === "y" ? "Tepadan" : k === "w" ? "Eni" : "Bo'yi"}
                  <input
                    type="number"
                    step="0.5"
                    value={selEl[k]}
                    onChange={(e) => patchEl(selEl.id, { [k]: Number(e.target.value) || 0 })}
                    className="w-full h-9 border rounded-lg px-1 text-center text-gray-900 text-sm"
                  />
                </label>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border p-4 text-sm text-gray-500">Yorliqdagi maydonni bosing — shu yerda uning sozlamalari chiqadi.</div>
        )}

        <div className="rounded-2xl border p-3">
          <div className="text-xs text-gray-500 mb-2">Maydonlar</div>
          <div className="flex flex-wrap gap-1.5">
            {d.elements.map((el) => (
              <button key={el.id} onClick={() => setSel(el.id)} className={`h-8 px-2 rounded-lg text-xs ${el.id === sel ? "bg-blue-600 text-white" : "bg-gray-100"}`}>
                {el.field === "text" ? `"${el.text || ""}"` : FIELD_LABELS[el.field]}
              </button>
            ))}
          </div>
        </div>

        {!dbReady && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">
            Dizaynlarni saqlash uchun <b>supabase_migration_labels.sql</b> ishga tushirilishi kerak.
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button onClick={onCancel} className="h-12 rounded-xl bg-gray-100 font-semibold">
            {dirty ? "Bekor qilish" : "Orqaga"}
          </button>
          <button
            onClick={() => run(() => onSave(d))}
            disabled={busy || !dbReady || !d.name.trim()}
            className="h-12 rounded-xl bg-green-600 disabled:bg-gray-300 text-white font-bold"
          >
            {busy ? "…" : "✓ Saqlash"}
          </button>
          {!isBuiltin && (
            <button onClick={() => run(() => onSaveAsNew({ ...d, name: d.name + " (nusxa)" }))} disabled={busy || !dbReady} className="h-11 rounded-xl bg-white border font-semibold text-sm">
              ⧉ Nusxa sifatida saqlash
            </button>
          )}
          {!isBuiltin && onDelete && (
            <button
              onClick={() => confirm(`"${d.name}" dizayni o'chirilsinmi?`) && run(onDelete)}
              disabled={busy}
              className="h-11 rounded-xl bg-red-50 text-red-600 font-semibold text-sm"
            >
              🗑 Dizaynni o&apos;chirish
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
