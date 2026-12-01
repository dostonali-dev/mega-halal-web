"use client";

import Link from "next/link";

// Menejer bo'limi — 투게더 menejer dasturining bizga kerakli qismi
const TILES = [
  { href: "/admin/manager/products", icon: "📋", title: "Mahsulotlar jadvali", desc: "Narx, kelgan narx, foyda %, qoldiq — jadvalda tez tahrirlash" },
  {
    href: "/admin/manager/products?status=changed",
    icon: "🏷",
    title: "Narx yorlig'i",
    desc: "Narxi o'zgargan mahsulotlarga yangi yorliq chiqarish",
  },
  { href: "/admin/manager/suppliers", icon: "🏢", title: "Firmalar", desc: "Yetkazib beruvchilar, kodi, telefoni, mahsulotlari" },
  { href: "/admin/manager/purchases", icon: "📥", title: "Kirim (매입전표)", desc: "Firmadan kelgan tovarni qabul qilish — qoldiq va kelgan narx yangilanadi" },
  { href: "/admin/manager/stock", icon: "📦", title: "Ombor", desc: "Inventarizatsiya, hisobdan chiqarish, qoldiq harakatlari tarixi" },
];
const SOON = [{ icon: "📊", title: "Hisobotlar", desc: "Kunlik/oylik savdo, eng ko'p/kam sotilgan, foyda" }];

export default function ManagerHome() {
  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900 p-4 md:p-8">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center gap-3 mb-6">
          <Link href="/admin" className="w-10 h-10 rounded-xl bg-white border flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-2xl font-bold">Menejer</h1>
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          {TILES.map((t) => (
            <Link key={t.href} href={t.href} className="bg-white rounded-2xl border p-5 shadow-sm hover:shadow-md transition">
              <div className="text-3xl">{t.icon}</div>
              <div className="font-bold mt-2">{t.title}</div>
              <div className="text-sm text-gray-500 mt-1">{t.desc}</div>
            </Link>
          ))}
        </div>
        <h2 className="text-sm font-semibold text-gray-500 mt-8 mb-3">Tez orada</h2>
        <div className="grid sm:grid-cols-3 gap-4 opacity-60">
          {SOON.map((t) => (
            <div key={t.title} className="bg-white rounded-2xl border p-5">
              <div className="text-3xl">{t.icon}</div>
              <div className="font-bold mt-2">{t.title}</div>
              <div className="text-sm text-gray-500 mt-1">{t.desc}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
