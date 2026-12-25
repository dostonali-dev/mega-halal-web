"use client";

import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

// Mahsulot sahifasidagi "📈 Sotuv" va "📦 Harakat" bo'limlari.
// Sotuv — kassa savdosi (pos_sale_items), bekor qilingan cheklarsiz.
// Harakat — omborning har bir o'zgarishi (stock_movements): sotuv, kirim, inventarizatsiya…

const V = "#6c5ce7";
const seoulDay = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const today = () => seoulDay(new Date().toISOString());
const addDays = (d: string, n: number) => {
  const x = new Date(d + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const startISO = (d: string) => new Date(d + "T00:00:00+09:00").toISOString();
const won = (n: number) => Math.round(n).toLocaleString("en-US") + "₩";
const qtyFmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 3 });
const WD = ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"];
const dayLabel = (d: string) => `${d.slice(2).replace(/-/g, ".")} ${WD[new Date(d + "T00:00:00Z").getUTCDay()]}`;

type SaleRow = { quantity: number; line_total: number; sale_id: number; pos_sales: { created_at: string; status: string } };
type Day = { d: string; qty: number; sum: number; checks: number };

async function fetchSales(productId: number, from: string, to: string) {
  const out: SaleRow[] = [];
  for (let page = 0; page < 20; page++) {
    const { data, error } = await supabase
      .from("pos_sale_items")
      .select("quantity, line_total, sale_id, pos_sales!inner(created_at, status)")
      .eq("product_id", productId)
      .neq("pos_sales.status", "cancelled")
      .gte("pos_sales.created_at", startISO(from))
      .lt("pos_sales.created_at", startISO(addDays(to, 1)))
      .range(page * 1000, page * 1000 + 999);
    if (error) throw error;
    out.push(...((data as unknown as SaleRow[]) || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function toDays(rows: SaleRow[]): Day[] {
  const m = new Map<string, Day & { ids: Set<number> }>();
  for (const r of rows) {
    const d = seoulDay(r.pos_sales.created_at);
    const o = m.get(d) || { d, qty: 0, sum: 0, checks: 0, ids: new Set<number>() };
    o.qty += Number(r.quantity) || 0;
    o.sum += Number(r.line_total) || 0;
    o.ids.add(r.sale_id);
    m.set(d, o);
  }
  return [...m.values()].map(({ ids, ...o }) => ({ ...o, checks: ids.size }));
}

// ---------------------------------------------------------------- Sotuv
export function ProductSales({ productId, stock, storePrice, costPrice }: { productId: number; stock: number | null; storePrice: number; costPrice: number | null }) {
  const [preset, setPreset] = useState<"today" | "7" | "30" | "90" | "range">("30");
  const [from, setFrom] = useState(addDays(today(), -29));
  const [to, setTo] = useState(today());
  const [days, setDays] = useState<Day[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [last30, setLast30] = useState<{ qty: number; activeDays: number } | null>(null);
  const [sinceLast, setSinceLast] = useState<number | null>(null); // oxirgi sotuvdan beri kunlar

  // Doimiy ko'rsatkichlar: so'nggi 30 kunlik o'rtacha va oxirgi sotuv
  useEffect(() => {
    (async () => {
      try {
        const rows = await fetchSales(productId, addDays(today(), -29), today());
        const ds = toDays(rows);
        setLast30({ qty: ds.reduce((s, d) => s + d.qty, 0), activeDays: ds.length });
      } catch {
        setLast30(null);
      }
      const { data } = await supabase.from("stock_movements").select("created_at").eq("product_id", productId).eq("kind", "sale").order("created_at", { ascending: false }).limit(1);
      const at = data?.[0]?.created_at as string | undefined;
      setSinceLast(at ? Math.floor((Date.now() - new Date(at).getTime()) / 86400000) : null);
    })();
  }, [productId]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setErr("");
    fetchSales(productId, from, to)
      .then((rows) => alive && setDays(toDays(rows).filter((d) => d.d >= from && d.d <= to)))
      .catch((e) => alive && setErr(e.message || String(e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [productId, from, to]);

  const pick = (p: typeof preset) => {
    setPreset(p);
    const t = today();
    const back = { today: 0, "7": 6, "30": 29, "90": 89, range: -1 }[p];
    if (back < 0) return;
    setFrom(addDays(t, -back));
    setTo(t);
  };

  // Davrdagi har bir kun (sotilmagan kunlar 0 bilan) — grafik uchun
  const series = useMemo(() => {
    const m = new Map(days.map((d) => [d.d, d]));
    const out: Day[] = [];
    for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(m.get(d) || { d, qty: 0, sum: 0, checks: 0 });
    return out;
  }, [days, from, to]);

  const tot = days.reduce((s, d) => ({ qty: s.qty + d.qty, sum: s.sum + d.sum, checks: s.checks + d.checks }), { qty: 0, sum: 0, checks: 0 });
  const best = days.reduce<Day | null>((b, d) => (!b || d.qty > b.qty ? d : b), null);
  const perDay = series.length ? tot.qty / series.length : 0;
  const avg30 = last30 ? last30.qty / 30 : 0;
  const daysLeft = stock != null && stock > 0 && avg30 > 0 ? Math.floor(stock / avg30) : null;
  const margin = costPrice && storePrice ? ((storePrice - costPrice) / storePrice) * 100 : null;
  const maxQ = Math.max(1, ...series.map((s) => s.qty));

  return (
    <div className="space-y-4 max-w-3xl">
      {/* Qisqa ko'rsatkichlar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <Tile label="Qoldiq" value={stock != null ? `${qtyFmt(stock)} ta` : "—"} tone={stock != null && stock < 0 ? "bad" : undefined} />
        <Tile label="Kunlik o'rtacha (30 kun)" value={last30 ? `${qtyFmt(Math.round(avg30 * 10) / 10)} ta` : "…"} />
        <Tile
          label="Qoldiq yetadi"
          value={daysLeft != null ? `~${daysLeft} kun` : stock != null && stock <= 0 ? "Tugagan" : "—"}
          tone={daysLeft != null && daysLeft <= 7 ? "warn" : stock != null && stock <= 0 ? "bad" : undefined}
        />
        <Tile
          label="Oxirgi sotuv"
          value={sinceLast == null ? "—" : sinceLast === 0 ? "Bugun" : `${sinceLast} kun oldin`}
          tone={sinceLast != null && sinceLast >= 14 ? "warn" : undefined}
        />
      </div>
      {margin != null && (
        <div className="text-sm text-gray-500 px-1">
          Kelish narxi {won(costPrice!)} · sotuv {won(storePrice)} · foyda <b style={{ color: margin >= 0 ? "#059669" : "#dc2626" }}>{margin.toFixed(1)}%</b> (donasiga {won(storePrice - costPrice!)})
        </div>
      )}

      {/* Davr */}
      <div className="bg-white border rounded-2xl p-4 space-y-3">
        <div className="flex gap-2 flex-wrap">
          {(
            [
              ["today", "Bugun"],
              ["7", "7 kun"],
              ["30", "30 kun"],
              ["90", "3 oy"],
              ["range", "Davr"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} onClick={() => pick(k)} className="h-10 px-4 rounded-full text-sm font-bold border-2" style={preset === k ? { background: V, borderColor: V, color: "#fff" } : { borderColor: "#d9d5fb", color: V, background: "#fff" }}>
              {l}
            </button>
          ))}
        </div>
        {preset === "range" && (
          <div className="flex items-center gap-2 flex-wrap">
            <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} className="h-10 rounded-xl border px-3" />
            <span className="text-gray-400">—</span>
            <input type="date" value={to} min={from} max={today()} onChange={(e) => e.target.value && setTo(e.target.value)} className="h-10 rounded-xl border px-3" />
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 rounded-2xl p-3" style={{ background: "#f4f3fc" }}>
          <Big label="Sotildi" value={`${qtyFmt(tot.qty)} ta`} />
          <Big label="Summa" value={won(tot.sum)} />
          <Big label="Cheklar" value={String(tot.checks)} />
        </div>

        {err && <div className="text-sm text-red-600">Yuklanmadi: {err}</div>}

        {/* Kunlar grafigi */}
        {series.length > 1 && (
          <div>
            <svg viewBox={`0 0 ${series.length * 10} 60`} preserveAspectRatio="none" className="w-full h-24">
              {series.map((s, i) => {
                const h = (s.qty / maxQ) * 54;
                return (
                  <rect key={s.d} x={i * 10 + 1.5} y={58 - h} width={7} height={Math.max(h, s.qty ? 1.5 : 0.6)} rx={1.5} fill={s.qty ? V : "#e5e3f7"}>
                    <title>{`${dayLabel(s.d)}: ${qtyFmt(s.qty)} ta · ${won(s.sum)}`}</title>
                  </rect>
                );
              })}
            </svg>
            <div className="flex justify-between text-[11px] text-gray-400 px-0.5">
              <span>{dayLabel(from)}</span>
              <span>{dayLabel(to)}</span>
            </div>
          </div>
        )}

        {days.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500 px-1">
            <span>
              O&apos;rtacha: <b className="text-gray-800">{qtyFmt(Math.round(perDay * 10) / 10)} ta/kun</b>
            </span>
            {best && (
              <span>
                Eng ko&apos;p: <b className="text-gray-800">{dayLabel(best.d)}</b> — {qtyFmt(best.qty)} ta
              </span>
            )}
            <span>
              Sotilgan kunlar: <b className="text-gray-800">{days.length}</b> / {series.length}
            </span>
          </div>
        )}

        {/* Kunlar ro'yxati */}
        <div className="rounded-xl border overflow-hidden">
          <div className="grid grid-cols-[1fr_auto_auto] gap-3 px-4 py-2 text-xs font-bold text-gray-500" style={{ background: "#f4f3fc" }}>
            <span>Sana</span>
            <span className="w-20 text-right">Soni</span>
            <span className="w-24 text-right">Summa</span>
          </div>
          {loading ? (
            <div className="p-6 text-center text-gray-400">Yuklanmoqda…</div>
          ) : days.length === 0 ? (
            <div className="p-6 text-center text-gray-400">Bu davrda sotilmagan</div>
          ) : (
            [...days]
              .sort((a, b) => (a.d < b.d ? 1 : -1))
              .map((d) => (
                <div key={d.d} className="grid grid-cols-[1fr_auto_auto] gap-3 px-4 py-2.5 border-t border-gray-100 text-sm">
                  <span className="min-w-0">
                    <span className="block whitespace-nowrap">{dayLabel(d.d)}</span>
                    <span className="block text-xs text-gray-400">{d.checks} chek</span>
                  </span>
                  <span className="w-20 text-right font-bold tabular-nums">{qtyFmt(d.qty)}</span>
                  <span className="w-24 text-right tabular-nums">{won(d.sum)}</span>
                </div>
              ))
          )}
        </div>
        <p className="text-xs text-gray-400 px-1">Kassa savdosi bo&apos;yicha (bekor qilingan cheklarsiz).</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Harakat
type Move = { id: number; delta: number; stock_after: number | null; kind: string; note: string | null; staff_name: string | null; created_at: string; doc_id: number | null };
const KIND: Record<string, { l: string; c: string }> = {
  sale: { l: "Sotuv", c: "#6c5ce7" },
  sale_cancel: { l: "Sotuv bekor", c: "#f59e0b" },
  purchase: { l: "Kirim", c: "#059669" },
  purchase_cancel: { l: "Kirim bekor", c: "#f59e0b" },
  count: { l: "Inventarizatsiya", c: "#3b82f6" },
  writeoff: { l: "Hisobdan chiqarish", c: "#dc2626" },
};

export function ProductMoves({ productId }: { productId: number }) {
  const [rows, setRows] = useState<Move[]>([]);
  const [loading, setLoading] = useState(true);
  const [kind, setKind] = useState("");
  const [limit, setLimit] = useState(100);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    let q = supabase.from("stock_movements").select("id, delta, stock_after, kind, note, staff_name, created_at, doc_id").eq("product_id", productId).order("created_at", { ascending: false }).limit(limit);
    if (kind) q = q.eq("kind", kind);
    q.then(({ data }) => {
      if (!alive) return;
      setRows((data as Move[]) || []);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [productId, kind, limit]);

  return (
    <div className="space-y-3 max-w-3xl">
      <div className="flex gap-2 flex-wrap">
        {[["", "Hammasi"], ...Object.entries(KIND).map(([k, v]) => [k, v.l])].map(([k, l]) => (
          <button key={k} onClick={() => setKind(k)} className="h-9 px-3 rounded-full text-sm font-bold border-2" style={kind === k ? { background: V, borderColor: V, color: "#fff" } : { borderColor: "#d9d5fb", color: V, background: "#fff" }}>
            {l}
          </button>
        ))}
      </div>
      <div className="bg-white border rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-center text-gray-400">Yuklanmoqda…</div>
        ) : rows.length === 0 ? (
          <div className="p-6 text-center text-gray-400">Harakat yo&apos;q</div>
        ) : (
          rows.map((r, i) => {
            const k = KIND[r.kind] || { l: r.kind, c: "#64748b" };
            const t = new Date(r.created_at).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(2, 16).replace(/-/g, ".");
            return (
              <div key={r.id} className="flex items-center gap-3 px-4 py-3" style={{ borderTop: i ? "1px solid #f0effa" : undefined }}>
                <span className="text-xs font-bold px-2 py-1 rounded-full shrink-0" style={{ background: k.c + "1a", color: k.c }}>
                  {k.l}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm">{t}</span>
                  <span className="block text-xs text-gray-400 truncate">
                    {[r.staff_name, r.note, r.doc_id ? `№${r.doc_id}` : null].filter(Boolean).join(" · ") || "—"}
                  </span>
                </span>
                <span className="text-right shrink-0">
                  <span className="block font-extrabold tabular-nums" style={{ color: Number(r.delta) < 0 ? "#dc2626" : "#059669" }}>
                    {Number(r.delta) > 0 ? "+" : ""}
                    {qtyFmt(Number(r.delta))}
                  </span>
                  {r.stock_after != null && <span className="block text-xs text-gray-400 tabular-nums">qoldiq {qtyFmt(Number(r.stock_after))}</span>}
                </span>
              </div>
            );
          })
        )}
      </div>
      {rows.length >= limit && (
        <button onClick={() => setLimit(limit + 200)} className="w-full h-11 rounded-xl font-bold" style={{ color: V, background: "#efecff" }}>
          Yana ko&apos;rsatish
        </button>
      )}
    </div>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: "warn" | "bad" }) {
  const c = tone === "bad" ? "#dc2626" : tone === "warn" ? "#d97706" : "#1e1b4b";
  return (
    <div className="bg-white border rounded-2xl px-3 py-2.5 min-w-0">
      <div className="text-[11px] text-gray-500 truncate">{label}</div>
      <div className="text-lg font-extrabold truncate tabular-nums" style={{ color: c }}>
        {value}
      </div>
    </div>
  );
}

function Big({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center min-w-0">
      <div className="text-xs text-gray-500">{label}</div>
      <div className="text-base sm:text-xl font-extrabold tabular-nums break-all leading-tight" style={{ color: "#1e1b4b" }}>
        {value}
      </div>
    </div>
  );
}
