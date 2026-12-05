"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { won, formatQty } from "@/lib/pos";
import { DISPLAY_CHANNEL, DisplayMessage, PosAd } from "@/lib/posDisplay";

type StateMsg = Extract<DisplayMessage, { type: "state" }>;
type PaidMsg = Extract<DisplayMessage, { type: "paid" }>;

// Mijozga qaragan ikkinchi monitor. Kassa oynasidan (/admin/pos) "📺 Mijoz
// ekrani" tugmasi bilan ochiladi va shu monitorga to'liq ekran qilib qo'yiladi.
// Chap 60%: mijoz olayotgan mahsulotlar (jonli). O'ng 40%: reklama.
export default function CustomerDisplayPage() {
  const [state, setState] = useState<StateMsg | null>(null);
  const [paid, setPaid] = useState<PaidMsg | null>(null);
  const [ads, setAds] = useState<PosAd[]>([]);
  const [adIndex, setAdIndex] = useState(0);
  // Desktop dasturda oyna allaqachon to'liq ekran — maslahat kerak emas
  const [isFullscreen, setIsFullscreen] = useState(() => typeof window !== "undefined" && "megaDesktop" in window);
  const [clock, setClock] = useState("");
  const afterPaidKey = useRef<string | null>(null);
  const paidTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Kassa bilan aloqa
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    ch.onmessage = (e: MessageEvent<DisplayMessage>) => {
      const msg = e.data;
      if (msg?.type === "state") {
        const key = JSON.stringify(msg.lines);
        setState(msg);
        // To'lovdan keyingi "rahmat" ekrani: kassir yangi mahsulot
        // skanerlagan zahoti yopiladi
        if (paidTimer.current) {
          if (afterPaidKey.current === null) afterPaidKey.current = key;
          else if (afterPaidKey.current !== key) {
            clearTimeout(paidTimer.current);
            paidTimer.current = null;
            setPaid(null);
          }
        }
      } else if (msg?.type === "paid") {
        setPaid(msg);
        afterPaidKey.current = null;
        if (paidTimer.current) clearTimeout(paidTimer.current);
        paidTimer.current = setTimeout(() => {
          setPaid(null);
          paidTimer.current = null;
        }, 8000);
      }
    };
    ch.postMessage({ type: "hello" } satisfies DisplayMessage);
    return () => ch.close();
  }, []);

  // Reklamalar (har 10 daqiqada yangilanadi)
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("pos_ads")
        .select("*")
        .eq("is_active", true)
        .order("sort_order", { ascending: true })
        .order("id", { ascending: true });
      if (data) setAds(data as PosAd[]);
    };
    load();
    const t = setInterval(load, 10 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const currentAd = ads.length ? ads[adIndex % ads.length] : null;

  // Rasm/GIF o'z vaqti tugagach keyingisiga o'tadi (video tugaganda o'zi o'tadi)
  useEffect(() => {
    if (!currentAd || currentAd.media_type === "video" || ads.length < 2) return;
    const t = setTimeout(() => setAdIndex((i) => (i + 1) % ads.length), Math.max(2, currentAd.duration_sec || 5) * 1000);
    return () => clearTimeout(t);
  }, [currentAd, ads.length]);

  // Soat
  useEffect(() => {
    const tick = () =>
      setClock(new Date().toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" }));
    tick();
    const t = setInterval(tick, 10000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement || "megaDesktop" in window);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Yangi mahsulot qo'shilganda ro'yxat pastga suriladi
  const lineCount = state?.lines.length ?? 0;
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [lineCount]);

  const goFullscreen = () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  };

  const lines = state?.lines ?? [];
  const empty = lines.length === 0;

  return (
    <div className="pos-shell h-screen w-screen overflow-hidden bg-slate-100 text-gray-900 grid grid-cols-[60%_40%] select-none" onClick={goFullscreen}>
      {/* Chap: savat */}
      <section className="flex flex-col min-h-0 p-6 gap-4">
        <header className="flex items-center justify-between shrink-0">
          <div className="flex items-baseline gap-2">
            <span className="text-4xl font-black text-green-700 tracking-tight">MEGA</span>
            <span className="text-xl font-bold text-gray-500">supermarket</span>
          </div>
          <div className="text-2xl font-semibold text-gray-500">{clock}</div>
        </header>

        {paid ? (
          <div className="flex-1 bg-white rounded-3xl shadow-sm flex flex-col items-center justify-center text-center gap-4 p-8">
            <div className="text-8xl">🙏</div>
            <div className="text-5xl font-black text-green-700">Rahmat!</div>
            <div className="text-2xl text-gray-500">Xaridingiz uchun tashakkur · 감사합니다</div>
            <div className="text-3xl font-bold mt-2">{won(paid.total)}</div>
            {paid.change != null && paid.change > 0 && (
              <div className="rounded-3xl bg-green-50 px-12 py-5">
                <div className="text-xl text-gray-500">Qaytim · 거스름돈</div>
                <div className="text-7xl font-black text-green-700">{won(paid.change)}</div>
              </div>
            )}
            {paid.bonusEarned > 0 && (
              <div className="text-2xl text-green-700">
                🎁 {paid.customerName ? `${paid.customerName}, ` : ""}sizga {won(paid.bonusEarned)} bonus yozildi
              </div>
            )}
          </div>
        ) : empty ? (
          <div className="flex-1 bg-white rounded-3xl shadow-sm flex flex-col items-center justify-center text-center gap-3 p-8">
            <div className="text-7xl">🛒</div>
            <div className="text-5xl font-black text-gray-800">Xush kelibsiz!</div>
            <div className="text-2xl text-gray-500">어서 오세요 · Добро пожаловать</div>
            <div className="mt-6 text-xl text-gray-400">Mega ilovasini yuklab oling va har xariddan bonus yig&apos;ing</div>
          </div>
        ) : (
          <>
            {state?.customer && (
              <div className="shrink-0 rounded-2xl bg-green-600 text-white px-6 py-3 flex items-center justify-between">
                <div className="text-2xl font-bold">👤 {state.customer.name}</div>
                <div className="text-xl">
                  {state.customer.discountPct > 0 && <span className="mr-6">Chegirma {state.customer.discountPct}%</span>}
                  <span>Bonus: {won(state.customer.bonus)}</span>
                </div>
              </div>
            )}
            <div ref={listRef} className="flex-1 min-h-0 overflow-auto bg-white rounded-3xl shadow-sm">
              <table className="w-full border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-800 text-white text-left">
                    <th className="px-4 py-3 w-14 text-lg font-semibold text-center">№</th>
                    <th className="px-4 py-3 text-lg font-semibold">
                      Mahsulot <span className="text-slate-400 text-base font-normal">상품명</span>
                    </th>
                    <th className="px-4 py-3 text-lg font-semibold text-center whitespace-nowrap">
                      Soni <span className="text-slate-400 text-base font-normal">수량</span>
                    </th>
                    <th className="px-4 py-3 text-lg font-semibold text-right whitespace-nowrap">
                      Narx <span className="text-slate-400 text-base font-normal">단가</span>
                    </th>
                    {lines.some((x) => x.discount > 0) && (
                      <th className="px-4 py-3 text-lg font-semibold text-right whitespace-nowrap">
                        Chegirma <span className="text-slate-400 text-base font-normal">할인</span>
                      </th>
                    )}
                    <th className="px-4 py-3 text-lg font-semibold text-right whitespace-nowrap">
                      Summa <span className="text-slate-400 text-base font-normal">금액</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => {
                    const last = i === lines.length - 1;
                    return (
                      <tr key={l.key} className={`border-b border-gray-200 ${last ? "bg-green-100" : i % 2 ? "bg-slate-50" : "bg-white"}`}>
                        <td className="px-4 py-3 text-xl text-gray-400 text-center">{i + 1}</td>
                        <td className="px-3 py-3 text-xl font-semibold leading-snug">{l.name}</td>
                        <td className="px-4 py-3 text-2xl text-center font-semibold whitespace-nowrap">{formatQty(l.qty)}</td>
                        <td className="px-4 py-3 text-xl text-right text-gray-600 whitespace-nowrap">{won(l.unitPrice)}</td>
                        {lines.some((x) => x.discount > 0) && (
                          <td className="px-4 py-3 text-xl text-right text-green-700 whitespace-nowrap">{l.discount > 0 ? "−" + won(l.discount) : ""}</td>
                        )}
                        <td className="px-4 py-3 text-2xl font-bold text-right whitespace-nowrap">{won(l.total)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Jami */}
        {!paid && !empty && state && (
          <div className="shrink-0 bg-white rounded-3xl shadow-sm px-8 py-5 flex items-end justify-between">
            <div className="text-xl text-gray-500 space-y-1">
              <div>
                {formatQty(state.count)} ta mahsulot · {won(state.subtotal)}
              </div>
              {state.discount > 0 && <div className="text-green-700">Chegirma: −{won(state.discount)}</div>}
            </div>
            <div className="text-right">
              <div className="text-xl text-gray-500">Jami · 합계</div>
              <div className="text-7xl font-black text-blue-700">{won(state.total)}</div>
            </div>
          </div>
        )}
      </section>

      {/* O'ng: reklama */}
      <aside className="relative bg-black min-h-0 overflow-hidden">
        {currentAd ? (
          currentAd.media_type === "video" ? (
            <video
              key={currentAd.id + "-" + adIndex}
              src={currentAd.media_url}
              autoPlay
              muted
              playsInline
              loop={ads.length < 2}
              onEnded={() => setAdIndex((i) => (i + 1) % ads.length)}
              className="w-full h-full object-cover"
            />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={currentAd.id} src={currentAd.media_url} alt={currentAd.title || ""} className="w-full h-full object-cover" />
          )
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-green-600 to-green-800 flex flex-col items-center justify-center text-center p-10">
            <div className="text-7xl font-black text-white tracking-tight">MEGA</div>
            <div className="text-3xl font-bold text-green-100 mt-2">halal supermarket</div>
            <div className="text-xl text-green-100 mt-10">megahalal.net</div>
          </div>
        )}
        {ads.length > 1 && (
          <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-2">
            {ads.map((a, i) => (
              <div key={a.id} className={`h-2 rounded-full transition-all ${i === adIndex % ads.length ? "w-8 bg-white" : "w-2 bg-white/50"}`} />
            ))}
          </div>
        )}
      </aside>

      {!isFullscreen && (
        <div className="fixed top-4 right-4 z-50 bg-black/70 text-white rounded-2xl px-5 py-3 text-lg">
          Ekranni istalgan joyiga bosing → to&apos;liq ekran
        </div>
      )}
    </div>
  );
}
