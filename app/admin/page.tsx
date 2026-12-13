"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import AdminNotificationBell from "@/components/AdminNotificationBell";
import { useStaff } from "@/components/StaffGate";
import { pathPermission } from "@/lib/staff";
import { supabase } from "@/lib/supabase";
import Icon, { IconName } from "./AdminIcons";
import SalesHero from "./SalesHero";

// Admin ilovasining bosh sahifasi — yorug' binafsha (lavanda) dizayn.
// Tepada: kim kirgani; keyin 3 kunlik jonli savdo grafigi; pastda bo'limlar.
// Bir nechta sahifasi bor bo'limlar (Mahsulotlar, Reklama, Hisobotlar)
// pastdan chiqadigan oynada (sheet) ochiladi.

const C = {
  bg: "#eef0fb",
  ink: "#1e1b4b",
  muted: "#8a87b5",
  card: "#ffffff",
  violet: "#6c5ce7",
  shadow: "0 10px 30px rgba(108,92,231,0.10)",
};

type Item = { href: string; icon: IconName; label: string; desc: string };
type Section = { key: string; icon: IconName; label: string; color: string; tint: string; href?: string; items?: Item[]; search?: boolean };

const SECTIONS: Section[] = [
  {
    key: "products",
    icon: "box",
    label: "Mahsulotlar",
    color: "#6c5ce7",
    tint: "#efecff",
    search: true,
    items: [
      { href: "/admin/products", icon: "list", label: "Mahsulotlar", desc: "Qidirish, tahrirlash, o'chirish" },
      { href: "/admin/categories", icon: "tag", label: "Kategoriyalar", desc: "Kategoriyalarni boshqarish" },
      { href: "/admin/products/new", icon: "plus", label: "Mahsulot qo'shish", desc: "Yangi mahsulot" },
      { href: "/admin/products/import", icon: "upload", label: "Excel import", desc: "Excel fayldan ommaviy qo'shish" },
    ],
  },
  { key: "orders", icon: "bag", label: "Buyurtmalar", color: "#f59e0b", tint: "#fff4e0", href: "/admin/orders" },
  { key: "pos", icon: "receipt", label: "Kassa", color: "#10b981", tint: "#e3f8f0", href: "/admin/pos" },
  { key: "manager", icon: "clipboard", label: "Menejer", color: "#3b82f6", tint: "#e6efff", href: "/admin/manager" },
  { key: "customers", icon: "users", label: "Mijozlar", color: "#ec4899", tint: "#fde8f3", href: "/admin/customers" },
  {
    key: "ads",
    icon: "megaphone",
    label: "Reklama",
    color: "#f97316",
    tint: "#ffede2",
    items: [
      { href: "/admin/announcement", icon: "message", label: "E'lon oynasi", desc: "Mijozlarga ko'rsatiladigan e'lon" },
      { href: "/admin/push", icon: "bell", label: "Push xabar", desc: "Mijozlar ilovasiga bildirishnoma" },
      { href: "/admin/banners", icon: "image", label: "Bannerlar", desc: "Bosh sahifa bannerlari" },
      { href: "/admin/pos-ads", icon: "monitor", label: "Kassa reklamalari", desc: "Mijoz ekranidagi GIF/rasm/video" },
    ],
  },
  {
    key: "reports",
    icon: "chart",
    label: "Hisobotlar",
    color: "#14b8a6",
    tint: "#e0f7f4",
    items: [
      { href: "/admin/manager/reports", icon: "trend", label: "Kassa hisoboti", desc: "Do'kon savdosi, foyda, smenalar" },
      { href: "/admin/reports", icon: "globe", label: "Onlayn hisobot", desc: "Sayt buyurtmalari va mijozlar" },
    ],
  },
  { key: "staff", icon: "key", label: "Xodimlar", color: "#64748b", tint: "#eef1f5", href: "/admin/staff" },
];

const DONE_STATUSES = ["❌ Bekor qilindi", "📦 Jo'natildi", "✅ To'lov tasdiqlandi", "✅ To'landi"];

type Order = { id: number; customer_name: string | null; total: number | null; status: string | null; created_at: string };

function greeting() {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Seoul", hour: "numeric", hourCycle: "h23" }));
  if (h < 5) return "Xayrli tun";
  if (h < 11) return "Xayrli tong";
  if (h < 18) return "Xayrli kun";
  return "Xayrli kech";
}

