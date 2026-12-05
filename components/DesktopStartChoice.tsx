"use client";

import { useEffect, useState } from "react";

const KEY = "megaDesktopStart";

// Mega Kassa desktop dasturida: dastur ochilganda qaysi sahifa chiqsin.
// Do'kondagi kompyuter — kassa, ofisdagi (yorliq printeri turgan) — admin menyu.
// Tanlov shu kompyuterning o'zida saqlanadi.
export function desktopStartPage(): "pos" | "admin" {
  try {
    return localStorage.getItem(KEY) === "admin" ? "admin" : "pos";
  } catch {
    return "pos";
  }
}

export default function DesktopStartChoice() {
  const [isDesktop, setIsDesktop] = useState(false);
  const [value, setValue] = useState<"pos" | "admin">("pos");

  useEffect(() => {
    setIsDesktop(!!(window as unknown as { megaDesktop?: unknown }).megaDesktop);
    setValue(desktopStartPage());
  }, []);

  if (!isDesktop) return null;

  const pick = (v: "pos" | "admin") => {
    setValue(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* shart emas */
    }
  };

  return (
    <div className="mb-6 rounded-2xl p-4 border" style={{ backgroundColor: "#ffffff", borderColor: "#bbf7d0" }}>
      <p className="text-sm font-bold mb-2" style={{ color: "#374151" }}>
        🖥 Bu kompyuterda Mega Kassa ochilganda:
      </p>
      <div className="flex gap-2">
        {(
          [
            ["pos", "🧾 Kassa ochilsin"],
            ["admin", "📋 Admin menyu ochilsin"],
          ] as const
        ).map(([k, l]) => (
          <button
            key={k}
            onClick={() => pick(k)}
            className="flex-1 py-2 rounded-xl text-sm font-bold border"
            style={value === k ? { backgroundColor: "#16a34a", color: "#ffffff", borderColor: "#16a34a" } : { backgroundColor: "#f9fafb", color: "#4b5563", borderColor: "#e5e7eb" }}
          >
            {l}
          </button>
        ))}
      </div>
      <p className="text-xs mt-2" style={{ color: "#9ca3af" }}>
        Do&apos;kondagi kassa kompyuterida — &quot;Kassa&quot;, ofisdagi kompyuterda — &quot;Admin menyu&quot;.
      </p>
    </div>
  );
}
