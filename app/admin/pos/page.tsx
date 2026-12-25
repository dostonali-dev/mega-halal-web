"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { fetchAllRows } from "@/lib/fetchAllRows";
import { seoulDateToUTCISOStart, todaySeoulDateKey } from "@/lib/dateUtils";
import {
  CartLine,
  CartTab,
  PAYMENT_LABELS,
  PosCustomer,
  PosProduct,
  cartTotals,
  formatQty,
  lineTotal,
  maskPhone,
  newTab,
  num,
  productPrice,
  won,
} from "@/lib/pos";
import { DISPLAY_CHANNEL, DisplayMessage } from "@/lib/posDisplay";
import { ReceiptData, desktopBridge, printReceipt } from "@/lib/posReceipt";
import PosCameraScanner from "@/components/PosCameraScanner";
import { useStaff } from "@/components/StaffGate";
import { PosShift, fetchOpenShift, printHtml80, shiftReceiptHtml } from "@/lib/posShift";
import { lookupScan } from "@/lib/barcode";
import { ScaleItem, fetchScaleData, findScaleItem, parseFormats, parseScaleCode } from "@/lib/scale";
import { CloseShiftModal, ForeignShiftModal, OpenShiftModal, ShiftClosedModal } from "./ShiftModals";
import PaymentModal, { PaymentResult } from "./PaymentModal";
import FreeItemModal from "./FreeItemModal";
import HistoryModal from "./HistoryModal";
import { DebtModal, EditDiscountModal, NewCustomerModal } from "./CustomerModals";

const TABS_KEY = "megaPosTabs";
const ACTIVE_KEY = "megaPosActiveTab";

type Toast = { text: string; kind: "ok" | "error" };
type LastSale = {
  id: number;
  total: number;
  change: number | null;
  method: string;
  bonusEarned: number;
  customer: string | null;
  receipt: ReceiptData;
  printed: boolean;
};

// ok — aniq eshitiladigan "pik" (skaner ovoziga o'xshash, ekrandan bosib
// qo'shilganda ham); xato — baland, to'rt marta "bip-bop" ogohlantirish.
// Bitta AudioContext qayta ishlatiladi — har safar yangisini ochish kechikadi
// va brauzer cheklovlariga uriladi.
let audioCtx: AudioContext | null = null;
function beep(ok: boolean) {
  try {
    if (!audioCtx || audioCtx.state === "closed") {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new Ctx();
    }
    const ctx = audioCtx;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const tone = (freq: number, start: number, dur: number, type: OscillatorType, vol: number) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      const t0 = ctx.currentTime + 0.01 + start;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.005);
      g.gain.setValueAtTime(vol, t0 + dur * 0.7);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g).connect(ctx.destination);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    };
    if (ok) {
      tone(2400, 0, 0.09, "square", 0.12);
    } else {
      tone(880, 0, 0.16, "square", 0.22);
      tone(440, 0.2, 0.16, "square", 0.22);
      tone(880, 0.45, 0.16, "square", 0.22);
      tone(440, 0.65, 0.3, "square", 0.22);
    }
  } catch {
    /* ovoz shart emas */
  }
}

function focusById(id: string) {
  // Mobil va kompyuter ko'rinishida bir xil id li ikkita input bor — ko'rinib turganini olamiz.
  const all = Array.from(document.querySelectorAll<HTMLInputElement>(`[id="${id}"]`));
  const el = all.find((x) => x.offsetParent !== null) ?? null;
  el?.focus();
  el?.select();
}

function isTypingTarget(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
}

