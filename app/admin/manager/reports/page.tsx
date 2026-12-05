"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabase";
import { MProduct, fetchAllProducts } from "@/lib/manager";
import { BarChart, ShareBar } from "./charts";
import ShiftsReport from "./ShiftsReport";
import LiveCompare from "./LiveCompare";
import SalesTab from "./SalesTab";
import { METHOD_LABELS, Report, addDays, daysBetween, seoulDate, won } from "./types";

type Tab = "sales" | "overview" | "products" | "groups" | "shifts";
type Sort = "qty" | "revenue" | "profit" | "least" | "unsold";
const WEEKDAYS = ["", "Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];

function presets() {
  const t = seoulDate();
  const [y, m] = t.split("-").map(Number);
  const monthStart = `${y}-${String(m).padStart(2, "0")}-01`;
  const prevMonthEnd = addDays(monthStart, -1);
  const weekday = (new Date(t + "T00:00:00Z").getUTCDay() + 6) % 7; // Du = 0
  return [
    { key: "today", label: "Bugun", from: t, to: t },
    { key: "yesterday", label: "Kecha", from: addDays(t, -1), to: addDays(t, -1) },
    { key: "week", label: "Shu hafta", from: addDays(t, -weekday), to: t },
    { key: "7", label: "7 kun", from: addDays(t, -6), to: t },
    { key: "month", label: "Shu oy", from: monthStart, to: t },
    { key: "prevmonth", label: "O'tgan oy", from: prevMonthEnd.slice(0, 8) + "01", to: prevMonthEnd },
    { key: "30", label: "30 kun", from: addDays(t, -29), to: t },
  ];
}

// Kassa hisobotlari: savdo, foyda, mahsulotlar, kategoriya/firma, kun yopish (마감)
export default function ReportsPage() {
  const [tab, setTab] = useState<Tab>("sales");
  const [from, setFrom] = useState(seoulDate);
  const [to, setTo] = useState(seoulDate);
  const [rep, setRep] = useState<Report | null>(null);
  const [prev, setPrev] = useState<Report | null>(null);
  const [products, setProducts] = useState<MProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const a = from <= to ? from : to;
  const b = from <= to ? to : from;
  const days = daysBetween(a, b) + 1;

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    const pa = addDays(a, -days);
    const pb = addDays(a, -1);
    const [r1, r2] = await Promise.all([supabase.rpc("pos_report", { p_from: a, p_to: b }), supabase.rpc("pos_report", { p_from: pa, p_to: pb })]);
    if (r1.error) setErr(r1.error.message);
    setRep((r1.data as Report) || null);
    setPrev((r2.data as Report) || null);
    setLoading(false);
  }, [a, b, days]);

  useEffect(() => {
    if (tab !== "shifts") load();
  }, [load, tab]);
  useEffect(() => {
    fetchAllProducts().then(setProducts);
  }, []);

  const activePreset = presets().find((p) => p.from === a && p.to === b)?.key;

  const dateBar = (
    <div className="rounded-2xl bg-white border p-3 flex gap-2 flex-wrap items-center">
      <span className="text-sm font-bold text-gray-600 mr-1">📅 Davr:</span>
                {presets().map((p) => (
                  <button
                    key={p.key}
                    onClick={() => {
                      setFrom(p.from);
                      setTo(p.to);
                    }}
                    className={`h-9 px-3 rounded-lg text-sm font-semibold ${activePreset === p.key ? "bg-gray-900 text-white" : "bg-gray-100"}`}
                  >
                    {p.label}
                  </button>
                ))}
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-lg border-2 px-2 bg-white select-text" />
                <span className="text-gray-400">—</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-lg border-2 px-2 bg-white select-text" />
                {loading && <span className="text-sm text-gray-400">Yuklanmoqda…</span>}
    </div>
  );

  return (
    <div className="pos-shell min-h-screen bg-slate-100 text-gray-900">
      <div className="sticky top-0 z-20 bg-white border-b border-gray-200 px-4 py-3 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Link href="/admin/manager" className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-lg">
            ‹
          </Link>
          <h1 className="text-xl font-bold">Kassa hisoboti</h1>
          <div className="flex gap-1.5 flex-wrap">
            {(
              [
                ["sales", "📊 Savdo"],
                ["overview", "📈 Tahlil"],
                ["groups", "🗂 Kategoriya / firma"],
                ["shifts", "🔒 Smenalar"],
              ] as const
            ).map(([k, l]) => (
              <button key={k} onClick={() => setTab(k)} className={`h-10 px-4 rounded-xl font-semibold ${tab === k ? "bg-green-600 text-white" : "bg-gray-100"}`}>
                {l}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="p-4 max-w-7xl mx-auto space-y-4">
        {tab === "sales" && <LiveCompare />}
        {dateBar}
        {err && tab !== "shifts" && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-red-700 mb-4">
            Hisobot yuklanmadi: {err}
            <br />
            <span className="text-sm">supabase_migration_reports.sql ishga tushirilganmi?</span>
          </div>
        )}
        {tab === "sales" && <SalesTab rep={rep} products={products} from={a} to={b} loading={loading} />}
        {tab === "overview" && rep && <Overview rep={rep} prev={prev} from={a} to={b} days={days} />}
        {tab === "products" && rep && <ProductsTab rep={rep} products={products} from={a} to={b} />}
        {tab === "groups" && rep && <GroupsTab rep={rep} products={products} />}
        {tab === "shifts" && <ShiftsReport from={a} to={b} />}
      </div>
    </div>
  );
}

function Delta({ now, before }: { now: number; before: number | undefined }) {
  if (before == null || before === 0) return null;
  const p = ((now - before) / before) * 100;
  if (!isFinite(p)) return null;
  return (
    <span className={`text-xs font-semibold ${p >= 0 ? "text-green-700" : "text-red-600"}`} title="Oldingi xuddi shuncha kunga nisbatan">
      {p >= 0 ? "▲" : "▼"} {Math.abs(p).toFixed(0)}%
    </span>
  );
}

function Tile({ title, value, sub, delta }: { title: string; value: string; sub?: React.ReactNode; delta?: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-white border p-4 min-w-0">
      <div className="text-xs text-gray-500 flex items-center justify-between gap-2">
        <span>{title}</span>
        {delta}
      </div>
      <div className="text-2xl font-black mt-1 tabular-nums">{value}</div>
      {sub && <div className="text-xs text-gray-500 mt-1">{sub}</div>}
    </div>
  );
}

function Overview({ rep, prev, from, to, days }: { rep: Report; prev: Report | null; from: string; to: string; days: number }) {
  const s = rep.summary;
  const avg = s.count ? s.revenue / s.count : 0;
  const prevAvg = prev?.summary.count ? prev.summary.revenue / prev.summary.count : undefined;
  const profit = rep.items.revenue_with_cost - rep.items.cost;
  const prevProfit = prev ? prev.items.revenue_with_cost - prev.items.cost : undefined;
  const margin = rep.items.revenue_with_cost ? (profit / rep.items.revenue_with_cost) * 100 : 0;
  const coverage = rep.items.revenue_with_cost + rep.items.revenue_no_cost ? (rep.items.revenue_with_cost / (rep.items.revenue_with_cost + rep.items.revenue_no_cost)) * 100 : 100;

  // Kunlar bo'yicha (bo'sh kunlar 0 bilan); 62 kundan uzun bo'lsa — oylar bo'yicha
  const dayData = useMemo(() => {
    const map = new Map(rep.by_day.map((d) => [d.d, d]));
    if (days > 62) {
      const m = new Map<string, { sum: number; count: number }>();
      rep.by_day.forEach((d) => {
        const k = d.d.slice(0, 7);
        const c = m.get(k) || { sum: 0, count: 0 };
        m.set(k, { sum: c.sum + Number(d.sum), count: c.count + d.count });
      });
      return [...m.entries()].sort().map(([k, v]) => ({ label: k, value: v.sum, tip: `${v.count} ta chek` }));
    }
    const out = [];
    for (let i = 0; i < days; i++) {
      const d = addDays(from, i);
      const r = map.get(d);
      out.push({ label: d.slice(5).replace("-", "."), value: Number(r?.sum || 0), tip: `${r?.count || 0} ta chek` });
    }
    return out;
  }, [rep.by_day, days, from]);

  const hourData = useMemo(() => {
    const m = new Map(rep.by_hour.map((h) => [h.h, h]));
    const hs = rep.by_hour.map((h) => h.h);
    const lo = Math.min(8, ...hs);
    const hi = Math.max(22, ...hs);
    const out = [];
    for (let h = lo; h <= hi; h++) out.push({ label: String(h), value: Number(m.get(h)?.sum || 0), tip: `${m.get(h)?.count || 0} ta chek` });
    return out;
  }, [rep.by_hour]);

  const methodMax = Math.max(0, ...Object.values(rep.by_method).map((m) => Number(m.sum)));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <Tile title="Savdo" value={won(s.revenue)} delta={<Delta now={s.revenue} before={prev?.summary.revenue} />} sub={days > 1 ? `kuniga o'rtacha ${won(s.revenue / days)}` : undefined} />
        <Tile title="Cheklar" value={String(s.count)} delta={<Delta now={s.count} before={prev?.summary.count} />} sub={`${Number(rep.items.qty).toLocaleString("en-US")} dona/kg mahsulot`} />
        <Tile title="O'rtacha chek" value={won(avg)} delta={<Delta now={avg} before={prevAvg} />} />
        <Tile
          title="Taxminiy foyda"
          value={won(profit)}
          delta={<Delta now={profit} before={prevProfit} />}
          sub={
            <>
              marja {margin.toFixed(1)}%
              {coverage < 99.5 && <span className="text-amber-700"> · savdoning {coverage.toFixed(0)}% bo&apos;yicha (qolganida kelgan narx yozilmagan)</span>}
            </>
          }
        />
        <Tile title="Chegirma va bonus" value={won(s.discount + s.bonus_used)} sub={`chegirma ${won(s.discount)} · bonus ${won(s.bonus_used)}`} />
        <Tile title="Bekor qilingan" value={won(rep.cancelled.sum)} sub={`${rep.cancelled.count} ta chek`} />
      </div>

      <div className="grid lg:grid-cols-[1fr_340px] gap-4">
        <div className="rounded-2xl bg-white border p-4 min-w-0">
          <div className="font-bold mb-3">{days > 1 ? (days > 62 ? "Oylar bo'yicha savdo" : "Kunlar bo'yicha savdo") : "Soatlar bo'yicha savdo"}</div>
          <BarChart data={days > 1 ? dayData : hourData} format={won} />
        </div>
        <div className="rounded-2xl bg-white border p-4 min-w-0">
          <div className="font-bold mb-3">To&apos;lov turlari</div>
          <div className="space-y-3">
            {["cash", "card", "transfer", "debt"].map((m) => {
              const v = rep.by_method[m];
              return (
                <div key={m}>
                  <div className="flex justify-between text-sm mb-1">
                    <span>
                      {METHOD_LABELS[m]} <span className="text-gray-400">· {v?.count || 0}</span>
                    </span>
                    <b className="tabular-nums">{won(v?.sum || 0)}</b>
                  </div>
                  <ShareBar value={Number(v?.sum || 0)} max={methodMax} />
                </div>
              );
            })}
          </div>
          <div className="text-xs text-gray-500 mt-4 space-y-1">
            <div>
              Mijozli cheklar: <b>{s.with_customer}</b> / {s.count} ({s.customers} ta mijoz)
            </div>
            <div>
              Berilgan bonus: <b>{won(s.bonus_earned)}</b>
            </div>
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {days > 1 && (
          <div className="rounded-2xl bg-white border p-4 min-w-0">
            <div className="font-bold mb-3">Soatlar bo&apos;yicha (qaysi soatda gavjum)</div>
            <BarChart data={hourData} format={won} height={160} />
          </div>
        )}
        {days >= 14 && (
          <div className="rounded-2xl bg-white border p-4 min-w-0">
            <div className="font-bold mb-3">Hafta kunlari bo&apos;yicha</div>
            <BarChart
              data={[1, 2, 3, 4, 5, 6, 7].map((w) => {
                const r = rep.by_weekday.find((x) => x.w === w);
                return { label: WEEKDAYS[w], value: Number(r?.sum || 0), tip: `${r?.count || 0} ta chek` };
              })}
              format={won}
              height={160}
            />
          </div>
        )}
        <div className="rounded-2xl bg-white border p-4 min-w-0">
          <div className="font-bold mb-3">Kassirlar</div>
          <table className="w-full text-sm">
            <tbody>
              {rep.by_cashier.map((c) => (
                <tr key={c.name} className="border-b border-gray-200">
                  <td className="py-2">{c.name}</td>
                  <td className="py-2 text-right text-gray-500">{c.count} chek</td>
                  <td className="py-2 text-right font-bold tabular-nums">{won(c.sum)}</td>
                </tr>
              ))}
              {!rep.by_cashier.length && (
                <tr>
                  <td className="py-2 text-gray-400">Savdo yo&apos;q</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TopList rep={rep} />
      </div>
      <p className="text-xs text-gray-400">
        {from === to ? from : `${from} — ${to}`} · faqat do&apos;kon kassasi (sayt buyurtmalari &quot;Onlayn hisobot&quot;da). Foyda = sotuv − kelgan narx; mijoz chegirmasi va bonus
        hisobga olingan. ▲▼ — oldingi xuddi shuncha kunga nisbatan.
      </p>
    </div>
  );
}

function TopList({ rep }: { rep: Report }) {
  const top = [...rep.products].sort((x, y) => y.revenue - x.revenue).slice(0, 10);
  const max = top[0]?.revenue || 0;
  return (
    <div className="rounded-2xl bg-white border p-4 min-w-0">
      <div className="font-bold mb-3">Top-10 (summa bo&apos;yicha)</div>
      <div className="space-y-2">
        {top.map((p, i) => (
          <div key={`${p.id}-${p.name}`}>
            <div className="flex justify-between text-sm gap-2">
              <span className="truncate">
                <span className="text-gray-400 mr-1">{i + 1}.</span>
                {p.name}
              </span>
              <b className="tabular-nums whitespace-nowrap">{won(p.revenue)}</b>
            </div>
            <ShareBar value={p.revenue} max={max} />
          </div>
        ))}
        {!top.length && <div className="text-gray-400 text-sm">Savdo yo&apos;q</div>}
      </div>
    </div>
  );
}

type Row = { key: string; id: number | null; name: string; qty: number; revenue: number; profit: number | null; margin: number | null; category: string; supplier: string; stock: number | null };

function ProductsTab({ rep, products, from, to }: { rep: Report; products: MProduct[]; from: string; to: string }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [sup, setSup] = useState("");
  const [sort, setSort] = useState<Sort>("qty");
  const [limit, setLimit] = useState(200);
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const rows: Row[] = useMemo(() => {
    if (sort === "unsold") {
      const sold = new Set(rep.products.map((p) => p.id));
      return products
        .filter((p) => !sold.has(p.id) && Number(p.stock) > 0)
        .map((p) => ({ key: String(p.id), id: p.id, name: p.name, qty: 0, revenue: 0, profit: null, margin: null, category: p.category || "", supplier: p.supplier || "", stock: Number(p.stock) }))
        .sort((x, y) => (y.stock || 0) - (x.stock || 0));
    }
    const list = rep.products.map((r) => {
      const p = r.id != null ? byId.get(r.id) : undefined;
      const profit = r.cost != null ? r.revenue - r.cost : null;
      return {
        key: `${r.id}-${r.name}`,
        id: r.id,
        name: r.name,
        qty: Number(r.qty),
        revenue: Number(r.revenue),
        profit,
        margin: profit != null && r.revenue ? (profit / r.revenue) * 100 : null,
        category: p?.category || "",
        supplier: p?.supplier || "",
        stock: p ? Number(p.stock) : null,
      };
    });
    const cmp: Record<Exclude<Sort, "unsold">, (x: Row, y: Row) => number> = {
      qty: (x, y) => y.qty - x.qty,
      revenue: (x, y) => y.revenue - x.revenue,
      profit: (x, y) => (y.profit ?? -1e15) - (x.profit ?? -1e15),
      least: (x, y) => x.qty - y.qty || x.revenue - y.revenue,
    };
    return list.sort(cmp[sort]);
  }, [rep.products, products, byId, sort]);

  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter((r) => (!cat || r.category === cat) && (!sup || r.supplier === sup) && words.every((w) => r.name.toLowerCase().includes(w)));
  const cats = useMemo(() => [...new Set(products.map((p) => p.category).filter(Boolean) as string[])].sort(), [products]);
  const sups = useMemo(() => [...new Set(products.map((p) => p.supplier).filter(Boolean) as string[])].sort(), [products]);

  const exportExcel = async () => {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.json_to_sheet(
      shown.map((r, i) => ({
        "#": i + 1,
        Mahsulot: r.name,
        Kategoriya: r.category,
        Firma: r.supplier,
        Soni: r.qty,
        Summa: r.revenue,
        Foyda: r.profit ?? "",
        "Marja %": r.margin != null ? Number(r.margin.toFixed(1)) : "",
        Qoldiq: r.stock ?? "",
      }))
    );
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Mahsulotlar");
    XLSX.writeFile(wb, `savdo_${from}_${to}.xlsx`);
  };

  const totals = shown.reduce((t, r) => ({ qty: t.qty + r.qty, revenue: t.revenue + r.revenue }), { qty: 0, revenue: 0 });

  return (
    <div className="space-y-3">
      <div className="flex gap-2 flex-wrap">
        {(
          [
            ["qty", "🔥 Eng ko'p sotilgan"],
            ["revenue", "₩ Summa bo'yicha"],
            ["profit", "💰 Foyda bo'yicha"],
            ["least", "🐢 Eng kam sotilgan"],
            ["unsold", "⛔ Umuman sotilmagan"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} onClick={() => setSort(k)} className={`h-10 px-3 rounded-xl text-sm font-semibold ${sort === k ? "bg-gray-900 text-white" : "bg-white border"}`}>
            {l}
          </button>
        ))}
      </div>
      <div className="flex gap-2 flex-wrap">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Mahsulot nomi" className="h-10 flex-1 min-w-[180px] rounded-xl border-2 px-3 bg-white select-text" />
        <select value={cat} onChange={(e) => setCat(e.target.value)} className="h-10 rounded-xl border-2 bg-white">
          <option value="">Barcha kategoriyalar</option>
          {cats.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select value={sup} onChange={(e) => setSup(e.target.value)} className="h-10 rounded-xl border-2 bg-white">
          <option value="">Barcha firmalar</option>
          {sups.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <button onClick={exportExcel} className="h-10 px-4 rounded-xl bg-white border font-semibold">
          ⬇ Excel
        </button>
      </div>
      {sort === "unsold" && (
        <p className="text-sm text-gray-500">Tanlangan kunlarda bir marta ham sotilmagan, lekin omborda qoldig&apos;i bor mahsulotlar (qoldig&apos;i ko&apos;pidan boshlab).</p>
      )}
      <div className="bg-white rounded-2xl border overflow-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-amber-50 text-gray-600">
            <tr className="border-b border-gray-200">
              <th className="px-3 py-2 text-left">#</th>
              <th className="px-3 py-2 text-left">Mahsulot</th>
              <th className="px-3 py-2 text-left">Kategoriya</th>
              <th className="px-3 py-2 text-left">Firma</th>
              <th className="px-3 py-2 text-right">Soni</th>
              <th className="px-3 py-2 text-right">Summa</th>
              <th className="px-3 py-2 text-right">Foyda</th>
              <th className="px-3 py-2 text-right">Marja</th>
              <th className="px-3 py-2 text-right">Qoldiq</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, limit).map((r, i) => (
              <tr key={r.key} className="border-b border-gray-200">
                <td className="px-3 py-2 text-gray-400">{i + 1}</td>
                <td className="px-3 py-2 font-medium">{r.name}</td>
                <td className="px-3 py-2 text-gray-500">{r.category}</td>
                <td className="px-3 py-2 text-gray-500">{r.supplier}</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold">{r.qty.toLocaleString("en-US")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.revenue ? won(r.revenue) : "—"}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${r.profit != null && r.profit < 0 ? "text-red-600" : ""}`}>{r.profit != null ? won(r.profit) : "—"}</td>
                <td className={`px-3 py-2 text-right tabular-nums ${r.margin == null ? "text-gray-300" : r.margin < 10 ? "text-red-600" : r.margin < 20 ? "text-amber-600" : "text-green-700"}`}>
                  {r.margin != null ? r.margin.toFixed(1) + "%" : "—"}
                </td>
                <td className={`px-3 py-2 text-right tabular-nums ${r.stock != null && r.stock <= 0 ? "text-red-600 font-semibold" : "text-gray-500"}`}>{r.stock ?? "—"}</td>
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={9} className="p-4 text-gray-400">
                  Hech narsa topilmadi
                </td>
              </tr>
            )}
          </tbody>
          {sort !== "unsold" && shown.length > 0 && (
            <tfoot>
              <tr className="bg-gray-50 font-bold">
                <td className="px-3 py-2" colSpan={4}>
                  Jami: {shown.length} xil
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{totals.qty.toLocaleString("en-US")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{won(totals.revenue)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {shown.length > limit && (
        <button onClick={() => setLimit(limit + 300)} className="w-full h-11 rounded-xl bg-white border font-semibold">
          Yana ko&apos;rsatish ({shown.length - limit})
        </button>
      )}
      <p className="text-xs text-gray-400">&quot;—&quot; foyda — mahsulotning kelgan narxi yozilmagan. Kelgan narxni Kirim yoki Mahsulotlar jadvali orqali kiriting.</p>
    </div>
  );
}

type Group = { qty: number; revenue: number; profit: number; known: number; n: number };

function GroupTable({ title, rows, total }: { title: string; rows: [string, Group][]; total: number }) {
  return (
    <div className="rounded-2xl bg-white border p-4 min-w-0">
      <div className="font-bold mb-3">{title}</div>
      <table className="w-full text-sm">
        <thead className="text-gray-500">
          <tr className="border-b border-gray-200">
            <th className="py-2 text-left">Nomi</th>
            <th className="py-2 text-right">Summa</th>
            <th className="py-2 text-right w-16">Ulush</th>
            <th className="py-2 text-right">Foyda</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, g]) => (
            <tr key={k} className="border-b border-gray-200">
              <td className="py-2 pr-2">
                <div>{k}</div>
                <div className="mt-1">
                  <ShareBar value={g.revenue} max={rows[0]?.[1].revenue || 0} />
                </div>
              </td>
              <td className="py-2 text-right tabular-nums font-semibold whitespace-nowrap">{won(g.revenue)}</td>
              <td className="py-2 text-right tabular-nums text-gray-500">{total ? ((g.revenue / total) * 100).toFixed(1) : 0}%</td>
              <td className="py-2 text-right tabular-nums whitespace-nowrap" title={g.known < g.revenue ? "Ba'zi mahsulotlarning kelgan narxi yozilmagan" : ""}>
                {g.known ? won(g.profit) : "—"}
                {g.known > 0 && g.known < g.revenue * 0.99 && <span className="text-amber-600">*</span>}
              </td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td className="py-2 text-gray-400">Savdo yo&apos;q</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function GroupsTab({ rep, products }: { rep: Report; products: MProduct[] }) {
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const group = (key: (p: MProduct | undefined) => string) => {
    const m = new Map<string, Group>();
    rep.products.forEach((r) => {
      const k = key(r.id != null ? byId.get(r.id) : undefined) || "—";
      const g = m.get(k) || { qty: 0, revenue: 0, profit: 0, known: 0, n: 0 };
      g.qty += Number(r.qty);
      g.revenue += Number(r.revenue);
      g.n += 1;
      if (r.cost != null) {
        g.profit += r.revenue - r.cost;
        g.known += Number(r.revenue);
      }
      m.set(k, g);
    });
    return [...m.entries()].sort((x, y) => y[1].revenue - x[1].revenue);
  };
  const cats = group((p) => p?.category || (p ? "" : "Erkin narxli / o'chirilgan"));
  const sups = group((p) => p?.supplier || (p ? "Firmasiz" : "Erkin narxli / o'chirilgan"));
  const total = rep.products.reduce((s, r) => s + Number(r.revenue), 0);

  return (
    <div className="space-y-3">
      <div className="grid lg:grid-cols-2 gap-4">
        <GroupTable title="Kategoriyalar bo'yicha" rows={cats} total={total} />
        <GroupTable title="Firmalar bo'yicha" rows={sups} total={total} />
      </div>
      <p className="text-xs text-gray-400">* — guruhdagi ba&apos;zi mahsulotlarning kelgan narxi yozilmagan, foyda faqat ma&apos;lumlari bo&apos;yicha.</p>
    </div>
  );
}
