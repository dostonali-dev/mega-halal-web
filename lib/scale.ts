// CAS CL5500 tarozisi: mahsulotlar ro'yxati (PLU) va yorliqdagi narxli shtrix-kodni o'qish
import { supabase } from "@/lib/supabase";

export type ScaleItem = {
  id: number;
  scale: string;
  plu: number;
  name: string;
  origin: string | null;
  price: number;
  product_id: number | null;
  raw: Record<string, unknown> | null;
  is_active: boolean;
  updated_at: string;
};

export type ScaleParse = { plu: number; price: number | null; weight: number | null; scale: string | null; format: string };

// Format: har bir belgi shtrix-kodning bitta raqami.
//   raqam (0-9) — aynan shu raqam turishi kerak (masalan prefiks 2, 21, 28)
//   I — mahsulot raqami (PLU), P — narx (won), W — og'irlik (gramm), C yoki X — tekshiruv/e'tiborsiz
// Bir nechta format vergul bilan; oldiga "tarozi=" yozilsa, shu tarozi ro'yxatidan qidiriladi:
//   "sabzavot=22IIIIIPPPPPC, gosht=23IIIIIPPPPPC"
// Mega supermarket tarozilari (kassa, go'sht, sabzavot) yorlig'idagi format:
//   2 + PLU (5 raqam) + narx (6 raqam) + tekshiruv = 13 raqam, masalan 2 02002 013700 3
export const DEFAULT_SCALE_FORMAT = "2IIIIIPPPPPPC";

export function parseFormats(text: string | null | undefined) {
  return String((text || "").trim() || DEFAULT_SCALE_FORMAT)
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => {
      const m = s.match(/^([^=]+)=(.+)$/);
      return { scale: m ? m[1].trim() : null, pattern: (m ? m[2] : s).replace(/\s+/g, "").toUpperCase() };
    })
    .filter((f) => /^[0-9IPWCX]+$/.test(f.pattern) && f.pattern.includes("I"));
}

export function parseScaleCode(code: string, formats: ReturnType<typeof parseFormats>): ScaleParse | null {
  const c = code.trim();
  if (!/^\d+$/.test(c)) return null;
  for (const f of formats) {
    if (f.pattern.length !== c.length) continue;
    let ok = true;
    let I = "",
      P = "",
      W = "";
    for (let i = 0; i < c.length; i++) {
      const ch = f.pattern[i];
      if (/\d/.test(ch)) {
        if (ch !== c[i]) {
          ok = false;
          break;
        }
      } else if (ch === "I") I += c[i];
      else if (ch === "P") P += c[i];
      else if (ch === "W") W += c[i];
    }
    if (!ok || !I) continue;
    return { plu: Number(I), price: P ? Number(P) : null, weight: W ? Number(W) : null, scale: f.scale, format: f.pattern };
  }
  return null;
}

// Shtrix-koddan topilgan PLU bo'yicha tarozi mahsuloti
export function findScaleItem(items: ScaleItem[], p: ScaleParse): ScaleItem | null {
  const same = items.filter((i) => i.is_active && i.plu === p.plu);
  if (!same.length) return null;
  if (p.scale) return same.find((i) => i.scale === p.scale) || same[0];
  return same.find((i) => i.scale === "kassa") || same[0];
}

export async function fetchScaleData(): Promise<{ items: ScaleItem[]; formats: string; ready: boolean }> {
  const [it, st] = await Promise.all([
    supabase.from("scale_items").select("*").order("scale").order("plu").limit(5000),
    supabase.from("pos_settings").select("scale_formats").eq("id", 1).maybeSingle(),
  ]);
  if (it.error) return { items: [], formats: "", ready: false };
  return { items: (it.data as ScaleItem[]) || [], formats: (st.data as { scale_formats?: string } | null)?.scale_formats || "", ready: true };
}

