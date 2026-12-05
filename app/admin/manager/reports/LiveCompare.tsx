"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { short } from "./charts";
import { Report, addDays, seoulDate, won } from "./types";

// Tepadagi "jonli" blok: bugun (har 30 soniyada yangilanadi), kecha va o'tgan kun.
// Grafikda — soat sayin yig'ilib boruvchi savdo, uch kun ustma-ust.

const WD = ["Ya", "Du", "Se", "Ch", "Pa", "Ju", "Sh"];
const SERIES = [
  { key: "today", label: "Bugun", color: "#2563eb", dash: "" },
  { key: "yday", label: "Kecha", color: "#d97706", dash: "" },
  { key: "before", label: "O'tgan kun", color: "#7c3aed", dash: "6 4" },
] as const;

type Day = { date: string; rep: Report | null };

const dayName = (iso: string) => `${iso.slice(5).replace("-", ".")} ${WD[new Date(iso + "T00:00:00Z").getUTCDay()]}`;
const nowHourSeoul = () => Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Seoul", hour: "numeric", hourCycle: "h23" }));

export default function LiveCompare() {
  const [days, setDays] = useState<Day[]>([]);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(async (onlyToday: boolean) => {
    const t = seoulDate();
    const dates = [t, addDays(t, -1), addDays(t, -2)];
    const want = onlyToday ? [t] : dates;
    const res = await Promise.all(want.map((d) => supabase.rpc("pos_report", { p_from: d, p_to: d })));
    const bad = res.find((r) => r.error);
    if (bad?.error) {
      setErr(bad.error.message);
      return;
    }
    setErr("");
    setDays((prev) => {
      const got = new Map(want.map((d, i) => [d, (res[i].data as Report) || null]));
      // yarim tunda sana almashsa — hammasini qaytadan olamiz
      if (onlyToday && prev[0]?.date !== t) return dates.map((d) => ({ date: d, rep: got.get(d) ?? null }));
      return dates.map((d) => ({ date: d, rep: got.has(d) ? got.get(d)! : prev.find((p) => p.date === d)?.rep ?? null }));
    });
    setUpdated(new Date());
  }, []);

  useEffect(() => {
    load(false);
    const id = setInterval(() => load(true), 30_000);
    const onFocus = () => load(true);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const hourNow = nowHourSeoul();

  // Har kun uchun soat sayin yig'ilgan savdo
  const { hours, lines } = useMemo(() => {
    const all = days.flatMap((d) => d.rep?.by_hour.map((h) => h.h) ?? []);
    const lo = Math.min(9, ...all);
    const hi = Math.max(22, ...all);
    const hours: number[] = [];
    for (let h = lo; h <= hi; h++) hours.push(h);
    const lines = days.map((d, i) => {
      const m = new Map(d.rep?.by_hour.map((x) => [x.h, Number(x.sum)]) ?? []);
      let acc = 0;
      const pts = hours.map((h) => {
        acc += m.get(h) || 0;
        return acc;
      });
      // bugungi chiziq hozirgi soatda to'xtaydi
      if (i !== 0) return pts;
      const upto = hourNow > hi ? pts.length : hourNow < lo ? 1 : hours.indexOf(hourNow) + 1;
      return pts.slice(0, upto);
    });
    return { hours, lines };
  }, [days, hourNow]);

  // Kechaning shu soatgacha bo'lgan savdosi — bugun bilan solishtirish uchun
  // (do'kon ochilmasdan oldin solishtirmaymiz)
  const ydaySameTime = hourNow >= (hours[0] ?? 0) ? (lines[1]?.[Math.min(lines[0]?.length ?? 1, lines[1].length) - 1] ?? 0) : 0;
  const todayRev = Number(days[0]?.rep?.summary.revenue || 0);

  return (
    <section className="rounded-3xl bg-white border p-4 lg:p-5">
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-60" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-green-600" />
          </span>
          Jonli savdo
        </h2>
        <span className="text-xs text-gray-400">
          {err ? <span className="text-red-600">Yuklanmadi: {err}</span> : updated ? `yangilandi ${updated.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} · har 30 soniyada` : "Yuklanmoqda…"}
        </span>
      </div>

      <div className="grid lg:grid-cols-[300px_1fr] gap-4">
        <div className="grid grid-cols-3 lg:grid-cols-1 gap-2">
          {SERIES.map((s, i) => {
            const d = days[i];
            const r = d?.rep?.summary;
            const rev = Number(r?.revenue || 0);
            const cnt = r?.count || 0;
            return (
              <div key={s.key} className={`rounded-2xl p-3 min-w-0 ${i === 0 ? "bg-blue-50 ring-2 ring-blue-200" : "bg-gray-50"}`}>
                <div className="flex items-center gap-2 text-xs text-gray-500">
                  <svg width="18" height="6" className="shrink-0">
                    <line x1="0" y1="3" x2="18" y2="3" stroke={s.color} strokeWidth="3" strokeDasharray={s.dash} strokeLinecap="round" />
                  </svg>
                  <b className="text-gray-700">{s.label}</b>
                  <span className="truncate">{d ? dayName(d.date) : ""}</span>
                </div>
                <div className={`font-black tabular-nums mt-1 ${i === 0 ? "text-2xl lg:text-3xl text-blue-700" : "text-xl lg:text-2xl"}`}>{d ? won(rev) : "…"}</div>
                <div className="text-xs text-gray-500 mt-0.5">
                  {cnt} chek{cnt ? ` · o'rtacha ${won(rev / cnt)}` : ""}
                </div>
                {i === 0 && ydaySameTime > 0 && (
                  <div className={`text-xs font-semibold mt-1 ${todayRev >= ydaySameTime ? "text-green-700" : "text-red-600"}`}>
                    {todayRev >= ydaySameTime ? "▲" : "▼"} {Math.abs(((todayRev - ydaySameTime) / ydaySameTime) * 100).toFixed(0)}% kechagi shu vaqtga nisbatan
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <LineChart hours={hours} lines={lines} />
      </div>
    </section>
  );
}

function LineChart({ hours, lines }: { hours: number[]; lines: number[][] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = 230;
  const L = 44;
  const R = 12;
  const T = 12;
  const B = 26;
  const max = Math.max(1, ...lines.flat());
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  const x = (i: number) => L + (i / Math.max(1, hours.length - 1)) * (W - L - R);
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const empty = lines.every((l) => l.every((v) => v === 0));

  return (
    <div className="relative min-w-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto select-none"
        style={{ maxHeight: 260 }}
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - L) / (W - L - R)) * (hours.length - 1));
          setHover(Math.max(0, Math.min(hours.length - 1, i)));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#e5e7eb" strokeWidth="1" />
            <text x={L - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#9ca3af">
              {short(t)}
            </text>
          </g>
        ))}
        {hours.map((h, i) =>
          i % 2 === 0 ? (
            <text key={h} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#6b7280">
              {h}:00
            </text>
          ) : null
        )}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="#9ca3af" strokeWidth="1" />}
        {[...SERIES].reverse().map((s) => {
          const i = SERIES.findIndex((z) => z.key === s.key);
          const pts = lines[i] || [];
          if (!pts.length) return null;
          return (
            <g key={s.key}>
              <polyline
                points={pts.map((v, k) => `${x(k)},${y(v)}`).join(" ")}
                fill="none"
                stroke={s.color}
                strokeWidth={i === 0 ? 3 : 2}
                strokeDasharray={s.dash}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {i === 0 && <circle cx={x(pts.length - 1)} cy={y(pts[pts.length - 1])} r="5" fill={s.color} stroke="#fff" strokeWidth="2" />}
              {hover != null && hover < pts.length && <circle cx={x(hover)} cy={y(pts[hover])} r="4" fill={s.color} stroke="#fff" strokeWidth="2" />}
            </g>
          );
        })}
        {empty && (
          <text x={(L + W - R) / 2} y={H / 2} textAnchor="middle" fontSize="14" fill="#9ca3af">
            Hali savdo yo&apos;q
          </text>
        )}
      </svg>
      {hover != null && (
        <div
          className="absolute top-2 px-3 py-2 rounded-xl bg-gray-900 text-white text-xs shadow-lg pointer-events-none"
          style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > hours.length / 2 ? "calc(-100% - 10px)" : "10px"})` }}
        >
          <div className="text-gray-300 mb-1">{hours[hover]}:00 gacha jami</div>
          {SERIES.map((s, i) => (
            <div key={s.key} className="flex items-center gap-2 whitespace-nowrap">
              <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: s.color }} />
              <span className="text-gray-300">{s.label}</span>
              <b className="ml-auto tabular-nums">{hover < (lines[i]?.length ?? 0) ? won(lines[i][hover]) : "—"}</b>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-4 justify-center text-xs text-gray-500 mt-1">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <svg width="20" height="6">
              <line x1="0" y1="3" x2="20" y2="3" stroke={s.color} strokeWidth="3" strokeDasharray={s.dash} strokeLinecap="round" />
            </svg>
            {s.label}
          </span>
        ))}
        <span className="text-gray-400">· soat sayin yig&apos;ilib boruvchi savdo</span>
      </div>
    </div>
  );
}

function niceStep(x: number) {
  if (x <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
