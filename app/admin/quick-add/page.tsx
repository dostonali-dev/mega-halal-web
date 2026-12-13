"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import BarcodeField from "@/components/BarcodeField";
import { useStaff } from "@/components/StaffGate";
import { supabase } from "@/lib/supabase";
import { cleanScan } from "@/lib/barcode";

// ⚡ Tez mahsulot qo'shish — xodimlar uchun: faqat nomi, shtrix-kodi va narxi.
// Mahsulot "Vaqtincha umumiy" kategoriyasiga tushadi (mijozlar ilovasida
// ko'rinmaydi); keyin menejer to'liq ma'lumotini (rasm, kategoriya…) to'ldiradi.

const C = { bg: "#eef0fb", ink: "#1e1b4b", muted: "#8a87b5", violet: "#6c5ce7", shadow: "0 10px 30px rgba(108,92,231,0.10)" };
const TEMP_CATEGORY = "Vaqtincha umumiy";

type Added = { id: number; name: string; price: number; code: string };
type Dup = { id: number; name: string; store_price: number | null; price: number | null };

export default function QuickAddPage() {
  const { staff } = useStaff();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [dup, setDup] = useState<Dup | null>(null);
  const [added, setAdded] = useState<Added[]>([]);
  const [toast, setToast] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  const priceNum = Number(price.replace(/[^\d]/g, "")) || 0;

  // Bu shtrix-kod bazada bormi?
  const checkCode = async (raw: string) => {
    const c = cleanScan(raw);
    setDup(null);
    if (c.length < 4) return null;
    const { data } = await supabase.from("products").select("id, name, store_price, price").eq("product_code", c).limit(1);
    const d = (data?.[0] as Dup) || null;
    setDup(d);
    return d;
  };

  const onCode = (v: string) => {
    setCode(v);
    setErr("");
    if (v.trim().length >= 8) checkCode(v);
    else setDup(null);
  };

  // "Vaqtincha umumiy" kategoriyasining bazadagi aniq nomi (yo'q bo'lsa yaratiladi)
  const tempCategory = async () => {
    const { data } = await supabase.from("categories").select("name").ilike("name", "%vaqtincha%").limit(1);
    if (data?.[0]?.name) return data[0].name as string;
    await supabase.from("categories").insert({ name: TEMP_CATEGORY });
    return TEMP_CATEGORY;
  };

  const save = async () => {
    setErr("");
    const n = name.trim();
    const c = cleanScan(code);
    if (!n) return setErr("Mahsulot nomini yozing");
    if (!priceNum) return setErr("Narxini yozing");
    setBusy(true);
    if (c && (await checkCode(c))) {
      setBusy(false);
      return setErr("Bu shtrix-kod bilan mahsulot allaqachon bor");
    }
    const category = await tempCategory();
    const { data, error } = await supabase
      .from("products")
      .insert([
        {
          name: n,
          store_price: priceNum,
          price: priceNum,
          online_price_custom: false,
          product_code: c || null,
          category,
          stock: 0,
          in_stock: true,
          description: staff?.name ? `Tez qo'shildi: ${staff.name}` : null,
        },
      ])
      .select("id")
      .single();
    setBusy(false);
    if (error) return setErr("Saqlanmadi: " + error.message);
    setAdded((a) => [{ id: data.id as number, name: n, price: priceNum, code: c }, ...a].slice(0, 20));
    setName("");
    setCode("");
    setPrice("");
    setDup(null);
    setToast(`✅ "${n}" qo'shildi`);
    setTimeout(() => setToast(""), 2500);
    if (navigator.vibrate) navigator.vibrate(60);
    setTimeout(() => nameRef.current?.focus(), 50);
  };

  const inputCls = "w-full h-14 rounded-2xl px-4 text-lg outline-none";
  const inputStyle = { background: "#fff", color: C.ink, boxShadow: C.shadow, border: "2px solid transparent" };

  return (
    <div className="mega-lav min-h-screen pb-16" style={{ background: C.bg, color: C.ink }}>
      <div className="max-w-xl mx-auto px-5 pt-5">
        <div className="flex items-center gap-3">
          <Link href="/admin" className="w-11 h-11 rounded-full flex items-center justify-center" style={{ background: "#fff", boxShadow: C.shadow }} aria-label="Orqaga">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6c5ce7" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </Link>
          <div>
            <h1 className="text-xl font-extrabold" style={{ color: C.ink }}>
              ⚡ Tez mahsulot qo&apos;shish
            </h1>
            <p className="text-sm" style={{ color: C.muted }}>
              Nomi, shtrix-kodi va narxi — bo&apos;ldi
            </p>
          </div>
        </div>

        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="block">
            <span className="block text-sm font-bold mb-1.5 px-1" style={{ color: C.muted }}>
              Mahsulot nomi
            </span>
            <input ref={nameRef} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Masalan: Coca-Cola 1.5L" className={inputCls} style={inputStyle} />
          </label>

          <div>
            <span className="block text-sm font-bold mb-1.5 px-1" style={{ color: C.muted }}>
              Shtrix-kod <span className="font-normal">(📷 tugmasi — kamera bilan)</span>
            </span>
            <BarcodeField value={code} onChange={onCode} placeholder="8801234567890" inputClassName="h-14 rounded-2xl px-4 text-lg outline-none bg-white" />
            {dup && (
              <div className="mt-2 rounded-2xl p-3 text-sm" style={{ background: "#fff4e0", color: "#92400e" }}>
                ⚠️ Bu shtrix-kod bilan mahsulot bor: <b>{dup.name}</b> — {(dup.store_price ?? dup.price ?? 0).toLocaleString("en-US")}₩
                <Link href={`/admin/products/${dup.id}`} className="ml-2 underline font-bold" style={{ color: "#92400e" }}>
                  Ochish
                </Link>
              </div>
            )}
          </div>

          <label className="block">
            <span className="block text-sm font-bold mb-1.5 px-1" style={{ color: C.muted }}>
              Narxi (taxminiy bo&apos;lsa ham bo&apos;ladi)
            </span>
            <div className="relative">
              <input
                inputMode="numeric"
                value={priceNum ? priceNum.toLocaleString("en-US") : ""}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0"
                className={inputCls + " pr-12 text-2xl font-extrabold tabular-nums"}
                style={inputStyle}
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xl font-bold" style={{ color: C.muted }}>
                ₩
              </span>
            </div>
            <div className="flex gap-2 mt-2 flex-wrap">
              {[1000, 2000, 3000, 5000, 10000].map((v) => (
                <button key={v} type="button" onClick={() => setPrice(String(v))} className="h-9 px-3 rounded-full text-sm font-bold" style={{ background: "#efecff", color: C.violet }}>
                  {v.toLocaleString("en-US")}
                </button>
              ))}
            </div>
          </label>

          {err && (
            <div className="rounded-2xl p-3 text-sm font-semibold" style={{ background: "#fde8e8", color: "#b91c1c" }}>
              {err}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full h-16 rounded-2xl text-lg font-extrabold disabled:opacity-60 active:scale-[0.99] transition"
            style={{ background: "linear-gradient(145deg,#8b7cf6,#5a49d6)", color: "#fff", boxShadow: "0 12px 28px rgba(108,92,231,0.35)" }}
          >
            {busy ? "Saqlanmoqda…" : "💾 Saqlash"}
          </button>
          <p className="text-xs text-center" style={{ color: C.muted }}>
            Mahsulot &quot;Vaqtincha umumiy&quot; kategoriyasiga tushadi — kassada darhol sotiladi, onlayn ilovada ko&apos;rinmaydi. Rasm va boshqa ma&apos;lumotlarni keyin
            menejer to&apos;ldiradi.
          </p>
        </form>

        {added.length > 0 && (
          <div className="mt-8">
            <h2 className="font-extrabold mb-3" style={{ color: C.ink }}>
              Hozir qo&apos;shilganlar ({added.length})
            </h2>
            <div className="rounded-[22px] overflow-hidden" style={{ background: "#fff", boxShadow: C.shadow }}>
              {added.map((a, i) => (
                <Link key={a.id} href={`/admin/products/${a.id}`} className="flex items-center gap-3 px-4 py-3" style={{ borderTop: i ? "1px solid #f0effa" : undefined }}>
                  <span className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0" style={{ background: "#e3f8f0", color: "#059669" }}>
                    ✓
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold truncate" style={{ color: C.ink }}>
                      {a.name}
                    </span>
                    <span className="block text-xs" style={{ color: C.muted }}>
                      {a.code || "shtrix-kodsiz"}
                    </span>
                  </span>
                  <span className="font-extrabold tabular-nums" style={{ color: C.ink }}>
                    {a.price.toLocaleString("en-US")}₩
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      {toast && (
        <div className="fixed left-1/2 -translate-x-1/2 bottom-8 px-5 py-3 rounded-2xl font-bold z-50" style={{ background: "#1e1b4b", color: "#fff", boxShadow: "0 12px 30px rgba(30,27,75,0.35)" }}>
          {toast}
        </div>
      )}
    </div>
  );
}
