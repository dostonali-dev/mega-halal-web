"use client";

import { useEffect, useRef, useState } from "react";

type Props = {
  // true qaytarsa — mahsulot topildi va savatga qo'shildi
  onScan: (code: string) => { ok: boolean; label: string };
  onClose: () => void;
};

// Telefondan kassa uchun uzluksiz kamera skaneri: kamera yopilmaydi,
// mahsulotlarni ketma-ket skanerlab savatga qo'shib boraveriladi.
// Bir xil kod 1.5 soniya ichida qayta o'qilsa, ikki marta qo'shilmaydi.
export default function PosCameraScanner({ onScan, onClose }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<{ ok: boolean; label: string; n: number } | null>(null);
  const scannerRef = useRef<{ stop: () => Promise<void>; clear: () => void } | null>(null);
  const lastCode = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const onScanRef = useRef(onScan);
  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import("html5-qrcode");
        if (cancelled) return;
        const scanner = new Html5Qrcode("pos-camera-view", {
          formatsToSupport: [
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A,
            Html5QrcodeSupportedFormats.UPC_E,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.CODE_39,
          ],
          verbose: false,
        });
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: "environment" },
          {
            fps: 10,
            qrbox: { width: 280, height: 120 },
            videoConstraints: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } },
          },
          (text: string) => {
            const code = text.trim();
            const now = Date.now();
            if (code === lastCode.current.code && now - lastCode.current.at < 1500) return;
            lastCode.current = { code, at: now };
            const r = onScanRef.current(code);
            setLast((prev) => ({ ...r, n: (prev?.n || 0) + 1 }));
            try {
              navigator.vibrate?.(r.ok ? 40 : [80, 60, 80]);
            } catch {
              /* tebranish shart emas */
            }
          },
          () => {}
        );
      } catch (e) {
        console.error(e);
        setError("Kameraga ruxsat berilmadi yoki kamera topilmadi.");
      }
    })();
    return () => {
      cancelled = true;
      const s = scannerRef.current;
      if (s) s.stop().then(() => s.clear()).catch(() => {});
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[100] bg-black flex flex-col" style={{ height: "100dvh" }}>
      <div className="shrink-0 flex items-center justify-between px-4 pb-3" style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)" }}>
        <div className="text-white font-semibold">📷 Shtrix-kodni kameraga to&apos;g&apos;rilang</div>
        <button onClick={onClose} className="h-11 px-5 rounded-xl bg-green-600 text-white font-bold">
          Tayyor
        </button>
      </div>
      {/* Kamera ko'rinishi ekran balandligiga sig'adi — pastdagi natija qatori doim to'liq ko'rinadi */}
      <style>{`#pos-camera-view video { max-height: 55dvh !important; object-fit: cover; }`}</style>
      <div className="flex-1 min-h-0 overflow-hidden flex items-center justify-center">
        <div id="pos-camera-view" className="w-full max-w-md" />
      </div>
      <div className="shrink-0 p-4" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 16px)" }}>
        {error ? (
          <div className="rounded-2xl bg-red-600 text-white p-4 font-semibold">{error}</div>
        ) : last ? (
          <div key={last.n} className={`rounded-2xl p-4 font-semibold text-white ${last.ok ? "bg-green-600" : "bg-red-600"}`}>
            {last.ok ? "✓ " : "✕ "}
            {last.label}
          </div>
        ) : (
          <div className="rounded-2xl bg-white/10 text-white/80 p-4">Skanerlangan mahsulotlar savatga o&apos;zi qo&apos;shiladi</div>
        )}
      </div>
    </div>
  );
}