// ——— CL-Works Excel fayli ———
export const CLWORKS_HEADERS = [
  "1.부문코드", "2.품번", "10.상품명1", "30.상품명2", "31.상품명3", "92.상품명4", "93.상품명5", "94.상품명6", "95.상품명7", "96.상품명8",
  "6.가격", "16.유효일", "76.유효일표시", "11.상품코드", "3.분류", "55.원산지", "49.보조바코드", "15.개수단위번호", "25.성분및원료",
  "17.유효시간", "77.유효시간표시", "4.상품종류", "9.등급", "80.라벨번호", "81.보조라벨번호", "13.용기", "5.단위무게", "100.고정무게",
  "14.수량", "26.정가판매사용", "91.특별가격", "8.세율번호", "12.용기번호", "24.%용기", "23.%용기한계", "85.바코드번호", "86.바코드번호2",
  "20.생산일", "18.가공일", "78.가공일표시", "19.가공시간", "79.가공시간표시", "22.요리일", "35.이력코드", "50.보너스", "70.영양성분번호",
  "39.상품명1 글씨크기", "40.상품명2 글씨크기", "41.상품명3 글씨크기", "42.상품명4 글씨크기", "43.상품명5 글씨크기", "44.상품명6 글씨크기",
  "45.상품명7 글씨크기", "46.상품명8 글씨크기", "51.개체관리플래그", "90.라벨광고", "71.Reference Dept", "69.Reference PLU", "64.Coupled Dept",
  "68.Coupled PLU", "60.# of LinkPLU", "61.Link Dept1", "65.Link PLU1", "62.Link Dept2", "66.Link PLU2", "99.Direct Ingredient", "101.PLU Picture",
  "102.Use Barcode",
];

export type ImportedRow = { plu: number; name: string; origin: string | null; price: number; raw: Record<string, unknown> };

// Fayl ichidan PLU qatorlarini o'qish (CL-Works eksporti: .xls nomli, ichi xlsx)
export async function readClworksFile(file: File): Promise<ImportedRow[]> {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  const ws = wb.Sheets["PLU"] || wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: null, raw: false });
  const out: ImportedRow[] = [];
  for (const r of rows) {
    const plu = Number(r["2.품번"]);
    const name = String(r["10.상품명1"] ?? "").trim();
    if (!plu || !name) continue;
    out.push({
      plu,
      name,
      origin: r["30.상품명2"] != null ? String(r["30.상품명2"]).trim() || null : null,
      price: Number(String(r["6.가격"] ?? "0").replace(/[^\d.]/g, "")) || 0,
      raw: Object.fromEntries(Object.entries(r).filter(([, v]) => v != null && v !== "")),
    });
  }
  return out;
}

// Bizdagi ro'yxatni CL-Works'ga qaytarish uchun fayl (asl ustunlar saqlanadi)
export async function downloadClworksFile(items: ScaleItem[], fileName: string) {
  const XLSX = await import("xlsx");
  const rows = items
    .filter((i) => i.is_active)
    .sort((a, b) => a.plu - b.plu)
    .map((i) => {
      const base: Record<string, unknown> = {};
      CLWORKS_HEADERS.forEach((h) => (base[h] = null));
      Object.assign(base, { "1.부문코드": "1", "16.유효일": "0", "55.원산지": "0", "25.성분및원료": "0" }, i.raw || {});
      base["2.품번"] = String(i.plu);
      base["11.상품코드"] = base["11.상품코드"] && base["11.상품코드"] !== "0" ? base["11.상품코드"] : String(i.plu);
      base["10.상품명1"] = i.name;
      base["30.상품명2"] = i.origin;
      base["6.가격"] = String(Math.round(Number(i.price) || 0));
      return base;
    });
  const ws = XLSX.utils.json_to_sheet(rows, { header: CLWORKS_HEADERS });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "PLU");
  XLSX.writeFile(wb, fileName, { bookType: "xlsx" });
}
