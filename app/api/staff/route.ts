import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { requireStaff } from "@/lib/staffAuth";
import { PERMISSIONS, isValidUsername, normalizeUsername, staffEmail } from "@/lib/staff";

// Xodimlarni boshqarish — faqat ega (bosh admin) uchun.
const VALID = new Set(PERMISSIONS.map((p) => p.key));
const cleanPerms = (p: unknown) => (Array.isArray(p) ? p.filter((x): x is string => typeof x === "string" && VALID.has(x)) : []);

export async function GET(req: NextRequest) {
  const auth = await requireStaff(req, "owner");
  if (auth.error) return auth.error;
  const { data, error } = await supabaseAdmin.from("staff").select("*").order("created_at");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ staff: data });
}

export async function POST(req: NextRequest) {
  const auth = await requireStaff(req, "owner");
  if (auth.error) return auth.error;
  try {
    const { name, username, password, permissions, title } = (await req.json()) as {
      name?: string;
      title?: string;
      username?: string;
      password?: string;
      permissions?: string[];
    };
    const u = normalizeUsername(username || "");
    if (!name?.trim()) return NextResponse.json({ error: "Ismni kiriting." }, { status: 400 });
    if (!isValidUsername(u)) return NextResponse.json({ error: "Login 3–30 ta lotin harf, raqam, nuqta yoki chiziqdan iborat bo'lsin." }, { status: 400 });
    if (!password || password.length < 6) return NextResponse.json({ error: "Parol kamida 6 belgi bo'lsin." }, { status: 400 });
    const { data: exists } = await supabaseAdmin.from("staff").select("id").eq("username", u).maybeSingle();
    if (exists) return NextResponse.json({ error: "Bu login band." }, { status: 409 });

    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({ email: staffEmail(u), password, email_confirm: true });
    if (error || !created.user) return NextResponse.json({ error: error?.message || "Hisob yaratilmadi." }, { status: 500 });
    const { data: row, error: insErr } = await supabaseAdmin
      .from("staff")
      .insert({ id: created.user.id, username: u, name: name.trim(), title: title?.trim() || null, permissions: cleanPerms(permissions) })
      .select("*")
      .single();
    if (insErr) {
      await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
    return NextResponse.json({ staff: row });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Kutilmagan xatolik." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const auth = await requireStaff(req, "owner");
  if (auth.error) return auth.error;
  try {
    const body = (await req.json()) as { id?: string; name?: string; title?: string; permissions?: string[]; is_active?: boolean; password?: string };
    if (!body.id) return NextResponse.json({ error: "id kerak." }, { status: 400 });
    const { data: target } = await supabaseAdmin.from("staff").select("*").eq("id", body.id).maybeSingle();
    if (!target) return NextResponse.json({ error: "Xodim topilmadi." }, { status: 404 });
    if (target.is_owner && body.is_active === false) {
      return NextResponse.json({ error: "Ega hisobini o'chirib bo'lmaydi." }, { status: 400 });
    }

    if (body.password !== undefined) {
      if (body.password.length < 6) return NextResponse.json({ error: "Parol kamida 6 belgi bo'lsin." }, { status: 400 });
      const { error } = await supabaseAdmin.auth.admin.updateUserById(body.id, { password: body.password });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
    if (body.is_active !== undefined) {
      // O'chirilgan xodim umuman kira olmasligi uchun Auth hisobi ham bloklanadi
      const { error } = await supabaseAdmin.auth.admin.updateUserById(body.id, { ban_duration: body.is_active ? "none" : "876000h" });
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const patch: Record<string, unknown> = {};
    if (body.name?.trim()) patch.name = body.name.trim();
    if (body.permissions) patch.permissions = cleanPerms(body.permissions);
    if (body.title !== undefined) patch.title = body.title.trim().slice(0, 30) || null;
    if (body.is_active !== undefined) patch.is_active = body.is_active;
    if (Object.keys(patch).length) {
      const { error } = await supabaseAdmin.from("staff").update(patch).eq("id", body.id);
      if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    }
    const { data: row } = await supabaseAdmin.from("staff").select("*").eq("id", body.id).single();
    return NextResponse.json({ staff: row });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Kutilmagan xatolik." }, { status: 500 });
  }
}
