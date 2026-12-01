import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { Staff, hasPerm } from "@/lib/staff";

// Server (API route) tomonida: so'rov yuborgan xodimni tokeni orqali
// aniqlaydi va kerakli huquqi borligini tekshiradi.
export async function requireStaff(
  req: NextRequest,
  perm: string | string[] = ""
): Promise<{ staff: Staff; error?: undefined } | { staff?: undefined; error: NextResponse }> {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return { error: NextResponse.json({ error: "Kirish talab qilinadi." }, { status: 401 }) };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return { error: NextResponse.json({ error: "Sessiya tugagan, qaytadan kiring." }, { status: 401 }) };
  const { data: staff } = await supabaseAdmin.from("staff").select("*").eq("id", data.user.id).maybeSingle();
  if (!staff || !staff.is_active) return { error: NextResponse.json({ error: "Ruxsat yo'q." }, { status: 403 }) };
  const perms = Array.isArray(perm) ? perm : [perm];
  if (!perms.some((p) => hasPerm(staff as Staff, p))) {
    return { error: NextResponse.json({ error: "Bu amal uchun huquqingiz yo'q." }, { status: 403 }) };
  }
  return { staff: staff as Staff };
}
