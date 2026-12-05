"use client";

import Link from "next/link";
import AdminNotificationBell from "@/components/AdminNotificationBell";
import { useStaff } from "@/components/StaffGate";
import { pathPermission } from "@/lib/staff";
import DesktopStartChoice from "@/components/DesktopStartChoice";

export default function AdminPage() {
  const { staff, can, logout } = useStaff();
  const handleLogout = () => logout();

  const menuItems = [
    { href: "/admin/pos", icon: "🧾", label: "Kassa (POS)", desc: "Do'kondagi kassa: skaner, to'lov, qarz, bonus" },
    { href: "/admin/pos-ads", icon: "📺", label: "Kassa reklamalari", desc: "Mijoz ekranidagi GIF/rasm/video reklamalar" },
    { href: "/admin/manager", icon: "📋", label: "Menejer", desc: "Mahsulotlar jadvali, kirim, ombor, narx yorlig'i" },
    { href: "/admin/manager/reports", icon: "📈", label: "Kassa hisoboti", desc: "Do'kon savdosi, foyda, eng ko'p sotilganlar, smenalar" },
    { href: "/admin/products", icon: "🔍", label: "Mahsulotlar", desc: "Qidirish, tahrirlash, o'chirish" },
    { href: "/admin/products/new", icon: "➕", label: "Mahsulot qo'shish", desc: "Yangi mahsulot qo'shish" },
    { href: "/admin/products/import", icon: "📥", label: "Excel import", desc: "Excel fayldan ommaviy mahsulot qo'shish" },
    { href: "/admin/categories", icon: "🗂️", label: "Kategoriyalar", desc: "Kategoriyalarni boshqarish" },
    { href: "/admin/orders", icon: "📦", label: "Buyurtmalar", desc: "Kelgan buyurtmalarni ko'rish" },
    { href: "/admin/reports", icon: "📊", label: "Onlayn hisobot", desc: "Sayt buyurtmalari va mijozlar statistikasi" },
    { href: "/admin/customers", icon: "👥", label: "Mijozlar", desc: "Ro'yxatdan o'tgan mijozlar ro'yhati" },
    { href: "/admin/banners", icon: "🖼️", label: "Bannerlar", desc: "Bosh sahifa bannerlari" },
    { href: "/admin/announcement", icon: "📢", label: "E'lon oynasi", desc: "Mijozlarga ko'rsatiladigan e'lon" },
    { href: "/admin/push", icon: "📣", label: "Push xabar", desc: "Mijozlar ilovasiga push bildirishnoma yuborish" },
    { href: "/admin/staff", icon: "🔐", label: "Xodimlar", desc: "Login, parol va huquqlarni boshqarish" },
  ].filter((item) => can(pathPermission(item.href)));

  return (
    <main className="min-h-screen bg-green-50 p-6 md:p-10">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center gap-4 mb-8 justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-green-600 to-green-700 shadow-lg flex items-center justify-center overflow-hidden p-1.5 flex-shrink-0">
              <img src="/icons/icon-512.png" alt="Mega Halal Admin" className="w-full h-full object-cover rounded-xl" />
            </div>
            <div className="min-w-0">
              <h1 className="text-3xl font-bold text-black mb-1 truncate">Mega Halal Admin</h1>
              <p className="text-gray-500">
                {staff?.name} · {staff?.is_owner ? "ega" : "xodim"}
              </p>
            </div>
          </div>
          <AdminNotificationBell />
        </div>

        <DesktopStartChoice />
        <div className="grid grid-cols-2 gap-4">
          {menuItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="bg-white border border-green-100 rounded-2xl p-5 shadow hover:shadow-md transition"
            >
              <div className="text-3xl mb-2">{item.icon}</div>
              <div className="font-bold text-black">{item.label}</div>
              <div className="text-xs text-gray-500 mt-1">{item.desc}</div>
            </Link>
          ))}
        </div>

        <div className="mt-10 text-center">
          <button onClick={handleLogout} className="text-gray-400 text-sm underline">
            🚪 Chiqish
          </button>
        </div>
      </div>
    </main>
  );
}