export default function PosPage() {
  const router = useRouter();
  const { staff, can, logout } = useStaff();
  const [checkedLogin, setCheckedLogin] = useState(false);

  const [products, setProducts] = useState<PosProduct[]>([]);
  const [customers, setCustomers] = useState<PosCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [todayCount, setTodayCount] = useState(0);
  const [storeName, setStoreName] = useState("Mega supermarket");

  // Savdo tablari localStorage'da saqlanadi - sahifa yangilansa yoki
  // kompyuter o'chib-yonsa ham kutib turgan savdolar yo'qolmaydi.
  const [tabs, setTabs] = useState<CartTab[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const saved = JSON.parse(localStorage.getItem(TABS_KEY) || "[]");
      if (Array.isArray(saved) && saved.length) return saved as CartTab[];
    } catch {
      /* buzilgan bo'lsa yangidan boshlaymiz */
    }
    return [newTab(1)];
  });
  const [activeId, setActiveId] = useState(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem(ACTIVE_KEY) || "";
  });
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [globalBonusPct, setGlobalBonusPct] = useState(0.5);
  // Mijozning bonus foizi: o'ziniki bo'lsa o'sha, bo'lmasa umumiy
  const bonusPctOf = (c: PosCustomer | null | undefined) => (c?.bonus_percent != null ? Number(c.bonus_percent) : globalBonusPct);

  const [scanValue, setScanValue] = useState("");
  const [productQuery, setProductQuery] = useState("");
  const [customerQuery, setCustomerQuery] = useState("");
  const [padTarget, setPadTarget] = useState<"qty" | "customer">("qty");
  const [padBuffer, setPadBuffer] = useState("");
  const [editQuick, setEditQuick] = useState(false);

  const [showPayment, setShowPayment] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [editCustomer, setEditCustomer] = useState<PosCustomer | null>(null);
  const [debtCustomer, setDebtCustomer] = useState<PosCustomer | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [lastSale, setLastSale] = useState<LastSale | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  const [showFreeItem, setShowFreeItem] = useState(false);
  const [showCustomerSheet, setShowCustomerSheet] = useState(false);
  const [editQtyKey, setEditQtyKey] = useState<string | null>(null);
  // Telefon / kichik ekran — alohida, qulay ko'rinish
  const [isMobile, setIsMobile] = useState(() => typeof window !== "undefined" && window.innerWidth < 820);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 820);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const scanRef = useRef<HTMLInputElement>(null);
  const lastSaleRef = useRef<LastSale | null>(null);
  useEffect(() => {
    lastSaleRef.current = lastSale;
  }, [lastSale]);

  // To'lovdan keyingi oyna 15 soniyadan keyin o'zi yopiladi
  const OVERLAY_SECONDS = 15;
  const [overlayLeft, setOverlayLeft] = useState(OVERLAY_SECONDS);
  const lastSaleId = lastSale?.id ?? null;
  useEffect(() => {
    if (lastSaleId == null) return;
    let left = OVERLAY_SECONDS;
    setOverlayLeft(left);
    const t = setInterval(() => {
      left -= 1;
      setOverlayLeft(left);
      if (left <= 0) {
        clearInterval(t);
        setLastSale(null);
      }
    }, 1000);
    return () => clearInterval(t);
  }, [lastSaleId]);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // --- Smena (교대) ---
  const [shift, setShift] = useState<PosShift | null>(null);
  const [shiftReady, setShiftReady] = useState(false); // jadval bor va yuklandi
  const [shiftLoaded, setShiftLoaded] = useState(false);
  const [shiftClosing, setShiftClosing] = useState(false);
  const [closedShift, setClosedShift] = useState<PosShift | null>(null);
  const [foreignOk, setForeignOkState] = useState(false);
  // "Shu smenada ishlash" tanlovi shu brauzer oynasi yopilguncha eslab qolinadi
  const setForeignOk = (v: boolean) => {
    setForeignOkState(v);
    try {
      if (v && shift) sessionStorage.setItem("megaShiftJoin", String(shift.id));
      if (!v) sessionStorage.removeItem("megaShiftJoin");
    } catch {
      /* shart emas */
    }
  };
  useEffect(() => {
    fetchOpenShift().then(({ shift: s, ready }) => {
      setShift(s);
      setShiftReady(ready);
      setShiftLoaded(true);
      let joined = false;
      try {
        joined = !!s && sessionStorage.getItem("megaShiftJoin") === String(s.id);
      } catch {
        /* shart emas */
      }
      // Telefondan (zaxira kassa) — ochiq smenaga so'ramasdan qo'shiladi
      if (s && (joined || window.innerWidth < 820)) setForeignOkState(true);
    });
  }, []);
  const foreignShift = !!shift && !!staff && shift.staff_id !== staff.id && !foreignOk;
  const needOpen = shiftReady && shiftLoaded && !shift && !closedShift;
  const shiftBlocking = needOpen || foreignShift || shiftClosing || !!closedShift;

  // --- Kirish tekshiruvi (boshqa admin sahifalari kabi) ---
  useEffect(() => {
    if (localStorage.getItem("adminLoggedIn") !== "true") router.push("/admin");
    else setCheckedLogin(true);
  }, [router]);

  useEffect(() => {
    if (tabs.length) {
      localStorage.setItem(TABS_KEY, JSON.stringify(tabs));
      localStorage.setItem(ACTIVE_KEY, activeId);
    }
  }, [tabs, activeId]);

  const showToast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    setToast({ text, kind });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), kind === "error" ? 3500 : 1800);
  }, []);

  const focusScan = useCallback(() => {
    setTimeout(() => scanRef.current?.focus(), 0);
  }, []);

  // Tarozi (CL5500) ro'yxati va yorliq formati
  const [scaleItems, setScaleItems] = useState<ScaleItem[]>([]);
  const [scaleFormats, setScaleFormats] = useState("");

  // --- Ma'lumotlarni yuklash ---
  const loadData = useCallback(async () => {
    try {
      const [prods, custs, countRes, settingsRes] = await Promise.all([
        fetchAllRows<PosProduct>("products", "id", true),
        fetchAllRows<PosCustomer>("profiles", "created_at", false),
        supabase
          .from("pos_sales")
          .select("id", { count: "exact", head: true })
          .neq("status", "cancelled")
          .gte("created_at", seoulDateToUTCISOStart(todaySeoulDateKey())),
        supabase.from("pos_settings").select("store_name, bonus_percent").eq("id", 1).maybeSingle(),
      ]);
      if (settingsRes.data?.store_name) setStoreName(settingsRes.data.store_name);
      if (settingsRes.data?.bonus_percent != null) setGlobalBonusPct(Number(settingsRes.data.bonus_percent) || 0);
      fetchScaleData().then((d) => {
        setScaleItems(d.items);
        setScaleFormats(d.formats);
      });
      setProducts(prods);
      setCustomers(custs);
      setTodayCount(countRes.count || 0);
      setLoadError(countRes.error ? "Bazada POS jadvallari topilmadi — supabase_migration_pos.sql ni ishga tushiring." : "");
    } catch (e) {
      console.error(e);
      setLoadError("Ma'lumotlarni yuklab bo'lmadi. Internetni tekshiring.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!checkedLogin) return;
    loadData();
    const t = setInterval(loadData, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, [checkedLogin, loadData]);

  const barcodeMap = useMemo(() => {
    const m = new Map<string, PosProduct>();
    for (const p of products) {
      for (const code of String(p.product_code || "").split(/[,;\s]+/)) {
        if (code) m.set(code, p);
      }
    }
    return m;
  }, [products]);

  const quickProducts = useMemo(
    () =>
      products
        .filter((p) => p.pos_quick)
        .sort((a, b) => (a.pos_quick_order ?? 9999) - (b.pos_quick_order ?? 9999) || a.name.localeCompare(b.name)),
    [products]
  );

  const active = tabs.find((t) => t.id === activeId) || tabs[0];
  const totals = active ? cartTotals(active) : null;

  // --- Mijoz ekrani (ikkinchi monitor) bilan aloqa ---
  const channelRef = useRef<BroadcastChannel | null>(null);
  const displayStateRef = useRef<DisplayMessage | null>(null);
  const displayState: DisplayMessage | null =
    active && totals
      ? {
          type: "state",
          lines: active.lines.map((l) => ({
            key: l.key,
            name: l.name,
            qty: l.qty,
            unitPrice: l.unitPrice,
            total: lineTotal(l),
            discount: Math.round(l.unitPrice * l.qty) - lineTotal(l),
          })),
          subtotal: totals.subtotal,
          discount: totals.itemDiscount + totals.customerDiscount,
          total: totals.total,
          count: totals.count,
          customer: active.customer
            ? {
                name: active.customer.name,
                discountPct: Number(active.customer.discount_percent) || 0,
                bonus: Number(active.customer.bonus_balance) || 0,
              }
            : null,
        }
      : null;
  const displayKey = JSON.stringify(displayState);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(DISPLAY_CHANNEL);
    channelRef.current = ch;
    ch.onmessage = (e: MessageEvent<DisplayMessage>) => {
      if (e.data?.type === "hello" && displayStateRef.current) ch.postMessage(displayStateRef.current);
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, []);

  useEffect(() => {
    displayStateRef.current = displayState;
    if (displayState) channelRef.current?.postMessage(displayState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayKey]);

  const openCustomerDisplay = async () => {
    const desk = desktopBridge();
    if (desk) {
      // Desktop dasturda — mijoz ekrani o'zi ikkinchi monitorda ochiladi
      await desk.openCustomerDisplay();
      focusScan();
      return;
    }
    const url = "/admin/pos/ekran";
    let features = "popup,width=1280,height=800";
    // Chrome'da ruxsat berilsa, oynani avtomatik ravishda ikkinchi monitorga qo'yamiz
    try {
      const w = window as unknown as {
        getScreenDetails?: () => Promise<{ screens: { isPrimary: boolean; availLeft: number; availTop: number; availWidth: number; availHeight: number }[] }>;
      };
      if (w.getScreenDetails) {
        const details = await w.getScreenDetails();
        const other = details.screens.find((sc) => !sc.isPrimary);
        if (other) {
          features = `popup,left=${other.availLeft},top=${other.availTop},width=${other.availWidth},height=${other.availHeight}`;
        }
      }
    } catch {
      /* ruxsat berilmasa - oddiy oyna ochiladi, qo'lda suriladi */
    }
    window.open(url, "megaPosDisplay", features);
    focusScan();
  };

  const updateActive = useCallback(
    (fn: (t: CartTab) => CartTab) => {
      setTabs((prev) => prev.map((t) => (t.id === (active?.id ?? "") ? fn(t) : t)));
    },
    [active?.id]
  );

  // --- Savatga qo'shish ---
  const addProduct = useCallback(
    (p: PosProduct, qty = 1, priceOverride?: number) => {
      const unitPrice = priceOverride ?? productPrice(p);
      let selected = "";
      updateActive((t) => {
        const existing = priceOverride == null ? t.lines.find((l) => l.productId === p.id && l.unitPrice === unitPrice) : undefined;
        if (existing) {
          selected = existing.key;
          return { ...t, lines: t.lines.map((l) => (l.key === existing.key ? { ...l, qty: l.qty + qty } : l)) };
        }
        const line: CartLine = {
          key: Math.random().toString(36).slice(2),
          productId: p.id,
          name: p.name,
          barcode: p.product_code || null,
          unitPrice,
          qty,
          discountWon: 0,
          discountPct: 0,
        };
        selected = line.key;
        return { ...t, lines: [...t.lines, line] };
      });
      setTimeout(() => setSelectedKey(selected), 0);
      setPadTarget("qty");
      setPadBuffer("");
      setLastSale(null);
      beep(true);
    },
    [updateActive]
  );

  // Narxi qo'lda yoziladigan "Mahsulot" (shtrix-kodsiz tovar uchun)
  const addCustomLine = (name: string, unitPrice: number, qty = 1) => {
    const line: CartLine = {
      key: Math.random().toString(36).slice(2),
      productId: null,
      name: name.trim() || "Mahsulot",
      barcode: null,
      unitPrice,
      qty,
      discountWon: 0,
      discountPct: 0,
    };
    updateActive((t) => ({ ...t, lines: [...t.lines, line] }));
    setTimeout(() => setSelectedKey(line.key), 0);
    setLastSale(null);
    beep(true);
  };

  // Pul tortmasi (faqat "Mega Kassa" desktop dasturida)
  const hasDrawer = typeof window !== "undefined" && !!desktopBridge()?.openDrawer;
  const openDrawer = (reason: "manual" | "cash") => {
    desktopBridge()
      ?.openDrawer?.(reason)
      .then((r) => {
        if (!r.ok && reason === "manual") showToast("Tortma ochilmadi: " + (r.error || "printer xatosi"), "error");
      });
  };

  // Shtrix-kod bo'yicha mahsulotni topib savatga qo'shadi (skaner va kamera uchun umumiy)
  const scanCode = (raw: string): { ok: boolean; label: string } => {
    if (!raw.trim()) return { ok: false, label: "" };
    // Skaner qo'shgan "F"/"]E0" kabi belgilarni tozalab ham qidiramiz
    const { item: p, code } = lookupScan(barcodeMap, raw);
    if (p) {
      addProduct(p);
      return { ok: true, label: `${p.name} — ${won(productPrice(p))}` };
    }
    // Tarozi yorlig'i: shtrix-kod ichidan PLU va narx olinadi
    const sc = parseScaleCode(code, parseFormats(scaleFormats));
    if (sc && sc.price != null) {
      const it = findScaleItem(scaleItems, sc);
      const linked = it?.product_id != null ? products.find((x) => x.id === it.product_id) : undefined;
      if (linked) {
        addProduct(linked, 1, sc.price);
        return { ok: true, label: `⚖ ${linked.name} — ${won(sc.price)}` };
      }
      const name = it ? it.name : `Tarozi PLU ${sc.plu}`;
      const line: CartLine = {
        key: Math.random().toString(36).slice(2),
        productId: null,
        name,
        barcode: code,
        unitPrice: sc.price,
        qty: 1,
        discountWon: 0,
        discountPct: 0,
      };
      updateActive((t) => ({ ...t, lines: [...t.lines, line] }));
      setTimeout(() => setSelectedKey(line.key), 0);
      setLastSale(null);
      beep(true);
      return { ok: true, label: `⚖ ${name} — ${won(sc.price)}` };
    }
    beep(false);
    return { ok: false, label: `Shtrix-kod topilmadi: ${code}` };
  };

  const handleScan = (raw: string) => {
    setScanValue("");
    const r = scanCode(raw);
    if (!r.ok && r.label) showToast(r.label, "error");
  };

  const updateLine = (key: string, patch: Partial<CartLine>) =>
    updateActive((t) => ({ ...t, lines: t.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));

  const removeLine = (key: string) => {
    updateActive((t) => ({ ...t, lines: t.lines.filter((l) => l.key !== key) }));
    if (selectedKey === key) setSelectedKey(null);
    focusScan();
  };

  // --- Klaviatura bilan boshqarish ---
  // ↑/↓ — qator tanlash, son + Enter — tanlangan qator miqdori,
  // Delete — qatorni o'chirish, +/− — miqdorni 1 taga o'zgartirish, Esc — bekor.
  // Skaner juda tez "yozadi" (belgilar orasi ~5–30 ms), odam esa sekin —
  // shu farq bo'yicha shtrix-kod va qo'lda terilgan miqdor ajratiladi.
  const navKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false);
  const typingStats = useRef<{ first: number; last: number; count: number }>({ first: 0, last: 0, count: 0 });

  const moveSelection = (dir: -1 | 1) => {
    const lines = active?.lines || [];
    if (!lines.length) return;
    const idx = lines.findIndex((l) => l.key === selectedKey);
    const next = idx < 0 ? (dir === 1 ? 0 : lines.length - 1) : Math.min(Math.max(idx + dir, 0), lines.length - 1);
    setSelectedKey(lines[next].key);
    setPadTarget("qty");
    setPadBuffer("");
  };

  const changeSelectedQty = (delta: number) => {
    const line = active?.lines.find((l) => l.key === selectedKey);
    if (!line) return;
    const q = Math.round((line.qty + delta) * 1000) / 1000;
    if (q <= 0) removeSelected();
    else updateLine(line.key, { qty: q });
  };

  const removeSelected = () => {
    const lines = active?.lines || [];
    const idx = lines.findIndex((l) => l.key === selectedKey);
    if (idx < 0) return;
    const next = lines[idx + 1] || lines[idx - 1] || null;
    updateActive((t) => ({ ...t, lines: t.lines.filter((l) => l.key !== lines[idx].key) }));
    setSelectedKey(next ? next.key : null);
  };

  // Shtrix maydonida Enter bosilganda: tez terilgan bo'lsa — shtrix-kod;
  // sekin terilgan kichik son bo'lsa va qator tanlangan bo'lsa — miqdor.
  const submitScanField = () => {
    const raw = scanValue.trim();
    const st = typingStats.current;
    const avg = st.count > 1 ? (st.last - st.first) / (st.count - 1) : 999;
    const fromScanner = st.count >= 4 && avg < 40;
    typingStats.current = { first: 0, last: 0, count: 0 };
    const qtyLike = /^\d{1,3}([.,]\d{1,3})?$/.test(raw);
    if (!fromScanner && qtyLike && selectedKey && active?.lines.some((l) => l.key === selectedKey)) {
      const v = parseFloat(raw.replace(",", "."));
      setScanValue("");
      if (v > 0) updateLine(selectedKey, { qty: v });
      else removeSelected();
      return;
    }
    handleScan(raw);
  };

  // true qaytarsa — tugma ishlatildi
  const handleNavKey = (e: React.KeyboardEvent | KeyboardEvent, fieldEmpty: boolean) => {
    if (e.key === "ArrowDown") moveSelection(1);
    else if (e.key === "ArrowUp") moveSelection(-1);
    else if ((e.key === "Delete" || e.key === "Backspace") && fieldEmpty) removeSelected();
    else if ((e.key === "+" || e.key === "Add") && fieldEmpty && selectedKey) changeSelectedQty(1);
    else if ((e.key === "-" || e.key === "Subtract") && fieldEmpty && selectedKey) changeSelectedQty(-1);
    else if (e.key === "Escape" && fieldEmpty) setSelectedKey(null);
    else return false;
    e.preventDefault();
    return true;
  };

  useEffect(() => {
    navKeyRef.current = (e: KeyboardEvent) => ["ArrowUp", "ArrowDown", "Delete", "Backspace"].includes(e.key) && handleNavKey(e, true);
  });

  // Tanlangan qator ko'rinib tursin (ro'yxat uzun bo'lsa)
  useEffect(() => {
    if (selectedKey) document.getElementById("line-" + selectedKey)?.scrollIntoView({ block: "nearest" });
  }, [selectedKey]);

  // --- Tablar ---
  const addTab = () => {
    const n = Math.max(0, ...tabs.map((t) => t.number)) + 1;
    const t = newTab(n);
    setTabs((prev) => [...prev, t]);
    setActiveId(t.id);
    setSelectedKey(null);
    setLastSale(null);
    focusScan();
  };

  const closeTab = (id: string) => {
    const t = tabs.find((x) => x.id === id);
    if (t && t.lines.length && !confirm(`"Savdo ${t.number}" dagi ${t.lines.length} ta mahsulot o'chirilsinmi?`)) return;
    setTabs((prev) => {
      const rest = prev.filter((x) => x.id !== id);
      const next = rest.length ? rest : [newTab(1)];
      if (id === activeId || !rest.length) setActiveId(next[next.length - 1].id);
      return next;
    });
    focusScan();
  };

  // --- Mijozlar ---
  const customerResults = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return [];
    const digits = q.replace(/\D/g, "");
    const isDigits = digits.length > 0 && digits.length === q.replace(/\s/g, "").length;
    return customers
      .filter((c) => (isDigits ? (c.phone || "").includes(digits) : (c.name || "").toLowerCase().includes(q)))
      .sort((a, b) => {
        if (!isDigits) return a.name.localeCompare(b.name);
        return Number((b.phone || "").endsWith(digits)) - Number((a.phone || "").endsWith(digits));
      })
      .slice(0, 40);
  }, [customers, customerQuery]);

  const setCustomer = (c: PosCustomer | null) => {
    updateActive((t) => ({ ...t, customer: c }));
    setCustomerQuery("");
    setPadTarget("qty");
    focusScan();
  };

  const upsertCustomer = (c: PosCustomer) => {
    setCustomers((prev) => (prev.some((x) => x.id === c.id) ? prev.map((x) => (x.id === c.id ? { ...x, ...c } : x)) : [c, ...prev]));
    setTabs((prev) => prev.map((t) => (t.customer?.id === c.id ? { ...t, customer: { ...t.customer, ...c } } : t)));
  };

  // --- Mahsulot qidiruv ---
  const productResults = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    return products
      .filter((p) => {
        const hay = `${p.name} ${p.product_code || ""}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 30);
  }, [products, productQuery]);

  const toggleQuick = async (p: PosProduct) => {
    const next = !p.pos_quick;
    const order = next ? Math.max(0, ...quickProducts.map((x) => x.pos_quick_order ?? 0)) + 1 : null;
    const { error } = await supabase.from("products").update({ pos_quick: next, pos_quick_order: order }).eq("id", p.id);
    if (error) return showToast("Saqlanmadi: " + error.message, "error");
    setProducts((prev) => prev.map((x) => (x.id === p.id ? { ...x, pos_quick: next, pos_quick_order: order } : x)));
    showToast(next ? `"${p.name}" tez tugmalarga qo'shildi` : `"${p.name}" tez tugmalardan olindi`);
  };

  // --- Raqamli klaviatura ---
  const selectedLine = active?.lines.find((l) => l.key === selectedKey) || null;
  // Qator tanlangan va shtrix maydonida kichik son (1–3 xona) — Enter miqdorni o'zgartiradi
  const qtyMode = !!selectedLine && /^\d{1,3}([.,]\d{1,3})?$/.test(scanValue.trim());

  const pressPad = (k: string) => {
    if (padTarget === "customer") {
      if (k === "C") setCustomerQuery("");
      else if (k === "⌫") setCustomerQuery((q) => q.slice(0, -1));
      else if (k === "✓") {
        if (customerResults[0]) setCustomer(customerResults[0]);
      } else setCustomerQuery((q) => q + k);
      return;
    }
    if (k === "C") return setPadBuffer("");
    if (k === "⌫") return setPadBuffer((b) => b.slice(0, -1));
    if (k === "✓") {
      const v = parseFloat(padBuffer);
      if (selectedLine && v > 0) updateLine(selectedLine.key, { qty: v });
      setPadBuffer("");
      focusScan();
      return;
    }
    if (k === "." && padBuffer.includes(".")) return;
    setPadBuffer((b) => (b + k).slice(0, 8));
  };

  // --- To'lov ---
  const openPayment = useCallback(() => {
    if (!active?.lines.length) return;
    if (shiftReady && !shift) return;
    setShowPayment(true);
  }, [active?.lines.length, shiftReady, shift]);

  const handlePaid = async (r: PaymentResult) => {
    if (!active || !totals) return;
    setBusy(true);
    const c = active.customer;
    const p_sale = {
      customer_id: c?.id ?? null,
      customer_name: c?.name ?? null,
      customer_phone: c?.phone ?? null,
      subtotal: totals.subtotal,
      item_discount: totals.itemDiscount,
      customer_discount: totals.customerDiscount,
      bonus_used: r.bonusUsed,
      total: r.total,
      payment_method: r.method,
      cash_received: r.cashReceived,
      change_amount: r.change,
      paid_cash: r.paid?.cash ?? 0,
      paid_card: r.paid?.card ?? 0,
      paid_transfer: r.paid?.transfer ?? 0,
      cashier: staff?.name ?? null,
    };
    const p_items = active.lines.map((l) => ({
      product_id: l.productId,
      product_name: l.name,
      barcode: l.barcode,
      quantity: l.qty,
      unit_price: l.unitPrice,
      discount: l.unitPrice * l.qty - lineTotal(l),
      line_total: lineTotal(l),
    }));
    const { data, error } = await supabase.rpc("pos_create_sale", { p_sale, p_items });
    setBusy(false);
    if (error) {
      beep(false);
      alert("Savdo saqlanmadi: " + error.message);
      return;
    }
    const res = data as { sale_id: number; bonus_earned: number };
    if (c) {
      upsertCustomer({
        ...c,
        bonus_balance: Math.max(0, (Number(c.bonus_balance) || 0) - r.bonusUsed + (Number(res.bonus_earned) || 0)),
        debt_balance: (Number(c.debt_balance) || 0) + (r.method === "debt" ? r.total : 0),
      });
    }
    const sold = new Map<number, number>();
    for (const l of active.lines) if (l.productId) sold.set(l.productId, (sold.get(l.productId) || 0) + l.qty);
    setProducts((prev) => prev.map((p) => (sold.has(p.id) ? { ...p, stock: Math.max(0, (Number(p.stock) || 0) - (sold.get(p.id) || 0)) } : p)));

    setLastSale({
      id: res.sale_id,
      total: r.total,
      change: r.change,
      method: PAYMENT_LABELS[r.method],
      bonusEarned: Number(res.bonus_earned) || 0,
      customer: c?.name ?? null,
      printed: false,
      receipt: {
        saleId: res.sale_id,
        createdAt: new Date().toISOString(),
        storeName,
        lines: active.lines.map((l) => ({ name: l.name, qty: l.qty, unitPrice: l.unitPrice, total: lineTotal(l) })),
        subtotal: totals.subtotal,
        itemDiscount: totals.itemDiscount,
        customerDiscount: totals.customerDiscount,
        bonusUsed: r.bonusUsed,
        total: r.total,
        method: PAYMENT_LABELS[r.method],
        cashReceived: r.cashReceived,
        change: r.change,
        parts: r.paid
          ? [
              { label: "Naqd", amount: r.paid.cash },
              { label: "Karta", amount: r.paid.card },
              { label: "O'tkazma", amount: r.paid.transfer },
            ].filter((x) => x.amount > 0)
          : undefined,
        customerName: c?.name ?? null,
        bonusEarned: Number(res.bonus_earned) || 0,
      },
    });
    if (r.method === "cash" || (r.paid?.cash ?? 0) > 0) openDrawer("cash");
    channelRef.current?.postMessage({
      type: "paid",
      total: r.total,
      change: r.change,
      bonusEarned: Number(res.bonus_earned) || 0,
      method: PAYMENT_LABELS[r.method],
      customerName: c?.name ?? null,
    } satisfies DisplayMessage);
    setTodayCount((n) => n + 1);
    setShowPayment(false);
    setSelectedKey(null);
    // Yopilgan savdo tabini olib tashlaymiz (boshqa kutib turgan tablar qoladi)
    setTabs((prev) => {
      const rest = prev.filter((t) => t.id !== active.id);
      const next = rest.length ? rest : [newTab(1)];
      setActiveId(next[0].id);
      return next;
    });
    beep(true);
    focusScan();
  };

  // F tugmalari uchun eng so'nggi funksiyalar (effekt qayta ulanmasin)
  const openDrawerRef = useRef(openDrawer);
  const addTabRef = useRef(addTab);
  const hasDrawerRef = useRef(hasDrawer);
  useEffect(() => {
    openDrawerRef.current = openDrawer;
    addTabRef.current = addTab;
    hasDrawerRef.current = hasDrawer;
  });

  // --- Klaviatura: F2 = to'lov, skaner har doim shtrix maydoniga tushsin ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (showPayment || showHistory || showNewCustomer || editCustomer || debtCustomer || showFreeItem || shiftBlocking) return;
      // F tugmalari: F2 to'lov, F3 mahsulot qidirish, F4 mijoz qidirish,
      // F6 erkin narxli mahsulot, F7 tarix, F8 pul tortmasi, F9 yangi savdo
      const fkeys: Record<string, () => void> = {
        F2: openPayment,
        F3: () => focusById("pos-product-search"),
        F4: () => focusById("pos-customer-search"),
        F6: () => setShowFreeItem(true),
        F7: () => setShowHistory(true),
        F8: () => hasDrawerRef.current && openDrawerRef.current("manual"),
        F9: () => addTabRef.current(),
      };
      if (fkeys[e.key]) {
        e.preventDefault();
        fkeys[e.key]();
        return;
      }
      if (lastSaleRef.current) setLastSale(null);
      if (!isTypingTarget(document.activeElement) && navKeyRef.current(e)) return;
      if (!isTypingTarget(document.activeElement) && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        scanRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showPayment, showHistory, showNewCustomer, editCustomer, debtCustomer, showFreeItem, shiftBlocking, openPayment]);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.();
  };

  if (!checkedLogin || !active || !totals) {
    return <div className="h-screen flex items-center justify-center text-gray-500">Yuklanmoqda...</div>;
  }

  const customer = active.customer;
  const padKeys = ["1", "2", "3", "⌫", "4", "5", "6", "C", "7", "8", "9", ".", "0", "00", "010", "✓"];

  const overlays = (
    <>
      {lastSale && !showPayment && (
        <div className="fixed inset-0 z-40 bg-black/40 flex items-center justify-center" onClick={() => { setLastSale(null); focusScan(); }}>
          <div className="bg-white rounded-3xl shadow-2xl px-12 py-8 text-center min-w-[460px]">
            <div className="text-5xl mb-2">✅</div>
            <div className="text-lg text-gray-500">
              Chek #{lastSale.id} · {lastSale.method}
              {lastSale.customer ? ` · ${lastSale.customer}` : ""}
            </div>
            <div className="text-3xl font-bold mt-1">{won(lastSale.total)}</div>
            {lastSale.change != null && lastSale.change > 0 && (
              <div className="mt-4 rounded-3xl bg-green-50 px-10 py-4">
                <div className="text-gray-500">Qaytim</div>
                <div className="text-7xl font-black text-green-700">{won(lastSale.change)}</div>
              </div>
            )}
            {lastSale.bonusEarned > 0 && <div className="mt-3 text-green-700 text-lg">🎁 Bonus yozildi: {won(lastSale.bonusEarned)}</div>}
            <div className="mt-6 flex gap-3 justify-center">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  printReceipt(lastSale.receipt);
                  setLastSale({ ...lastSale, printed: true });
                  focusScan();
                  setTimeout(() => scanRef.current?.focus(), 600);
                }}
                className="h-16 px-8 rounded-2xl bg-gray-900 text-white text-xl font-bold shadow active:scale-95"
              >
                🧾 {lastSale.printed ? "Yana chek chiqarish" : "Chek chiqarish"}
              </button>
            </div>
            <div className="mt-4 text-sm text-gray-400">
              Keyingi mahsulotni skanerlasangiz — yangi savdo boshlanadi. Oyna {overlayLeft} soniyadan keyin o&apos;zi yopiladi.
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed top-20 left-1/2 -translate-x-1/2 z-[60] px-6 py-3 rounded-2xl shadow-xl text-lg font-semibold ${
            toast.kind === "error" ? "bg-red-600 text-white" : "bg-gray-900 text-white"
          }`}
        >
          {toast.text}
        </div>
      )}

      {loading && <div className="fixed bottom-4 left-4 bg-white rounded-xl shadow px-4 py-2 text-sm text-gray-500">Mahsulotlar yuklanmoqda...</div>}

      {showPayment && (
        <PaymentModal
          total={totals.total}
          customer={customer}
          busy={busy}
          onClose={() => {
            setShowPayment(false);
            focusScan();
          }}
          onConfirm={handlePaid}
        />
      )}
      {showHistory && (
        <HistoryModal
          storeName={storeName}
          canCancel={can("pos_cancel")}
          staffName={staff?.name ?? null}
          onClose={() => {
            setShowHistory(false);
            focusScan();
          }}
          onChanged={loadData}
        />
      )}
      {showNewCustomer && (
        <NewCustomerModal
          onClose={() => setShowNewCustomer(false)}
          onCreated={(c) => {
            upsertCustomer(c);
            setCustomer(c);
            setShowNewCustomer(false);
            setShowCustomerSheet(false);
            showToast(`${c.name} tanlandi`);
          }}
        />
      )}
      {editCustomer && (
        <EditDiscountModal
          customer={editCustomer}
          globalBonusPct={globalBonusPct}
          onClose={() => setEditCustomer(null)}
          onSaved={(c) => {
            upsertCustomer(c);
            setEditCustomer(null);
          }}
        />
      )}
      {debtCustomer && (
        <DebtModal
          customer={debtCustomer}
          onClose={() => {
            setDebtCustomer(null);
            focusScan();
          }}
          onChanged={(d) => upsertCustomer({ ...debtCustomer, debt_balance: d })}
        />
      )}
      {showCamera && <PosCameraScanner onScan={scanCode} onClose={() => setShowCamera(false)} />}
      {showFreeItem && (
        <FreeItemModal
          onClose={() => {
            setShowFreeItem(false);
            focusScan();
          }}
          onAdd={(name, price, qty) => {
            addCustomLine(name, price, qty);
            setShowFreeItem(false);
            focusScan();
          }}
        />
      )}

      {/* Smena oynalari — ular turganda kassa ishlamaydi */}
      {needOpen && (
        <OpenShiftModal
          staffId={staff?.id ?? null}
          staffName={staff?.name ?? null}
          onOpened={(s) => {
            setShift(s);
            setForeignOk(false);
            focusScan();
          }}
          onLogout={() => logout({ stay: true })}
        />
      )}
      {foreignShift && shift && !shiftClosing && (
        <ForeignShiftModal
          shift={shift}
          onCloseIt={() => setShiftClosing(true)}
          onContinue={() => {
            setForeignOk(true);
            focusScan();
          }}
          onLogout={() => logout({ stay: true })}
        />
      )}
      {shiftClosing && shift && (
        <CloseShiftModal
          shift={shift}
          closedBy={staff?.name ?? null}
          openItems={tabs.reduce((n, t) => n + t.lines.length, 0)}
          onCancel={foreignShift ? () => setShiftClosing(false) : () => { setShiftClosing(false); focusScan(); }}
          onClosed={(s) => {
            setShiftClosing(false);
            setShift(null);
            setClosedShift(s);
          }}
        />
      )}
      {closedShift && (
        <ShiftClosedModal
          shift={closedShift}
          showDiff={can("reports")}
          onPrint={() => printHtml80(shiftReceiptHtml(closedShift, storeName, false))}
          onFinish={() => {
            setClosedShift(null);
            logout({ stay: true });
          }}
        />
      )}
    </>
  );

  // ===================== TELEFON KO'RINISHI =====================
  if (isMobile) {
    return (
      <div className="pos-shell min-h-screen bg-slate-100 text-gray-900 flex flex-col select-none">
        {/* Yuqori panel */}
        <header className="sticky top-0 z-30 bg-white border-b border-gray-200 px-3 pt-2 pb-2 space-y-2">
          <div className="flex items-center gap-2">
            <button onClick={() => router.push("/admin")} className="w-10 h-10 rounded-xl bg-gray-100 text-lg">‹</button>
            <div className="flex items-baseline gap-1">
              <span className="text-xl font-black text-green-700">MEGA</span>
              <span className="text-xs font-bold text-gray-400">POS</span>
            </div>
            <div className="flex-1" />
            <button onClick={() => setShowHistory(true)} className="h-10 px-3 rounded-xl bg-gray-100 font-semibold text-sm">
              🕘 {todayCount}
            </button>
            <button onClick={() => setShowNewCustomer(true)} className="h-10 px-3 rounded-xl bg-gray-100 font-semibold text-sm">
              👤+
            </button>
            {shift && (
              <button onClick={() => setShiftClosing(true)} title="Smenani yopish" className="h-10 px-3 rounded-xl bg-gray-100 font-semibold text-sm">
                🔒
              </button>
            )}
          </div>
          <div className="flex gap-2 overflow-x-auto -mx-1 px-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  setActiveId(t.id);
                  setSelectedKey(null);
                }}
                onDoubleClick={() => closeTab(t.id)}
                className={`h-9 px-3 rounded-xl whitespace-nowrap text-sm font-semibold border-2 ${
                  t.id === active.id ? "border-blue-500 bg-blue-50 text-blue-800" : "border-transparent bg-gray-100 text-gray-600"
                }`}
              >
                Savdo {t.number}
                {t.lines.length > 0 && <span className="ml-1 text-xs px-1.5 rounded-full bg-blue-600 text-white">{t.lines.length}</span>}
              </button>
            ))}
            <button onClick={addTab} className="h-9 px-3 rounded-xl whitespace-nowrap text-sm font-semibold border-2 border-dashed border-blue-300 text-blue-700">
              + Yangi
            </button>
            {active.lines.length > 0 && (
              <button onClick={() => closeTab(active.id)} className="h-9 px-3 rounded-xl whitespace-nowrap text-sm text-red-600 bg-red-50">
                ✕ Tozalash
              </button>
            )}
          </div>
        </header>

        <section className="flex-1 p-3 space-y-3 pb-40">
          {/* Mijoz */}
          <button
            onClick={() => setShowCustomerSheet(true)}
            className={`w-full rounded-2xl p-3 flex items-center gap-3 text-left ${customer ? "bg-green-50 border-2 border-green-500" : "bg-white border"}`}
          >
            <div className="w-10 h-10 rounded-full bg-green-100 text-green-700 flex items-center justify-center font-bold">
              {customer ? customer.name.charAt(0).toUpperCase() : "M"}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold truncate">{customer ? customer.name : "Mehmon"}</div>
              <div className="text-xs text-gray-500">
                {customer
                  ? `${Number(customer.discount_percent) ? `chegirma ${Number(customer.discount_percent)}% · ` : ""}bonus ${bonusPctOf(customer)}% (${num(customer.bonus_balance)})${Number(customer.debt_balance) > 0 ? ` · qarz ${num(customer.debt_balance)}` : ""}`
                  : "Mijoz tanlash uchun bosing"}
              </div>
            </div>
            <span className="text-gray-400">›</span>
          </button>

          {/* Skaner va qidiruv */}
          <div className="flex gap-2">
            <button onClick={() => setShowCamera(true)} className="h-14 px-5 rounded-2xl bg-blue-600 text-white text-lg font-bold shadow whitespace-nowrap">
              📷 Skaner
            </button>
            <div className="relative flex-1">
              <input
                id="pos-product-search"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                placeholder="🔍 Mahsulot nomi yoki kodi"
                className="w-full h-14 rounded-2xl border-2 px-3 text-base select-text"
              />
            </div>
          </div>
          {productResults.length > 0 && (
            <div className="bg-white rounded-2xl border max-h-[50vh] overflow-auto">
              {productResults.map((p) => (
                <button
                  key={p.id}
                  onClick={() => {
                    addProduct(p);
                    setProductQuery("");
                  }}
                  className="w-full flex items-center gap-2 px-3 py-3 border-b border-gray-200 text-left"
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold truncate">{p.name}</div>
                    <div className="text-xs text-gray-500">qoldiq: {p.stock ?? "—"}</div>
                  </div>
                  <div className="font-bold">{won(productPrice(p))}</div>
                </button>
              ))}
            </div>
          )}

          {/* Tez tugmalar */}
          {!productQuery && (
            <div className="grid grid-rows-2 grid-flow-col auto-cols-max gap-2 overflow-x-auto -mx-1 px-1 pb-1">
              <button
                onClick={() => setShowFreeItem(true)}
                className="row-span-2 shrink-0 h-full px-3 rounded-2xl border-2 border-dashed border-green-500 bg-green-50 text-green-800 text-sm font-bold text-left"
              >
                ➕ Mahsulot
                <span className="block text-xs font-normal">narxni yozish</span>
              </button>
              {quickProducts.map((p) => (
                <button key={p.id} onClick={() => addProduct(p)} className="shrink-0 h-14 max-w-[10rem] px-3 rounded-2xl bg-white border text-sm font-semibold text-left">
                  <span className="block truncate">{p.name}</span>
                  <span className="block text-xs font-normal text-gray-500">{won(productPrice(p))}</span>
                </button>
              ))}
            </div>
          )}

          {/* Savat */}
          {active.lines.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <div className="text-5xl mb-2">🛒</div>
              &quot;📷 Skaner&quot;ni bosib mahsulotlarni skanerlang
            </div>
          ) : (
            <div className="space-y-2">
              {active.lines.map((l) => (
                <div key={l.key} className="bg-white rounded-2xl border p-3">
                  <div className="flex items-start gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold leading-tight">{l.name}</div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        {won(l.unitPrice)}
                        {lineTotal(l) < Math.round(l.unitPrice * l.qty) && (
                          <span className="text-green-700"> · chegirma −{won(Math.round(l.unitPrice * l.qty) - lineTotal(l))}</span>
                        )}
                      </div>
                    </div>
                    <button onClick={() => removeLine(l.key)} title="O'chirish" aria-label="O'chirish" className="w-10 h-10 rounded-xl border-2 border-red-300 text-red-600 text-xl font-black leading-none">
                      ✕
                    </button>
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => (l.qty > 1 ? updateLine(l.key, { qty: Math.round((l.qty - 1) * 1000) / 1000 }) : removeLine(l.key))}
                        className="w-11 h-11 rounded-xl bg-gray-100 text-xl"
                      >
                        −
                      </button>
                      {editQtyKey === l.key ? (
                        <input
                          autoFocus
                          inputMode="decimal"
                          defaultValue={formatQty(l.qty)}
                          onBlur={(e) => {
                            const v = parseFloat(e.target.value.replace(",", "."));
                            if (v > 0) updateLine(l.key, { qty: v });
                            setEditQtyKey(null);
                          }}
                          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                          className="w-16 h-11 text-center rounded-xl border-2 font-bold select-text"
                        />
                      ) : (
                        <button onClick={() => setEditQtyKey(l.key)} className="w-16 h-11 rounded-xl border font-bold">
                          {formatQty(l.qty)}
                        </button>
                      )}
                      <button onClick={() => updateLine(l.key, { qty: Math.round((l.qty + 1) * 1000) / 1000 })} className="w-11 h-11 rounded-xl bg-gray-100 text-xl">
                        +
                      </button>
                    </div>
                    <div className="text-lg font-bold">{won(lineTotal(l))}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Pastki panel: jami va to'lov */}
        <footer
          className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-gray-200 px-3 pt-3"
          style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}
        >
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <div className="text-xs text-gray-500">
                {formatQty(totals.count)} dona
                {totals.itemDiscount + totals.customerDiscount > 0 && <> · chegirma −{won(totals.itemDiscount + totals.customerDiscount)}</>}
              </div>
              <div className="text-3xl font-black text-blue-700">{won(totals.total)}</div>
            </div>
            <button
              onClick={openPayment}
              disabled={!active.lines.length}
              className="h-14 px-8 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-xl font-bold shadow-lg"
            >
              To&apos;lov
            </button>
          </div>
        </footer>

        {/* Mijoz tanlash oynasi */}
        {showCustomerSheet && (
          <div className="fixed inset-0 z-40 bg-black/40 flex items-end" onClick={() => setShowCustomerSheet(false)}>
            <div
              className="bg-white w-full rounded-t-3xl max-h-[85vh] flex flex-col"
              style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-4 space-y-3 border-b border-gray-200">
                <div className="flex items-center justify-between">
                  <div className="text-lg font-bold">Mijoz tanlash</div>
                  <button onClick={() => setShowCustomerSheet(false)} className="w-10 h-10 rounded-xl bg-gray-100">✕</button>
                </div>
                <input
                  autoFocus
                  inputMode="search"
                  id="pos-customer-search"
            value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  placeholder="Telefon raqamining oxiri yoki ism"
                  className="w-full h-12 rounded-xl border-2 px-3 select-text"
                />
                {customer && (
                  <div className="flex gap-2">
                    <button onClick={() => setEditCustomer(customer)} className="flex-1 h-11 rounded-xl bg-gray-100 text-sm font-semibold">
                      Chegirma {Number(customer.discount_percent) || 0}% · Bonus {bonusPctOf(customer)}%
                    </button>
                    <button onClick={() => setDebtCustomer(customer)} className="flex-1 h-11 rounded-xl bg-red-50 text-red-700 text-sm font-semibold">
                      Qarz: {num(customer.debt_balance)}
                    </button>
                  </div>
                )}
              </div>
              <div className="flex-1 overflow-auto p-2">
                <button
                  onClick={() => {
                    setCustomer(null);
                    setShowCustomerSheet(false);
                  }}
                  className="w-full flex items-center gap-3 p-3 rounded-xl text-left"
                >
                  <div className="w-9 h-9 rounded-full bg-gray-200 flex items-center justify-center font-bold text-gray-500">M</div>
                  <div className="font-semibold">Mehmon (mijozsiz)</div>
                </button>
                {customerResults.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => {
                      setCustomer(c);
                      setShowCustomerSheet(false);
                    }}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl text-left ${customer?.id === c.id ? "bg-green-50" : ""}`}
                  >
                    <div className="w-9 h-9 rounded-full bg-green-100 text-green-700 flex items-center justify-center font-bold">
                      {(c.name || "?").charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-semibold truncate">{c.name}</div>
                      <div className="text-xs text-gray-500">{maskPhone(c.phone)}</div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="text-green-700">{Number(c.discount_percent) || 0}%</div>
                      {Number(c.debt_balance) > 0 && <div className="text-red-600">qarz {num(c.debt_balance)}</div>}
                    </div>
                  </button>
                ))}
                {customerQuery && customerResults.length === 0 && (
                  <div className="p-4 text-sm text-gray-500">
                    Topilmadi.{" "}
                    <button onClick={() => setShowNewCustomer(true)} className="text-green-700 font-semibold underline">
                      Yangi mijoz qo&apos;shish
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {overlays}
      </div>
    );
  }

  return (
    <div className="pos-shell h-screen flex flex-col bg-slate-100 text-gray-900 select-none overflow-hidden">
      {/* Yuqori panel */}
      <header className="flex items-center gap-2 xl:gap-3 px-3 xl:px-4 h-16 bg-white border-b border-gray-200 shrink-0 min-w-0">
        <div className="flex items-baseline gap-1 mr-2">
          <span className="text-2xl font-black text-green-700 tracking-tight">MEGA</span>
          <span className="text-sm font-bold text-gray-400">POS</span>
        </div>
        <button onClick={() => setShowNewCustomer(true)} title="Yangi mijoz" className="h-11 px-3 xl:px-4 rounded-xl border bg-white hover:bg-gray-50 font-semibold whitespace-nowrap">
          👤<span className="hidden xl:inline"> Yangi mijoz</span>
        </button>
        <button onClick={() => setShowHistory(true)} title="Tarix" className="h-11 px-3 xl:px-4 rounded-xl border bg-white hover:bg-gray-50 font-semibold whitespace-nowrap">
          🕘<span className="hidden xl:inline"> Tarix</span><kbd className="ml-1 px-1 rounded bg-gray-200 text-gray-500 text-[10px] font-mono align-middle">F7</kbd> <span className="ml-1 px-2 rounded-lg bg-blue-100 text-blue-700">{todayCount}</span>
        </button>
        <button
          onClick={() => setEditQuick((v) => !v)}
          title="Tez tugmalarni sozlash"
          className={`h-11 px-3 xl:px-4 rounded-xl border font-semibold whitespace-nowrap ${editQuick ? "bg-amber-100 border-amber-400" : "bg-white hover:bg-gray-50"}`}
        >
          📌<span className="hidden xl:inline"> Tez tugmalar</span>
        </button>
        <button onClick={openCustomerDisplay} title="Mijoz ekrani" className="h-11 px-3 xl:px-4 rounded-xl border bg-white hover:bg-gray-50 font-semibold whitespace-nowrap">
          📺<span className="hidden xl:inline"> Mijoz ekrani</span>
        </button>
        {hasDrawer && (
          <button
            onClick={() => {
              openDrawer("manual");
              focusScan();
            }}
            title="Pul tortmasini ochish"
            className="h-11 px-3 xl:px-4 rounded-xl border-2 border-amber-400 bg-amber-50 font-bold whitespace-nowrap active:scale-95"
          >
            💰<span className="hidden xl:inline"> Tortma</span><kbd className="ml-1 px-1 rounded bg-gray-200 text-gray-500 text-[10px] font-mono align-middle">F8</kbd>
          </button>
        )}
        <div className="flex-1" />
        {loadError && <span className="text-red-600 text-sm max-w-md truncate">{loadError}</span>}
        <button onClick={loadData} title="Yangilash" className="h-11 w-11 rounded-xl border bg-white">⟳</button>
        <button onClick={toggleFullscreen} title="To'liq ekran" className="h-11 w-11 rounded-xl border bg-white">⛶</button>
        {shift && (
          <button
            onClick={() => setShiftClosing(true)}
            title="Smenani yopish (pulni sanash va chiqish)"
            className="h-11 px-3 xl:px-4 rounded-xl border bg-white font-semibold whitespace-nowrap flex items-center gap-1"
          >
            🔒
            <span className="hidden xl:inline text-sm">
              {shift.staff_name} · {new Date(shift.opened_at).toLocaleTimeString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 5)}
            </span>
          </button>
        )}
        <button onClick={() => router.push("/admin")} className="h-11 px-3 xl:px-4 rounded-xl border bg-white text-red-600 font-semibold whitespace-nowrap">
          Chiqish
        </button>
      </header>

      <div className="flex-1 grid grid-cols-[minmax(0,1fr)_270px] xl:grid-cols-[minmax(0,1fr)_340px] min-h-0">
        {/* Chap tomon: savdo */}
        <section className="flex flex-col min-h-0 p-3 gap-3">
          {/* Tablar */}
          <div className="flex items-center gap-2 overflow-x-auto shrink-0">
            <button onClick={addTab} className="h-11 px-4 rounded-xl bg-white border-2 border-dashed border-blue-300 text-blue-700 font-semibold whitespace-nowrap">
              + Yangi savdo<kbd className="ml-1 px-1 rounded bg-gray-200 text-gray-500 text-[10px] font-mono align-middle">F9</kbd>
            </button>
            {tabs.map((t) => (
              <div
                key={t.id}
                className={`h-11 flex items-center rounded-xl border-2 whitespace-nowrap ${
                  t.id === active.id ? "border-blue-500 bg-blue-50 text-blue-800" : "border-transparent bg-white text-gray-600"
                }`}
              >
                <button
                  onClick={() => {
                    setActiveId(t.id);
                    setSelectedKey(null);
                    setLastSale(null);
                    focusScan();
                  }}
                  className="h-full pl-4 pr-2 font-semibold"
                >
                  Savdo {t.number}
                  {t.lines.length > 0 && <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-blue-600 text-white">{t.lines.length}</span>}
                  {t.customer && <span className="ml-2 text-xs text-gray-500">{t.customer.name}</span>}
                </button>
                <button onClick={() => closeTab(t.id)} className="h-full px-3 text-gray-400 hover:text-red-600">
                  ✕
                </button>
              </div>
            ))}
          </div>

          {/* Qidiruv va skaner */}
          <div className="grid grid-cols-2 gap-3 shrink-0 relative">
            <div className="relative">
              <input
                id="pos-product-search"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setProductQuery("");
                  if (e.key === "Enter" && productResults[0] && !editQuick) {
                    addProduct(productResults[0]);
                    setProductQuery("");
                    focusScan();
                  }
                }}
                placeholder="🔍 Mahsulot qidirish (nomi yoki kodi)…  F3"
                className="w-full h-14 rounded-2xl border-2 border-gray-200 focus:border-green-600 outline-none px-4 text-lg bg-white select-text"
              />
              {productResults.length > 0 && (
                <div className="absolute z-30 top-16 left-0 right-0 bg-white rounded-2xl shadow-2xl border max-h-[60vh] overflow-auto">
                  {editQuick && <div className="px-4 py-2 text-sm bg-amber-50 text-amber-800">📌 bosib tez tugmalarga qo&apos;shing yoki olib tashlang</div>}
                  {productResults.map((p) => (
                    <div key={p.id} className="flex items-center border-b border-gray-200 last:border-0">
                      <button
                        onClick={() => {
                          if (editQuick) return toggleQuick(p);
                          addProduct(p);
                          setProductQuery("");
                          focusScan();
                        }}
                        className="flex-1 text-left px-4 py-3 hover:bg-green-50"
                      >
                        <div className="font-semibold">{p.name}</div>
                        <div className="text-sm text-gray-500">
                          {p.product_code || "kodsiz"} · qoldiq: {p.stock ?? "—"}
                        </div>
                      </button>
                      <div className="px-3 font-bold whitespace-nowrap">{won(productPrice(p))}</div>
                      <button onClick={() => toggleQuick(p)} title="Tez tugma" className={`px-4 py-3 text-xl ${p.pos_quick ? "" : "opacity-30"}`}>
                        📌
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="relative">
            <input
              ref={scanRef}
              autoFocus
              value={scanValue}
              onChange={(e) => setScanValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  submitScanField();
                  return;
                }
                if (handleNavKey(e, scanValue === "")) return;
                if (e.key === "Escape") {
                  setScanValue("");
                  return;
                }
                if (e.key.length === 1) {
                  const now = performance.now();
                  const st = typingStats.current;
                  if (scanValue === "" || now - st.last > 300) typingStats.current = { first: now, last: now, count: 1 };
                  else typingStats.current = { first: st.first, last: now, count: st.count + 1 };
                }
              }}
              placeholder={selectedLine ? `▥ Skanerlang · yoki son yozib Enter — «${selectedLine.name}» miqdori` : "▥ Shtrix-kodni skanerlang..."}
              className={`pos-scan w-full h-14 rounded-2xl border-2 outline-none px-4 text-lg bg-white select-text ${
                qtyMode ? "border-amber-500 ring-4 ring-amber-100" : "border-blue-400 focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
              }`}
            />
            {qtyMode && selectedLine && (
              // Kassir son yozayotganini aniq ko'rsatamiz: Enter bosilsa shu qatorning miqdori bo'ladi
              <div className="absolute right-2 top-1/2 -translate-y-1/2 max-w-[70%] flex items-center gap-2 px-3 h-10 rounded-xl bg-amber-500 text-white text-sm font-bold pointer-events-none">
                <span className="truncate">«{selectedLine.name}»</span>
                <span className="shrink-0">miqdori → {scanValue.trim().replace(",", ".")} · Enter ⏎</span>
              </div>
            )}
            </div>
          </div>

          {/* Savat jadvali */}
          <div className="flex-1 min-h-0 bg-white rounded-2xl border flex flex-col overflow-hidden">
            <div className="grid grid-cols-[28px_minmax(0,1fr)_118px_80px_92px_36px] xl:grid-cols-[40px_minmax(0,1fr)_150px_110px_190px_120px_44px] gap-2 px-4 py-2 text-xs font-semibold text-gray-400 uppercase border-b border-gray-200 shrink-0">
              <span>#</span>
              <span>Nomi</span>
              <span className="text-center">Miqdor</span>
              <span className="text-right">Narx</span>
              <span className="text-center hidden xl:block">Chegirma (₩ / %)</span>
              <span className="text-right">Jami</span>
              <span />
            </div>
            <div className="flex-1 overflow-auto">
              {active.lines.length === 0 && (
                <div className="h-full flex flex-col items-center justify-center text-gray-300">
                  <div className="text-6xl mb-2">▥</div>
                  <div className="text-lg">Mahsulotni skanerlang yoki tez tugmani bosing</div>
                </div>
              )}
              {active.lines.map((l, i) => {
                const sel = l.key === selectedKey;
                return (
                  <div
                    key={l.key}
                    id={"line-" + l.key}
                    onClick={() => {
                      setSelectedKey(l.key);
                      setPadTarget("qty");
                      setPadBuffer("");
                    }}
                    className={`grid grid-cols-[28px_minmax(0,1fr)_118px_80px_92px_36px] xl:grid-cols-[40px_minmax(0,1fr)_150px_110px_190px_120px_44px] gap-2 items-center px-4 py-2 border-b border-gray-200 cursor-pointer ${
                      sel ? "bg-blue-50 ring-2 ring-inset ring-blue-500" : "hover:bg-gray-50"
                    }`}
                  >
                    <span className="text-gray-400">{i + 1}</span>
                    <span className="font-semibold leading-tight">
                      {l.name}
                      {l.barcode && <span className="block text-xs font-normal text-gray-400">{l.barcode}</span>}
                    </span>
                    <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => (l.qty > 1 ? updateLine(l.key, { qty: Math.round((l.qty - 1) * 1000) / 1000 }) : removeLine(l.key))}
                        className="w-9 h-10 xl:w-10 rounded-xl bg-gray-100 text-xl"
                      >
                        −
                      </button>
                      <input
                        value={formatQty(l.qty)}
                        inputMode="decimal"
                        onChange={(e) => {
                          const v = parseFloat(e.target.value.replace(",", "."));
                          if (v > 0) updateLine(l.key, { qty: v });
                        }}
                        onFocus={() => setSelectedKey(l.key)}
                        className="w-11 xl:w-14 h-10 text-center rounded-xl border font-bold select-text"
                      />
                      <button onClick={() => updateLine(l.key, { qty: Math.round((l.qty + 1) * 1000) / 1000 })} className="w-9 h-10 xl:w-10 rounded-xl bg-gray-100 text-xl">
                        +
                      </button>
                    </div>
                    <span className="text-right">{won(l.unitPrice)}</span>
                    <div className="hidden xl:flex items-center gap-1 justify-center" onClick={(e) => e.stopPropagation()}>
                      <input
                        value={l.discountWon || ""}
                        placeholder="0 ₩"
                        inputMode="numeric"
                        onChange={(e) => updateLine(l.key, { discountWon: Number(e.target.value.replace(/\D/g, "")) || 0 })}
                        className="w-24 h-10 rounded-xl border px-2 text-right select-text"
                      />
                      <input
                        value={l.discountPct || ""}
                        placeholder="0 %"
                        inputMode="decimal"
                        onChange={(e) => updateLine(l.key, { discountPct: Math.min(100, Number(e.target.value) || 0) })}
                        className="w-16 h-10 rounded-xl border px-2 text-right select-text"
                      />
                    </div>
                    <span className="text-right font-bold">{won(lineTotal(l))}</span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        removeLine(l.key);
                      }}
                      title="O'chirish (Delete)"
                      aria-label="O'chirish"
                      className="w-10 h-10 rounded-xl border-2 border-red-300 text-red-600 text-xl font-black leading-none hover:bg-red-600 hover:text-white"
                    >
                      ✕
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Tez tugmalar */}
          <div className="shrink-0 flex flex-wrap content-start gap-2 max-h-[7.75rem] overflow-y-auto pr-1">
            <button
              onClick={(e) => {
                (e.currentTarget as HTMLButtonElement).blur();
                setShowFreeItem(true);
              }}
              className="h-14 px-3 rounded-2xl border-2 border-dashed border-green-500 bg-green-50 text-green-800 text-sm font-bold text-left shadow-sm active:scale-95 transition"
            >
              ➕ Mahsulot
              <span className="block text-xs font-normal">narxni yozish · F6</span>
            </button>
            {quickProducts.length === 0 && (
              <div className="text-sm text-gray-400 px-1">
                Tez tugmalar yo&apos;q. &quot;📌 Tez tugmalar&quot;ni yoqib, qidiruvdan mahsulotni 📌 bilan qo&apos;shing.
              </div>
            )}
            {quickProducts.map((p) => (
              <button
                key={p.id}
                onClick={() => (editQuick ? toggleQuick(p) : (addProduct(p), focusScan()))}
                className={`h-14 max-w-[11rem] px-3 rounded-2xl border text-sm font-semibold text-left shadow-sm active:scale-95 transition ${
                  editQuick ? "bg-amber-50 border-amber-300" : "bg-white hover:bg-green-50"
                }`}
              >
                <span className="block truncate">
                  {editQuick && "✕ "}
                  {p.name}
                </span>
                <span className="block text-xs font-normal text-gray-500">{won(productPrice(p))}</span>
              </button>
            ))}
          </div>

          {/* Jami */}
          <div className="shrink-0 bg-white rounded-2xl border px-5 py-3 flex items-center gap-6">
            <div>
              <div className="text-xs text-gray-400 uppercase">Umumiy summa</div>
              <div className="text-xl font-bold">{won(totals.subtotal)}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400 uppercase">Mahsulot chegirmasi</div>
              <div className="text-xl font-bold text-green-700">−{won(totals.itemDiscount)}</div>
            </div>
            <div>
              <div className="text-xs text-gray-400 uppercase">Mijoz chegirmasi</div>
              <div className="text-xl font-bold text-green-700">−{won(totals.customerDiscount)}</div>
            </div>
            <div className="flex-1">
              <div className="text-xs text-gray-400 uppercase">To&apos;lov summasi · {formatQty(totals.count)} dona</div>
              <div className="text-3xl font-black text-blue-700">{won(totals.total)}</div>
            </div>
            <button
              onClick={openPayment}
              disabled={!active.lines.length}
              className="h-16 px-10 rounded-2xl bg-green-600 disabled:bg-gray-300 text-white text-2xl font-bold shadow-lg active:scale-95 transition"
            >
              💳 To&apos;lov <span className="text-sm font-normal opacity-80">F2</span>
            </button>
          </div>
        </section>

        {/* O'ng tomon: mijoz va klaviatura */}
        <aside className="flex flex-col min-h-0 bg-white border-l border-gray-200 p-3 gap-3">
          {customer ? (
            <div className="rounded-2xl border-2 border-green-500 bg-green-50 p-3 shrink-0">
              <div className="flex items-start justify-between">
                <div>
                  <div className="text-lg font-bold">{customer.name}</div>
                  <div className="text-sm text-gray-500">{maskPhone(customer.phone)}</div>
                </div>
                <button onClick={() => setCustomer(null)} className="w-9 h-9 rounded-lg bg-white text-gray-500">✕</button>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-2 text-center">
                <button onClick={() => setEditCustomer(customer)} className="rounded-xl bg-white p-2">
                  <div className="text-xs text-gray-400">Chegirma · bonus</div>
                  <div className="font-bold">
                    {Number(customer.discount_percent) || 0}% · <span className="text-green-700">{bonusPctOf(customer)}%</span>
                  </div>
                </button>
                <div className="rounded-xl bg-white p-2">
                  <div className="text-xs text-gray-400">Bonus</div>
                  <div className="font-bold text-green-700">{num(customer.bonus_balance)}</div>
                </div>
                <button onClick={() => setDebtCustomer(customer)} className={`rounded-xl p-2 ${Number(customer.debt_balance) > 0 ? "bg-red-100" : "bg-white"}`}>
                  <div className="text-xs text-gray-400">Qarz</div>
                  <div className={`font-bold ${Number(customer.debt_balance) > 0 ? "text-red-600" : ""}`}>{num(customer.debt_balance)}</div>
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-gray-50 p-3 shrink-0 flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center font-bold text-gray-500">M</div>
              <div>
                <div className="font-bold">Mehmon</div>
                <div className="text-xs text-gray-400">Mijoz tanlanmagan · 0%</div>
              </div>
            </div>
          )}

          <input
            id="pos-customer-search"
            value={customerQuery}
            onChange={(e) => setCustomerQuery(e.target.value)}
            onFocus={() => setPadTarget("customer")}
            onKeyDown={(e) => {
              if (e.key === "Enter" && customerResults[0]) setCustomer(customerResults[0]);
              if (e.key === "Escape") setCustomerQuery("");
            }}
            placeholder="🔍 Mijoz: telefon yoki ism  F4"
            className={`h-12 rounded-xl border-2 px-3 outline-none select-text shrink-0 ${padTarget === "customer" ? "border-green-600" : "border-gray-200"}`}
          />

          <div className="flex-1 min-h-0 overflow-auto space-y-1">
            {customerQuery && customerResults.length === 0 && <div className="text-sm text-gray-400 p-2">Topilmadi. &quot;👤 Yangi mijoz&quot; orqali qo&apos;shing.</div>}
            {customerResults.map((c) => (
              <button
                key={c.id}
                onClick={() => setCustomer(c)}
                className={`w-full flex items-center gap-3 p-2 rounded-xl text-left hover:bg-green-50 ${customer?.id === c.id ? "bg-green-50" : ""}`}
              >
                <div className="w-9 h-9 rounded-full bg-green-100 text-green-700 flex items-center justify-center font-bold shrink-0">
                  {(c.name || "?").charAt(0).toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{c.name}</div>
                  <div className="text-xs text-gray-400">{maskPhone(c.phone)}</div>
                </div>
                <div className="text-right text-xs">
                  <div className="px-2 rounded bg-green-100 text-green-700">{Number(c.discount_percent) || 0}%</div>
                  {Number(c.debt_balance) > 0 && <div className="text-red-600 mt-0.5">qarz {num(c.debt_balance)}</div>}
                </div>
              </button>
            ))}
          </div>

          {/* Raqamli klaviatura */}
          <div className="shrink-0">
            <div className="text-xs text-gray-400 mb-1 h-4 truncate">
              {padTarget === "customer"
                ? "Mijoz qidiruvi"
                : selectedLine
                ? `Miqdor: ${selectedLine.name} → ${padBuffer || formatQty(selectedLine.qty)}`
                : "↑↓ qator · son+Enter miqdor · Delete o'chirish"}
            </div>
            <div className="grid grid-cols-4 gap-2">
              {padKeys.map((k) => (
                <button
                  key={k}
                  onClick={() => pressPad(k)}
                  className={`h-12 xl:h-14 rounded-xl text-xl font-semibold active:scale-95 transition ${
                    k === "✓" ? "bg-blue-600 text-white" : k === "C" ? "bg-red-50 text-red-600" : k === "⌫" ? "bg-gray-200" : "bg-gray-100"
                  }`}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
        </aside>
      </div>

      {overlays}
    </div>
  );
}