function timeAgo(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "hozirgina";
  if (m < 60) return `${m} daqiqa oldin`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} soat oldin`;
  return new Date(iso).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric" });
}

export default function AdminPage() {
  const router = useRouter();
  const { staff, can, logout } = useStaff();
  const [sheet, setSheet] = useState<Section | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [q, setQ] = useState("");

  const canOrders = can("orders");
  const canReports = can("reports");

  useEffect(() => {
    if (!canOrders) return;
    const load = () =>
      supabase
        .from("orders")
        .select("id, customer_name, total, status, created_at")
        .order("id", { ascending: false })
        .limit(30)
        .then(({ data }) => Array.isArray(data) && setOrders(data as Order[]));
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [canOrders]);

  const newOrders = orders.filter((o) => !DONE_STATUSES.includes(o.status || "")).length;

  // Faqat xodimga ruxsat berilgan bo'limlar va sahifalar
  const sections = SECTIONS.map((s) => (s.items ? { ...s, items: s.items.filter((i) => can(pathPermission(i.href))) } : s)).filter((s) =>
    s.items ? s.items.length > 0 : can(pathPermission(s.href!))
  );

  const openSection = (s: Section) => {
    if (s.href) router.push(s.href);
    else {
      setQ("");
      setSheet(s);
    }
  };

  // Mahsulot qidiruvi: mahsulotlar sahifasi qidiruv so'zini sessionStorage'dan oladi
  const searchProducts = () => {
    try {
      const key = "admin_products_filters";
      const prev = JSON.parse(sessionStorage.getItem(key) || "{}");
      sessionStorage.setItem(key, JSON.stringify({ ...prev, adminSearch: q.trim() }));
    } catch {}
    router.push("/admin/products");
  };

  const initials = (staff?.name || "?").trim().slice(0, 1).toUpperCase();

  return (
    <div className="mega-lav min-h-screen pb-16" style={{ background: C.bg, color: C.ink }}>
      <div className="max-w-xl mx-auto px-5 pt-5">
        {/* Sarlavha */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white" style={{ background: "linear-gradient(145deg,#8b7cf6,#5a49d6)", boxShadow: "0 6px 16px rgba(108,92,231,0.35)" }}>
              <Icon name="shield" size={20} />
            </div>
            <span className="text-lg font-extrabold tracking-tight" style={{ color: C.ink }}>
              Mega admin
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {can("quick_add") && (
              <Link
                href="/admin/quick-add"
                aria-label="Tez mahsulot qo'shish"
                title="Tez mahsulot qo'shish"
                className="w-11 h-11 rounded-full flex items-center justify-center active:scale-95 transition"
                style={{ background: "linear-gradient(145deg,#8b7cf6,#5a49d6)", color: "#fff", boxShadow: "0 8px 20px rgba(108,92,231,0.35)" }}
              >
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </Link>
            )}
            <AdminNotificationBell light />
          </div>
        </div>

        {/* Kim kirgan */}
        <div className="mt-4 flex items-center gap-3 rounded-[22px] p-3 pr-4" style={{ background: C.card, boxShadow: C.shadow }}>
          <div className="w-11 h-11 rounded-full flex items-center justify-center font-extrabold text-lg shrink-0" style={{ background: "#efecff", color: C.violet }}>
            {initials}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs" style={{ color: C.muted }}>
              {greeting()} 👋
            </div>
            <div className="font-bold truncate" style={{ color: C.ink }}>
              {staff?.name || "—"}
            </div>
          </div>
          <span className="text-xs font-bold px-2.5 py-1 rounded-full shrink-0" style={staff?.is_owner || staff?.title ? { background: "#efecff", color: C.violet } : { background: "#e3f8f0", color: "#059669" }}>
            {staff?.title || (staff?.is_owner ? "Ega" : "Xodim")}
          </span>
        </div>

        {/* 3 kunlik savdo */}
        {canReports && (
          <div className="mt-5">
            <SalesHero />
          </div>
        )}

        {/* Bo'limlar */}
        <div className="mt-6 flex items-center justify-between">
          <h2 className="font-extrabold text-base" style={{ color: C.ink }}>
            Bo&apos;limlar
          </h2>
        </div>
        <div className="mt-3 grid grid-cols-4 gap-3">
          {sections.map((s) => (
            <button
              key={s.key}
              onClick={() => openSection(s)}
              className="relative rounded-[20px] pt-3.5 pb-2.5 px-1 flex flex-col items-center gap-2 active:scale-95 transition"
              style={{ background: C.card, boxShadow: C.shadow }}
            >
              <span className="w-11 h-11 rounded-2xl flex items-center justify-center" style={{ background: s.tint, color: s.color }}>
                <Icon name={s.icon} size={22} />
              </span>
              <span className="text-[11.5px] font-bold leading-tight text-center" style={{ color: C.ink }}>
                {s.label}
              </span>
              {s.key === "orders" && newOrders > 0 && (
                <span className="absolute top-1.5 right-1.5 min-w-5 h-5 px-1 rounded-full text-[11px] font-bold flex items-center justify-center" style={{ background: "#ef4444", color: "#fff" }}>
                  {newOrders}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* So'nggi buyurtmalar */}
        {canOrders && orders.length > 0 && (
          <div className="mt-6">
            <div className="flex items-center justify-between">
              <h2 className="font-extrabold text-base" style={{ color: C.ink }}>
                So&apos;nggi buyurtmalar
              </h2>
              <Link href="/admin/orders" className="text-sm font-bold" style={{ color: C.violet }}>
                Hammasi
              </Link>
            </div>
            <div className="mt-3 rounded-[22px] overflow-hidden" style={{ background: C.card, boxShadow: C.shadow }}>
              {orders.slice(0, 4).map((o, i) => {
                const isNew = !DONE_STATUSES.includes(o.status || "");
                return (
                  <Link key={o.id} href="/admin/orders" className="flex items-center gap-3 px-4 py-3" style={{ borderTop: i ? "1px solid #f0effa" : undefined }}>
                    <span className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0" style={{ background: isNew ? "#fff4e0" : "#f3f2fb", color: isNew ? "#f59e0b" : C.muted }}>
                      <Icon name="bag" size={19} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-bold text-sm truncate" style={{ color: C.ink }}>
                        №{o.id} · {o.customer_name || "Mijoz"}
                      </span>
                      <span className="block text-xs truncate" style={{ color: C.muted }}>
                        {timeAgo(o.created_at)} · {o.status || "Yangi"}
                      </span>
                    </span>
                    <span className="font-extrabold text-sm tabular-nums shrink-0" style={{ color: C.ink }}>
                      {(o.total || 0).toLocaleString("en-US")}₩
                    </span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-10 flex justify-center">
          <button onClick={() => logout()} className="flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-full" style={{ color: C.muted, background: "rgba(255,255,255,0.6)" }}>
            <Icon name="logout" size={16} /> Chiqish
          </button>
        </div>
      </div>

      {/* Pastdan chiqadigan oyna (bo'lim ichidagi sahifalar) */}
      {sheet && (
        <div className="fixed inset-0 z-50 flex items-end justify-center" onClick={() => setSheet(null)}>
          <div className="absolute inset-0" style={{ background: "rgba(30,27,75,0.35)" }} />
          <div
            className="relative w-full max-w-xl rounded-t-[30px] px-5 pt-3"
            style={{ background: C.bg, paddingBottom: "calc(24px + env(safe-area-inset-bottom, 0px))", boxShadow: "0 -10px 40px rgba(30,27,75,0.2)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto w-12 h-1.5 rounded-full mb-4" style={{ background: "#cfcbef" }} />
            <div className="flex items-center gap-3 mb-4">
              <span className="w-10 h-10 rounded-2xl flex items-center justify-center" style={{ background: sheet.tint, color: sheet.color }}>
                <Icon name={sheet.icon} size={20} />
              </span>
              <h3 className="text-lg font-extrabold flex-1" style={{ color: C.ink }}>
                {sheet.label}
              </h3>
              <button onClick={() => setSheet(null)} className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "#fff", color: C.muted }} aria-label="Yopish">
                <Icon name="close" size={18} />
              </button>
            </div>

            {sheet.search && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  searchProducts();
                }}
                className="mb-4 flex items-center gap-2 rounded-2xl pl-4 pr-1.5 h-14"
                style={{ background: C.card, boxShadow: C.shadow }}
              >
                <span style={{ color: C.muted }}>
                  <Icon name="search" size={20} />
                </span>
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mahsulot nomi yoki shtrix-kod…" className="flex-1 min-w-0 h-full bg-transparent outline-none text-base" style={{ background: "transparent" }} />
                <button type="submit" className="h-11 px-4 rounded-xl font-bold text-sm" style={{ background: C.violet, color: "#fff" }}>
                  Qidirish
                </button>
              </form>
            )}

            <div className="rounded-[22px] overflow-hidden" style={{ background: C.card, boxShadow: C.shadow }}>
              {sheet.items!.map((it, i) => (
                <Link key={it.href} href={it.href} className="flex items-center gap-3 px-4 py-3.5 active:bg-[#f6f5fe]" style={{ borderTop: i ? "1px solid #f0effa" : undefined }}>
                  <span className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0" style={{ background: sheet.tint, color: sheet.color }}>
                    <Icon name={it.icon} size={19} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold" style={{ color: C.ink }}>
                      {it.label}
                    </span>
                    <span className="block text-xs truncate" style={{ color: C.muted }}>
                      {it.desc}
                    </span>
                  </span>
                  <span style={{ color: "#c4c1e6" }}>
                    <Icon name="chevron" size={18} />
                  </span>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
