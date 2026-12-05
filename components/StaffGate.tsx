"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabaseStaff } from "@/lib/supabaseStaff";
import { Staff, hasPerm, pathPermission, staffEmail } from "@/lib/staff";

type Ctx = { staff: Staff | null; can: (perm: string) => boolean; logout: (opts?: { stay?: boolean }) => Promise<void> };
const StaffContext = createContext<Ctx>({ staff: null, can: () => false, logout: async () => {} });
export const useStaff = () => useContext(StaffContext);

// Eski admin sahifalari "adminLoggedIn" belgisini tekshiradi — xodim haqiqiy
// login qilgandagina shu belgi qo'yiladi va chiqishda o'chiriladi.
const LEGACY_FLAG = "adminLoggedIn";

async function loadStaff(userId: string): Promise<Staff | null> {
  const { data } = await supabaseStaff.from("staff").select("*").eq("id", userId).maybeSingle();
  return (data as Staff) || null;
}

const inputCls = "w-full border border-gray-300 bg-gray-50 text-black p-3 rounded-xl";

export default function StaffGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [status, setStatus] = useState<"loading" | "out" | "in">("loading");
  const [staff, setStaff] = useState<Staff | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [password2, setPassword2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const signedOut = useCallback(async (msg = "") => {
    localStorage.removeItem(LEGACY_FLAG);
    setStaff(null);
    setStatus("out");
    setError(msg);
    try {
      const res = await fetch("/api/staff/setup");
      const j = await res.json();
      setNeedsSetup(!!j.needsSetup);
      if (j.needsMigration) setError("Bazada \"staff\" jadvali yo'q — avval supabase_migration_staff.sql ni ishga tushiring.");
    } catch {
      /* internet yo'q */
    }
  }, []);

  const applySession = useCallback(
    async (userId: string | null) => {
      if (!userId) return signedOut();
      const s = await loadStaff(userId);
      if (!s) {
        await supabaseStaff.auth.signOut();
        return signedOut("Bu hisob xodim emas.");
      }
      if (!s.is_active) {
        await supabaseStaff.auth.signOut();
        return signedOut("Hisobingiz o'chirib qo'yilgan. Admin bilan bog'laning.");
      }
      localStorage.setItem(LEGACY_FLAG, "true");
      setStaff(s);
      setStatus("in");
    },
    [signedOut]
  );

  useEffect(() => {
    let alive = true;
    supabaseStaff.auth.getSession().then(({ data }) => {
      if (alive) applySession(data.session?.user.id ?? null);
    });
    const { data: sub } = supabaseStaff.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") signedOut();
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, [applySession, signedOut]);

  const login = async () => {
    setBusy(true);
    setError("");
    const { data, error: err } = await supabaseStaff.auth.signInWithPassword({ email: staffEmail(username), password });
    setBusy(false);
    if (err || !data.user) {
      setError(/banned/i.test(err?.message || "") ? "Hisobingiz o'chirib qo'yilgan." : "Login yoki parol noto'g'ri.");
      return;
    }
    setPassword("");
    await applySession(data.user.id);
  };

  const setup = async () => {
    if (password !== password2) return setError("Parollar bir xil emas.");
    setBusy(true);
    setError("");
    const res = await fetch("/api/staff/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, username, password }),
    });
    const j = await res.json();
    if (!res.ok) {
      setBusy(false);
      return setError(j.error || "Xatolik");
    }
    setNeedsSetup(false);
    await login();
  };

  // stay: true — sahifada qolinadi (kassada smena almashganda login oynasi shu yerda chiqadi)
  const logout = useCallback(
    async (opts?: { stay?: boolean }) => {
      await supabaseStaff.auth.signOut();
      await signedOut();
      if (!opts?.stay) router.push("/admin");
    },
    [router, signedOut]
  );

  const can = useCallback((perm: string) => hasPerm(staff, perm), [staff]);

  // Mijozga qaragan ekran login so'ramaydi: smena almashib kassir tizimdan
  // chiqqanda ham ikkinchi monitorda login oynasi emas, reklama turaveradi
  if (pathname?.startsWith("/admin/pos/ekran")) return <>{children}</>;

  if (status === "loading") {
    return <div className="min-h-screen flex items-center justify-center text-gray-500">Yuklanmoqda...</div>;
  }

  if (status === "out") {
    return (
      <main className="min-h-screen flex items-center justify-center p-4">
        <form
          className="bg-white p-8 rounded-3xl shadow-xl w-full max-w-md"
          onSubmit={(e) => {
            e.preventDefault();
            if (needsSetup) setup();
            else login();
          }}
        >
          <div className="flex justify-center mb-4">
            <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-green-600 to-green-700 shadow-lg flex items-center justify-center overflow-hidden p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/icon-512.png" alt="Mega Halal Admin" className="w-full h-full object-cover rounded-2xl" />
            </div>
          </div>
          <h1 className="text-3xl font-bold text-green-700 mb-2 text-center">Mega Halal Admin</h1>
          {needsSetup ? (
            <p className="text-center text-gray-500 text-sm mb-6">
              Birinchi sozlash: o&apos;zingiz uchun <b>ega (bosh admin)</b> hisobini yarating. Keyin xodimlarni &quot;Xodimlar&quot; bo&apos;limidan qo&apos;shasiz.
            </p>
          ) : (
            <p className="text-center text-gray-500 text-sm mb-6">Xodim logini bilan kiring</p>
          )}
          <div className="space-y-3">
            {needsSetup && <input className={inputCls} placeholder="Ismingiz" value={name} onChange={(e) => setName(e.target.value)} />}
            <input
              className={inputCls}
              placeholder="Login (masalan: doston)"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
            <input
              className={inputCls}
              type="password"
              placeholder="Parol"
              autoComplete={needsSetup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {needsSetup && (
              <input className={inputCls} type="password" placeholder="Parolni takrorlang" value={password2} onChange={(e) => setPassword2(e.target.value)} />
            )}
          </div>
          {error && <p className="text-red-500 text-sm mt-3">{error}</p>}
          <button type="submit" disabled={busy || !username || !password} className="mt-5 w-full bg-green-600 hover:bg-green-700 disabled:opacity-60 text-white py-3 rounded-xl font-bold">
            {busy ? "..." : needsSetup ? "Ega hisobini yaratish" : "Kirish"}
          </button>
        </form>
      </main>
    );
  }

  const perm = pathPermission(pathname || "");
  if (!hasPerm(staff, perm)) {
    return (
      <main className="min-h-screen flex flex-col items-center justify-center p-6 text-center gap-4">
        <div className="text-6xl">🔒</div>
        <h1 className="text-2xl font-bold">Bu bo&apos;limga huquqingiz yo&apos;q</h1>
        <p className="text-gray-500">Kerak bo&apos;lsa, admin sizga huquq berishi mumkin.</p>
        <button onClick={() => router.push("/admin")} className="px-6 py-3 rounded-xl bg-green-600 text-white font-bold">
          Bosh menyu
        </button>
      </main>
    );
  }

  return <StaffContext.Provider value={{ staff, can, logout }}>{children}</StaffContext.Provider>;
}
