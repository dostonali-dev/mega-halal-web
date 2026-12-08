"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

// Admin bosh sahifadagi binafsha karta: bugun / kecha / o'tgan kun savdosi,
// soat sayin yig'ilib boruvchi grafik. Har 60 soniyada yangilanadi.

type Rep = { summary: { count: number; revenue: number }; by_hour: { h: number; sum: number }[] };

const seoulDate = (d = new Date()) => d.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const won = (n: number) => "₩" + Math.round(n).toLocaleString("en-US");
const short = (n: number) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "K" : String(Math.round(n)));
const hourNow = () => Number(new Date().toLocaleString("en-US", { timeZone: "Asia/Seoul", hour: "numeric", hourCycle: "h23" }));

const SERIES = [
  { label: "Bugun", color: "#ffffff", width: 3, dash: "" },
  { label: "Kecha", color: "#ffd27a", width: 2, dash: "" },
  { label: "O'tgan kun", color: "rgba(255,255,255,0.55)", width: 2, dash: "5 4" },
];

export default function SalesHero() {
  const [reps, setReps] = useState<(Rep | null)[]>([]);
  const [err, setErr] = useState(false);
  const [hover, setHover] = useState<number | null>(null);

  const load = useCallback(async () => {
    const t = seoulDate();
    const res = await Promise.all([t, addDays(t, -1), addDays(t, -2)].map((d) => supabase.rpc("pos_report", { p_from: d, p_to: d })));
    if (res.some((r) => r.error)) return setErr(true);
    setErr(false);
    setReps(res.map((r) => (r.data as Rep) || null));
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [load]);

  const now = hourNow();
  const { hours, lines } = useMemo(() => {
    const all = reps.flatMap((r) => r?.by_hour?.map((x) => x.h) ?? []);
    const lo = Math.min(9, ...all);
    const hi = Math.max(22, ...all);
    const hours: number[] = [];
    for (let h = lo; h <= hi; h++) hours.push(h);
    const lines = reps.map((r, i) => {
      const m = new Map(r?.by_hour?.map((x) => [x.h, Number(x.sum)]) ?? []);
      let acc = 0;
      const pts = hours.map((h) => (acc += m.get(h) || 0));
      if (i !== 0) return pts;
      return pts.slice(0, now > hi ? pts.length : now < lo ? 1 : hours.indexOf(now) + 1);
    });
    return { hours, lines };
  }, [reps, now]);

  const today = Number(reps[0]?.summary?.revenue || 0);
  const cnt = reps[0]?.summary?.count || 0;
  const ySame = lines[1] && lines[0] && now >= (hours[0] ?? 0) ? lines[1][Math.min(lines[0].length, lines[1].length) - 1] : 0;
  const delta = ySame > 0 ? ((today - ySame) / ySame) * 100 : null;

  // Grafik o'lchamlari
  const W = 340;
  const H = 150;
  const T = 10;
  const B = 20;
  const max = Math.max(1, ...lines.flat());
  const x = (i: number) => (i / Math.max(1, hours.length - 1)) * W;
  const y = (v: number) => T + (1 - v / max) * (H - T - B);

  return (
    <div className="rounded-[28px] p-5 text-white relative overflow-hidden" style={{ background: "linear-gradient(145deg, #8b7cf6 0%, #6c5ce7 55%, #5a49d6 100%)", boxShadow: "0 18px 40px rgba(108,92,231,0.35)" }}>
      <div aria-hidden className="absolute -right-16 -top-16 w-48 h-48 rounded-full" style={{ background: "rgba(255,255,255,0.08)" }} />
      <div aria-hidden className="absolute -left-10 bottom-10 w-32 h-32 rounded-full" style={{ background: "rgba(255,255,255,0.06)" }} />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm" style={{ color: "rgba(255,255,255,0.8)" }}>
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-70" style={{ background: "#fff" }} />
              <span className="relative inline-flex rounded-full h-2 w-2" style={{ background: "#fff" }} />
            </span>
            <span style={{ color: "rgba(255,255,255,0.85)" }}>Bugungi savdo · jonli</span>
          </div>
          <div className="text-[34px] leading-tight font-extrabold tabular-nums mt-1" style={{ color: "#fff" }}>
            {reps.length ? won(today) : err ? "—" : "…"}
          </div>
          <div className="flex items-center gap-2 mt-1 flex-wrap">
            <span className="text-sm" style={{ color: "rgba(255,255,255,0.8)" }}>
              {cnt} ta chek
            </span>
            {delta != null && (
              <span className="text-xs font-bold px-2 py-0.5 rounded-full" style={{ background: delta >= 0 ? "rgba(52,211,153,0.25)" : "rgba(251,113,133,0.3)", color: "#fff" }}>
                {delta >= 0 ? "▲" : "▼"} {Math.abs(delta).toFixed(0)}% kechagi shu vaqtga
              </span>
            )}
          </div>
        </div>
        <Link href="/admin/manager/reports" className="shrink-0 text-xs font-bold px-3 py-2 rounded-full" style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>
          Batafsil →
        </Link>
      </div>

      <div className="relative grid grid-cols-2 gap-2 mt-4">
        {[1, 2].map((i) => (
          <div key={i} className="rounded-2xl px-3 py-2" style={{ background: "rgba(255,255,255,0.12)" }}>
            <div className="flex items-center gap-1.5 text-xs" style={{ color: "rgba(255,255,255,0.8)" }}>
              <svg width="16" height="6">
                <line x1="0" y1="3" x2="16" y2="3" stroke={SERIES[i].color} strokeWidth="3" strokeDasharray={SERIES[i].dash} strokeLinecap="round" />
              </svg>
              <span style={{ color: "rgba(255,255,255,0.85)" }}>{SERIES[i].label}</span>
            </div>
            <div className="font-bold tabular-nums" style={{ color: "#fff" }}>
              {reps[i] ? won(Number(reps[i]!.summary?.revenue)) : "…"}
            </div>
            <div className="text-xs" style={{ color: "rgba(255,255,255,0.7)" }}>
              {reps[i]?.summary?.count ?? 0} chek
            </div>
          </div>
        ))}
      </div>

      <div className="relative mt-3">
        <svg
          viewBox={`-6 0 ${W + 12} ${H}`}
          className="w-full h-auto touch-none"
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * (W + 12) - 6;
            setHover(Math.max(0, Math.min(hours.length - 1, Math.round((px / W) * (hours.length - 1)))));
          }}
          onPointerLeave={() => setHover(null)}
        >
          {[0.25, 0.5, 0.75, 1].map((f) => (
            <line key={f} x1="0" x2={W} y1={y(max * f)} y2={y(max * f)} stroke="rgba(255,255,255,0.12)" />
          ))}
          <text x={W} y={y(max) - 2} textAnchor="end" fontSize="9" fill="rgba(255,255,255,0.6)">
            {short(max)}
          </text>
          {hours.map((h, i) =>
            i % 3 === 0 ? (
              <text key={h} x={x(i)} y={H - 4} textAnchor={i === 0 ? "start" : "middle"} fontSize="9" fill="rgba(255,255,255,0.65)">
                {h}:00
              </text>
            ) : null
          )}
          {hover != null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="rgba(255,255,255,0.5)" />}
          {[2, 1, 0].map((i) => {
            const pts = lines[i];
            if (!pts?.length) return null;
            const s = SERIES[i];
            return (
              <g key={i}>
                {i === 0 && (
                  <polygon
                    points={`${x(0)},${y(0)} ${pts.map((v, k) => `${x(k)},${y(v)}`).join(" ")} ${x(pts.length - 1)},${y(0)}`}
                    fill="rgba(255,255,255,0.14)"
                  />
                )}
                <polyline points={pts.map((v, k) => `${x(k)},${y(v)}`).join(" ")} fill="none" stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />
                {i === 0 && <circle cx={x(pts.length - 1)} cy={y(pts[pts.length - 1])} r="4.5" fill="#fff" stroke="#6c5ce7" strokeWidth="2" />}
                {hover != null && hover < pts.length && <circle cx={x(hover)} cy={y(pts[hover])} r="3.5" fill={s.color} stroke="#6c5ce7" strokeWidth="1.5" />}
              </g>
            );
          })}
        </svg>
        {hover != null && (
          <div
            className="absolute top-0 px-3 py-2 rounded-xl text-xs pointer-events-none"
            style={{ background: "#fff", color: "#1e1b4b", boxShadow: "0 8px 24px rgba(30,27,75,0.25)", left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > hours.length / 2 ? "calc(-100% - 8px)" : "8px"})` }}
          >
            <div className="font-bold mb-0.5" style={{ color: "#6c5ce7" }}>
              {hours[hover]}:00 gacha
            </div>
            {SERIES.map((s, i) => (
              <div key={i} className="flex gap-3 justify-between whitespace-nowrap">
                <span style={{ color: "#6b6890" }}>{s.label}</span>
                <b className="tabular-nums" style={{ color: "#1e1b4b" }}>
                  {lines[i] && hover < lines[i].length ? won(lines[i][hover]) : "—"}
                </b>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
