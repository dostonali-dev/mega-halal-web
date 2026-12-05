"use client";

import { useMemo, useState } from "react";
import { MProduct } from "@/lib/manager";
import { Report, won } from "./types";

// Tanlangan davr bo'yicha mahsulotlar ro'yxati: firma/katalog filtri,
// ustun sarlavhasini bosganda tartiblanadi (birinchi bosish — ko'pidan, yana bosish — ozidan).

type Key = "name" | "qty" | "checks" | "revenue" | "profit";
type View = "product" | "supplier" | "category";
type Row = {
  key: string;
  name: string;
  qty: number;
  checks: number | null;
  revenue: number;
  profit: number | null;
  category: string;
  supplier: string;
  stock: number | null;
};

export default function SalesTab({
  rep,
  products,
  from,
  to,
  loading,
}: {
  rep: Report | null;
  products: MProduct[];
  from: string;
  to: string;
  loading: boolean;
}) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [sup, setSup] = useState("");
  const [sort, setSort] = useState<{ k: Key; desc: boolean }>({
    k: "qty",
    desc: true,
  });
  const [unsold, setUnsold] = useState(false);
  const [view, setView] = useState<View>("product");
  const [limit, setLimit] = useState(200);
  const byId = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const rows: Row[] = useMemo(() => {
    if (!rep) return [];
    if (view !== "product") {
      const g = view === "supplier" ? rep.by_supplier : rep.by_category;
      if (g)
        return g.map((r) => ({
          key: r.name,
          name: r.name,
          qty: Number(r.qty),
          checks: Number(r.checks),
          revenue: Number(r.revenue),
          profit: r.cost != null ? Number(r.revenue) - Number(r.cost) : null,
          category: "",
          supplier: "",
          stock: null,
        }));
      // SQL yangilanmagan bo'lsa — mahsulotlardan yig'amiz (객수siz)
      const m = new Map<string, Row>();
      rep.products.forEach((r) => {
        const p = r.id != null ? byId.get(r.id) : undefined;
        const k =
          (view === "supplier" ? p?.supplier : p?.category) ||
          (p
            ? view === "supplier"
              ? "Firmasiz"
              : "Katalogsiz"
            : "Erkin narxli");
        const o = m.get(k) || {
          key: k,
          name: k,
          qty: 0,
          checks: null,
          revenue: 0,
          profit: 0,
          category: "",
          supplier: "",
          stock: null,
        };
        o.qty += Number(r.qty);
        o.revenue += Number(r.revenue);
        o.profit =
          o.profit == null || r.cost == null
            ? null
            : o.profit + Number(r.revenue) - Number(r.cost);
        m.set(k, o);
      });
      return [...m.values()];
    }
    if (unsold) {
      const sold = new Set(rep.products.map((p) => p.id));
      return products
        .filter((p) => !sold.has(p.id) && Number(p.stock) > 0)
        .map((p) => ({
          key: String(p.id),
          name: p.name,
          qty: 0,
          checks: 0,
          revenue: 0,
          profit: null,
          category: p.category || "",
          supplier: p.supplier || "",
          stock: Number(p.stock),
        }));
    }
    return rep.products.map((r) => {
      const p = r.id != null ? byId.get(r.id) : undefined;
      return {
        key: `${r.id}-${r.name}`,
        name: r.name,
        qty: Number(r.qty),
        checks: r.checks != null ? Number(r.checks) : null,
        revenue: Number(r.revenue),
        profit: r.cost != null ? Number(r.revenue) - Number(r.cost) : null,
        category: p?.category || "",
        supplier: p?.supplier || "",
        stock: p ? Number(p.stock) : null,
      };
    });
  }, [rep, products, byId, unsold, view]);

  const cats = useMemo(
    () =>
      [
        ...new Set(products.map((p) => p.category).filter(Boolean) as string[]),
      ].sort(),
    [products],
  );
  const sups = useMemo(
    () =>
      [
        ...new Set(products.map((p) => p.supplier).filter(Boolean) as string[]),
      ].sort(),
    [products],
  );

  // Firma/Katalog ko'rinishida yuqoridagi qidiruv katagi — erkin yozish
  // o'rniga, shu davrdagi hisobotda chiqqan nomlar ro'yxatidan birini
  // tanlab qo'yish mumkin (telefonda yozishning o'rniga tanlash qulayroq).
  const nameOptions = useMemo(
    () =>
      view === "product"
        ? []
        : [...new Set(rows.map((r) => r.name))].sort((a, b) =>
            a.localeCompare(b, "uz"),
          ),
    [rows, view],
  );

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = useMemo(() => {
    const grouped = view !== "product";
    const list = rows.filter(
      (r) =>
        (grouped ||
          ((!cat || r.category === cat) && (!sup || r.supplier === sup))) &&
        words.every((w) => r.name.toLowerCase().includes(w)),
    );
    const dir = sort.desc ? -1 : 1;
    const val = (r: Row) =>
      sort.k === "profit"
        ? (r.profit ?? -1e15)
        : sort.k === "qty"
          ? r.qty
          : sort.k === "checks"
            ? (r.checks ?? -1)
            : r.revenue;
    if (sort.k === "name")
      return list.sort(
        (x, y) => (sort.desc ? -1 : 1) * x.name.localeCompare(y.name, "uz"),
      );
    return list.sort(
      (x, y) => dir * (val(x) - val(y)) || y.revenue - x.revenue,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, cat, sup, q, sort, view]);

  const totals = shown.reduce(
    (t, r) => ({
      qty: t.qty + r.qty,
      revenue: t.revenue + r.revenue,
      profit: t.profit + (r.profit ?? 0),
    }),
    { qty: 0, revenue: 0, profit: 0 },
  );
  const filtered = !!(((cat || sup) && view === "product") || words.length);
  const openGroup = (name: string) => {
    if (view === "supplier") setSup(name);
    else setCat(name);
    setQ("");
    setUnsold(false);
    setView("product");
  };

  const clickSort = (k: Key) =>
    setSort((s) =>
      s.k === k ? { k, desc: !s.desc } : { k, desc: k !== "name" },
    );

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(
      shown.map((r, i) => ({
        "#": i + 1,
        [view === "product"
          ? "Mahsulot"
          : view === "supplier"
            ? "Firma"
            : "Katalog"]: r.name,
        ...(view === "product"
          ? { Katalog: r.category, Firma: r.supplier }
          : {}),
        "Sotilgan soni (수량)": r.qty,
        "Chek (객수)": r.checks ?? "",
        매출: r.revenue,
        Foyda: r.profit ?? "",
      })),
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Savdo");
    XLSX.writeFile(wb, `savdo_${view}_${from}_${to}.xlsx`);
  };

  return (
    <section className="rounded-3xl bg-white border overflow-hidden">
      <div className="p-4 border-b border-gray-200 space-y-3">
        <div className="flex gap-2 flex-wrap items-center">
          <div className="flex rounded-xl bg-gray-100 p-1">
            {(
              [
                ["product", "📦 Mahsulot"],
                ["supplier", "🏭 Firma"],
                ["category", "🗂 Katalog"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                onClick={() => {
                  setView(k);
                  setQ("");
                }}
                className={`h-9 px-4 rounded-lg text-sm font-bold transition ${view === k ? "bg-blue-800 text-white shadow" : "text-gray-600"}`}
              >
                {l}
              </button>
            ))}
          </div>
          <span className="text-sm text-gray-400">
            bo&apos;yicha ko&apos;rish
          </span>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {view === "product" ? (
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="🔍 Mahsulot nomi"
              className="h-11 flex-1 min-w-[180px] rounded-xl border-2 px-3 select-text"
            />
          ) : (
            <select
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="h-11 flex-1 min-w-[180px] rounded-xl border-2 px-3"
            >
              <option value="">
                {view === "supplier"
                  ? "🏭 Barcha firmalar"
                  : "🗂 Barcha kataloglar"}
              </option>
              {nameOptions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          )}
          {view === "product" && (
            <>
              <select
                value={sup}
                onChange={(e) => setSup(e.target.value)}
                className="h-11 rounded-xl border-2 min-w-[150px]"
              >
                <option value="">🏭 Barcha firmalar</option>
                {sups.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <select
                value={cat}
                onChange={(e) => setCat(e.target.value)}
                className="h-11 rounded-xl border-2 min-w-[150px]"
              >
                <option value="">🗂 Barcha kataloglar</option>
                {cats.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </>
          )}
          {filtered && (
            <button
              onClick={() => {
                setQ("");
                setCat("");
                setSup("");
              }}
              className="h-11 px-3 rounded-xl bg-gray-100 text-sm font-semibold"
            >
              ✕ Tozalash
            </button>
          )}
          {view === "product" && (
            <button
              onClick={() => setUnsold((v) => !v)}
              className={`h-11 px-3 rounded-xl text-sm font-semibold border ${unsold ? "bg-red-600 text-white border-red-600" : "bg-white"}`}
              title="Shu davrda bir marta ham sotilmagan, lekin omborda bor mahsulotlar"
            >
              ⛔ Sotilmaganlar
            </button>
          )}
          <button
            onClick={exportExcel}
            className="h-11 px-4 rounded-xl bg-white border font-semibold"
          >
            ⬇ Excel
          </button>
        </div>
        {/* Tanlangan davr va filtr bo'yicha jami */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <Mini
            label={
              view === "product"
                ? "Mahsulot turi"
                : view === "supplier"
                  ? "Firmalar"
                  : "Kataloglar"
            }
            value={`${shown.length} ta`}
          />
          <Mini
            label="Chek soni (객수)"
            value={
              !filtered && !unsold && rep ? String(rep.summary.count) : "—"
            }
          />
          <Mini
            label="Sotilgan soni (수량)"
            value={totals.qty.toLocaleString("en-US", {
              maximumFractionDigits: 2,
            })}
          />
          <Mini label="매출 (summa)" value={won(totals.revenue)} strong />
        </div>
      </div>

      <div className="overflow-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 text-gray-600 sticky top-0">
            <tr className="border-b border-gray-200">
              <th className="px-3 py-3 text-left w-12 font-semibold">#</th>
              <Th sort={sort} onSort={clickSort} k="name">
                {view === "product"
                  ? "Mahsulot nomi"
                  : view === "supplier"
                    ? "Firma"
                    : "Katalog"}
              </Th>
              <Th sort={sort} onSort={clickSort} k="qty" right>
                Soni <span className="font-normal opacity-60">수량</span>
              </Th>
              <Th sort={sort} onSort={clickSort} k="checks" right>
                Chek <span className="font-normal opacity-60">객수</span>
              </Th>
              <Th sort={sort} onSort={clickSort} k="revenue" right>
                매출
              </Th>
              <Th sort={sort} onSort={clickSort} k="profit" right>
                Foyda
              </Th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((r, i) => (
              <tr
                key={r.key}
                onClick={
                  view !== "product" ? () => openGroup(r.name) : undefined
                }
                className={`border-b border-gray-200 hover:bg-blue-50/50 ${view !== "product" ? "cursor-pointer" : ""}`}
                title={
                  view !== "product"
                    ? "Bosing — shu guruh mahsulotlari"
                    : undefined
                }
              >
                <td className="px-3 py-2.5 text-gray-400 tabular-nums">
                  {i + 1}
                </td>
                <td className="px-3 py-2.5">
                  <div className="font-medium">
                    {r.name}
                    {view !== "product" && (
                      <span className="text-gray-300 ml-1">›</span>
                    )}
                  </div>
                  {(r.supplier || r.category) && (
                    <div className="text-xs text-gray-400">
                      {[r.supplier, r.category].filter(Boolean).join(" · ")}
                      {unsold && r.stock != null && (
                        <span> · qoldiq {r.stock}</span>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums font-bold text-base">
                  {r.qty.toLocaleString("en-US", { maximumFractionDigits: 3 })}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums text-gray-600">
                  {r.checks != null ? r.checks : "—"}
                </td>
                <td className="px-3 py-2.5 text-right tabular-nums font-semibold">
                  {r.revenue ? won(r.revenue) : "—"}
                </td>
                <td
                  className={`px-3 py-2.5 text-right tabular-nums ${r.profit == null ? "text-gray-300" : r.profit < 0 ? "text-red-600" : "text-green-700"}`}
                >
                  {r.profit != null ? won(r.profit) : "—"}
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-gray-400">
                  {loading
                    ? "Yuklanmoqda…"
                    : unsold
                      ? "Hammasi sotilgan 👍"
                      : filtered
                        ? "Filtrga mos hech narsa yo'q"
                        : "Bu davrda savdo yo'q"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {shown.length > limit && (
        <button
          onClick={() => setLimit(limit + 300)}
          className="w-full h-12 border-t border-gray-200 font-semibold text-blue-700"
        >
          Yana ko&apos;rsatish ({shown.length - limit})
        </button>
      )}
      <p className="text-xs text-gray-400 px-4 py-3 border-t border-gray-200">
        Ustun nomini bosing — tartiblanadi (yana bossangiz teskarisi). 객수 —
        nechta chekda sotilgani.
        {view !== "product" &&
          " Qatorni bossangiz — shu guruh mahsulotlari ochiladi."}{" "}
        &quot;—&quot; foyda: mahsulotning kelgan narxi yozilmagan.
      </p>
    </section>
  );
}

function Th({
  k,
  children,
  right,
  sort,
  onSort,
}: {
  k: Key;
  children: React.ReactNode;
  right?: boolean;
  sort: { k: Key; desc: boolean };
  onSort: (k: Key) => void;
}) {
  const on = sort.k === k;
  return (
    <th
      className={`px-3 py-3 font-semibold ${right ? "text-right" : "text-left"}`}
    >
      <button
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 -mx-2 transition ${on ? "bg-gray-900 text-white" : "hover:bg-gray-200"}`}
        title="Bosing — tartiblash"
      >
        {children}
        <span className={`text-[10px] ${on ? "" : "opacity-30"}`}>
          {on ? (sort.desc ? "▼" : "▲") : "▼"}
        </span>
      </button>
    </th>
  );
}

function Mini({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="rounded-xl bg-gray-50 px-3 py-2 min-w-0">
      <div className="text-[11px] text-gray-500">{label}</div>
      <div
        className={`font-black tabular-nums truncate ${strong ? "text-lg text-blue-700" : "text-lg"}`}
      >
        {value}
      </div>
    </div>
  );
}
