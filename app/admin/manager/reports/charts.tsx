"use client";

import { useState } from "react";

// Oddiy ustunli diagramma: bitta qator ma'lumot, bitta rang, sichqoncha/barmoq bilan bosilganda qiymat chiqadi
export function BarChart({
  data,
  height = 200,
  format,
  emptyText = "Ma'lumot yo'q",
}: {
  data: { label: string; value: number; tip?: string }[];
  height?: number;
  format: (v: number) => string;
  emptyText?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(0, ...data.map((d) => d.value));
  if (!data.length || max <= 0) return <div className="h-32 flex items-center justify-center text-gray-400 text-sm">{emptyText}</div>;
  const step = niceStep(max / 3);
  const top = Math.ceil(max / step) * step;
  const ticks = [top, top - step, top - 2 * step, 0].filter((t, i, a) => t >= 0 && a.indexOf(t) === i);
  const every = Math.ceil(data.length / 16); // x o'qida yozuvlar ko'payib ketmasin

  return (
    <div className="flex gap-2 select-none">
      <div className="relative w-12 shrink-0 text-[11px] text-gray-400" style={{ height }}>
        {ticks.map((t) => (
          <div key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - t / top) * 100}%` }}>
            {short(t)}
          </div>
        ))}
      </div>
      <div className="flex-1 min-w-0">
        <div className="relative" style={{ height }}>
          {ticks.map((t) => (
            <div key={t} className="absolute left-0 right-0 border-t border-gray-200" style={{ top: `${(1 - t / top) * 100}%` }} />
          ))}
          <div className="absolute inset-0 flex items-end" style={{ gap: data.length > 40 ? 1 : 2 }}>
            {data.map((d, i) => (
              <div
                key={i}
                className="relative flex-1 min-w-0 h-full flex items-end cursor-pointer"
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover((h) => (h === i ? null : h))}
                onClick={() => setHover(i)}
              >
                <div
                  className={`w-full rounded-t ${hover === i ? "bg-blue-800" : "bg-blue-600"}`}
                  style={{ height: `${(d.value / top) * 100}%`, minHeight: d.value > 0 ? 2 : 0, maxWidth: 48, margin: "0 auto" }}
                />
                {hover === i && (
                  <div
                    className="absolute z-10 bottom-full mb-1 px-2.5 py-1.5 rounded-lg bg-gray-900 text-white text-xs whitespace-nowrap shadow-lg pointer-events-none"
                    style={{ left: "50%", transform: `translateX(${i < data.length / 4 ? "-10%" : i > (data.length * 3) / 4 ? "-90%" : "-50%"})`, bottom: `${(d.value / top) * 100}%` }}
                  >
                    <div className="text-gray-300">{d.label}</div>
                    <div className="font-bold">{format(d.value)}</div>
                    {d.tip && <div className="text-gray-300">{d.tip}</div>}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="flex text-[11px] text-gray-500 mt-1" style={{ gap: data.length > 40 ? 1 : 2 }}>
          {data.map((d, i) => (
            <div key={i} className="flex-1 min-w-0 text-center overflow-visible whitespace-nowrap">
              {i % every === 0 ? d.label : ""}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Gorizontal ulush chizig'i (to'lov turlari, kategoriyalar)
export function ShareBar({ value, max }: { value: number; max: number }) {
  return (
    <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
      <div className="h-full rounded-full bg-blue-600" style={{ width: `${max > 0 ? Math.max(1, (value / max) * 100) : 0}%` }} />
    </div>
  );
}

function niceStep(x: number) {
  if (x <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}

export function short(v: number) {
  const a = Math.abs(v);
  if (a >= 1e8) return (v / 1e8).toFixed(a >= 1e9 ? 0 : 1).replace(/\.0$/, "") + "억";
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1).replace(/\.0$/, "") + "M";
  if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1).replace(/\.0$/, "") + "K";
  return String(Math.round(v));
}
