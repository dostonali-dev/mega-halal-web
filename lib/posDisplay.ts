// Kassa (POS) oynasi va mijozga qaragan ikkinchi ekran oynasi orasidagi
// aloqa. Ikkalasi bitta kompyuterda, bitta brauzerda ochiq turadi va
// BroadcastChannel orqali to'g'ridan-to'g'ri (internetsiz, kechikishsiz)
// xabar almashadi.

export const DISPLAY_CHANNEL = "mega-pos-display";

export type DisplayLine = {
  key: string;
  name: string;
  qty: number;
  unitPrice: number;
  total: number;
  discount: number;
};

export type DisplayMessage =
  | {
      type: "state";
      lines: DisplayLine[];
      subtotal: number;
      discount: number;
      total: number;
      count: number;
      customer: { name: string; discountPct: number; bonus: number } | null;
    }
  | { type: "paid"; total: number; change: number | null; bonusEarned: number; method: string; customerName: string | null }
  | { type: "hello" };

export type PosAd = {
  id: number;
  media_url: string;
  media_type: "image" | "video";
  title: string | null;
  duration_sec: number;
  sort_order: number;
  is_active: boolean;
};
