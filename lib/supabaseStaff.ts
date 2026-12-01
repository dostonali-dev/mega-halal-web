import { createClient } from "@supabase/supabase-js";

// Xodimlar (admin ilova) uchun alohida Supabase client. Mijozlarning
// login'i bilan aralashmasligi uchun sessiya boshqa kalit ostida saqlanadi
// ("mega-staff-auth"). Admin sahifalardagi so'rovlar xodimning tokeni
// bilan ketadi — keyingi bosqichda baza qulflanganda shu kerak bo'ladi.
export const supabaseStaff = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { storageKey: "mega-staff-auth", persistSession: true, autoRefreshToken: true },
  global: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, { ...init, cache: "no-store" }),
  },
});

// Admin API'lariga so'rov: xodimning tokeni avtomatik qo'shiladi
export async function staffFetch(url: string, init: RequestInit = {}) {
  const { data } = await supabaseStaff.auth.getSession();
  const headers = new Headers(init.headers);
  if (data.session) headers.set("Authorization", `Bearer ${data.session.access_token}`);
  return fetch(url, { ...init, headers });
}
