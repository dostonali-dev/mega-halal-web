"use client";

import { useCallback, useState } from "react";
import BarcodeScannerModal from "@/components/BarcodeScannerModal";
import { cleanScan } from "@/lib/barcode";

// Shtrix-kod maydoni: qo'lda yozish yoki 📷 tugmasi bilan telefon kamerasida
// skanerlash. Mahsulot qo'shish / tahrirlash / tez qo'shish sahifalarida ishlatiladi.
export default function BarcodeField({
  value,
  onChange,
  className = "",
  placeholder = "Shtrix-kod",
  autoFocus,
  inputClassName = "",
}: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  inputClassName?: string;
}) {
  const [cam, setCam] = useState(false);
  const onScan = useCallback(
    (code: string) => {
      setCam(false);
      onChange(cleanScan(code));
      if (navigator.vibrate) navigator.vibrate(80);
    },
    [onChange]
  );
  const close = useCallback(() => setCam(false), []);

  return (
    <div className={`flex gap-2 ${className}`}>
      <input
        type="text"
        inputMode="numeric"
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`flex-1 min-w-0 ${inputClassName}`}
      />
      <button
        type="button"
        onClick={() => setCam(true)}
        aria-label="Kamera bilan skanerlash"
        title="Kamera bilan skanerlash"
        className="shrink-0 w-14 rounded-xl flex items-center justify-center text-white text-xl"
        style={{ background: "#6c5ce7" }}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
          <path d="M7 8v8M10 8v8M13 8v8M17 8v8" />
        </svg>
      </button>
      {cam && <BarcodeScannerModal onScan={onScan} onClose={close} />}
    </div>
  );
}
