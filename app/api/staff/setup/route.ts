import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { isValidUsername, normalizeUsername, staffEmail } from "@/lib/staff";

// Birinchi marta sozlash: bazada hali birorta xodim yo'q bo'lsa, birinchi
// hisob (ega / bosh admin) shu yerdan yaratiladi. Xodim bor bo'lsa — yopiq.
async function staffCount() {
  const { count, error } = await supabaseAdmin.from("staff").select("id", { count: "exact", head: true });
  if (error) throw new Error(error.message);
  return count || 0;
}

export async function GET() {
  try {
    return NextResponse.json({ needsSetup: (await staffCount()) === 0 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Xatolik", needsMigration: true }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    if ((await staffCount()) > 0) return NextResponse.json({ error: "Ega hisobi allaqachon yaratilgan." }, { status: 403 });
    const { name, username, password } = (await req.json()) as { name?: string; username?: string; password?: string };
    const u = normalizeUsername(username || "");
    if (!name?.trim() || !isValidUsername(u) || !password || password.length < 6) {
      return NextResponse.json({ error: "Ism, login (kamida 3 ta lotin harf/raqam) va kamida 6 belgili parol kiriting." }, { status: 400 });
    }
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({ email: staffEmail(u), password, email_confirm: true });
    if (error || !created.user) return NextResponse.json({ error: error?.message || "Hisob yaratilmadi." }, { status: 500 });
    const { error: insErr } = await supabaseAdmin
      .from("staff")
      .insert({ id: created.user.id, username: u, name: name.trim(), is_owner: true, permissions: [] });
    if (insErr) {
      await supabaseAdmin.auth.admin.deleteUser(created.user.id);
      return NextResponse.json({ error: insErr.message }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Kutilmagan xatolik." }, { status: 500 });
  }
}
