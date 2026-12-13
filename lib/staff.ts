// Xodimlar (admin ilova) — huquqlar va umumiy yordamchilar.
// Bu fayl client'da ham, server'da ham ishlatiladi (maxfiy narsa yo'q).

export type Staff = {
  id: string;
  username: string;
  name: string;
  is_owner: boolean;
  title?: string | null; // lavozim: Developer, Boshliq, Kassir… (bo'sh bo'lsa "Ega"/"Xodim")
  permissions: string[];
  is_active: boolean;
};

export const PERMISSIONS: { key: string; label: string; desc: string }[] = [
  { key: "pos", label: "Kassa", desc: "Sotish, tarix, chek, mijoz tanlash, qarz to'lovini qabul qilish" },
  { key: "pos_cancel", label: "Chekni bekor qilish", desc: "Tarixdan chekni bekor qilish (pulni qaytarish)" },
  { key: "quick_add", label: "Tez mahsulot qo'shish", desc: "Bosh sahifadagi ➕: faqat nomi, shtrix-kodi va narxi bilan tez qo'shish" },
  { key: "products", label: "Mahsulotlar", desc: "Mahsulot qo'shish, narx o'zgartirish, kategoriyalar, Excel import" },
  { key: "orders", label: "Onlayn buyurtmalar", desc: "Saytdan kelgan buyurtmalar, holatini o'zgartirish" },
  { key: "customers", label: "Mijozlar", desc: "Mijozlar ro'yxati, bonus berish, parolni tiklash" },
  { key: "reports", label: "Hisobotlar", desc: "Savdo hisobotlari va statistika" },
  { key: "marketing", label: "Reklama va xabarlar", desc: "Bannerlar, e'lon, push xabar, kassa reklamalari" },
];

// Qaysi sahifa qaysi huquqni talab qiladi ("" — har qanday faol xodim)
export function pathPermission(pathname: string): string {
  const p = pathname.replace(/\/+$/, "");
  if (p.startsWith("/admin/staff")) return "owner";
  if (p.startsWith("/admin/quick-add")) return "quick_add";
  if (p.startsWith("/admin/pos-ads")) return "marketing";
  if (p.startsWith("/admin/pos")) return "pos";
  if (p.startsWith("/admin/manager/reports")) return "reports";
  if (p.startsWith("/admin/products") || p.startsWith("/admin/categories") || p.startsWith("/admin/manager")) return "products";
  if (p.startsWith("/admin/orders")) return "orders";
  if (p.startsWith("/admin/customers")) return "customers";
  if (p.startsWith("/admin/reports")) return "reports";
  if (p.startsWith("/admin/banners") || p.startsWith("/admin/announcement") || p.startsWith("/admin/push")) return "marketing";
  return "";
}

export function hasPerm(staff: Pick<Staff, "is_owner" | "permissions" | "is_active"> | null | undefined, perm: string) {
  if (!staff || !staff.is_active) return false;
  if (!perm || staff.is_owner) return true;
  if (perm === "owner") return false;
  return staff.permissions.includes(perm);
}

export function normalizeUsername(u: string) {
  return u.trim().toLowerCase();
}

export function isValidUsername(u: string) {
  return /^[a-z0-9._-]{3,30}$/.test(u);
}

// Supabase Auth email/parol bilan ishlaydi — login nomi ichki "email"ga aylanadi
export function staffEmail(username: string) {
  return `${normalizeUsername(username)}@staff.megahalal.local`;
}
