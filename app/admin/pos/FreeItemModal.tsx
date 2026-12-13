"use client";

import { useEffect, useRef, useState } from "react";
import { num } from "@/lib/pos";

// "Mahsulot" — shtrix-kodi yo'q yoki bazada yo'q tovarni narxini yozib qo'shish
export default function FreeItemModal({ onClose, onAdd }: { onClose: () => void; onAdd: (name: string, price: number, qty: number) => void }) {
  const [price, setPrice] = useState("");
  const [name, setName] = useState("");
  const [qty, setQty] = useState(1);
  const value = Number(price) || 0;
  const nameRef = useRef<HTMLInputElement>(null);

  // Ochilganda orqadagi shtrix-kod maydonidan fokusni olib qo'yamiz —
  // aks holda yozilgan raqamlar o'sha yerga tushadi
  useEffect(() => {
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, []);

  const press = (k: string) => {
    if (k === "C") return setPrice("");
    if (k === "⌫") return setPrice((p) => p.slice(0, -1));
    setPrice((p) => (p + k).replace(/^0+/, "").slice(0, 9));
  };
  const add = () => value > 0 && onAdd(name, value, qty);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Enter/Esc orqa fondagi tugmani qayta bosib yubormasligi uchun
      if (e.key === "Enter" || e.key === "Escape") e.preventDefault();
      if (e.target === nameRef.current) {
        if (e.key === "Enter") add();
        if (e.key === "Escape") onClose();
        // Tab — nomdan qaytib narxni yozishga
        if (e.key === "Tab") {
          e.preventDefault();
          nameRef.current?.blur();
        }
        return;
      }
      // Tab — narxdan keyin nomini yozishga o'tish
      if (e.key === "Tab") {
        e.preventDefault();
        nameRef.current?.focus();
        nameRef.current?.select();
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        press(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        press("⌫");
      }
      else if (e.key === "Enter") add();
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "⌫"];

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-bold">➕ Mahsulot (narxni yozing)</h2>
          <button onClick={onClose} className="w-10 h-10 rounded-xl bg-gray-100">✕</button>
        </div>
        <div className="rounded-2xl bg-gray-50 p-4 text-right">
          <div className="text-xs text-gray-500 text-left">Narxi</div>
          <div className="text-4xl font-black text-blue-700">₩{num(value)}</div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {keys.map((k) => (
            <button key={k} onClick={() => press(k)} className={`h-14 rounded-xl text-2xl font-semibold active:scale-95 ${k === "⌫" ? "bg-gray-200" : "bg-gray-100"}`}>
              {k}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-4 gap-2">
          {[1000, 2000, 5000, 10000].map((v) => (
            <button key={v} onClick={() => setPrice(String(v))} className="h-10 rounded-xl bg-emerald-50 text-emerald-800 text-sm font-semibold">
              {num(v)}
            </button>
          ))}
        </div>
        <input
          ref={nameRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nomi (ixtiyoriy, Tab) — masalan: Sabzavot"
          className="w-full h-11 rounded-xl border-2 px-3 select-text"
        />
        <div className="flex items-center gap-2">
          <span className="text-sm text-gray-500">Soni</span>
          <button onClick={() => setQty((q) => Math.max(1, q - 1))} className="w-10 h-10 rounded-xl bg-gray-100 text-xl">−</button>
          <span className="w-8 text-center font-bold">{qty}</span>
          <button onClick={() => setQty((q) => q + 1)} className="w-10 h-10 rounded-xl bg-gray-100 text-xl">+</button>
          <button onClick={add} disabled={!value} className="flex-1 h-12 rounded-xl bg-green-600 disabled:bg-gray-300 text-white text-lg font-bold">
            Qo&apos;shish
          </button>
        </div>
      </div>
    </div>
  );
}
