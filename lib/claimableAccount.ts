import { supabaseAdmin } from "@/lib/supabaseAdmin";

// Kassada (POS) ochilgan mijoz hisobi: mijoz hali bir marta ham ilovaga
// kirmagan bo'lsa (last_sign_in_at bo'sh), u ilovada "Ro'yxatdan o'tish"
// orqali SMS bilan tasdiqlab, shu hisobni o'ziniki qilib oladi — kassada
// to'plangan bonus, chegirma va qarz tarixi saqlanib qoladi.
export async function isClaimableAccount(userId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId);
  if (error || !data?.user) return false;
  return !data.user.last_sign_in_at;
}
