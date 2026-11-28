// DIQQAT: bu fayl faqat server tomonida (API route'larda) ishlatilishi kerak!
//
// Solapi'ga to'g'ridan-to'g'ri, o'rnatilgan "solapi" npm paketi orqali
// murojaat qilamiz. Eslatma: avval bu yerda alohida "relay" server
// (qarang: sms-relay/) orqali yuborilardi, chunki Solapi IP whitelisting
// talab qiladi deb o'ylangan edi — bu noto'g'ri bo'lib chiqdi: hisobdagi
// API kalit barcha IP manzillardan foydalanishga ruxsat beradi, shuning
// uchun relay serverga ehtiyoj yo'q.
//
// SOLAPI_API_SECRET hech qachon "NEXT_PUBLIC_" prefiksi bilan yozilmasin va
// client componentlarga import qilinmasin.

import { SolapiMessageService } from "solapi";

// Telefon raqamini Solapi kutgan formatga keltiradi: faqat raqamlar
// (masalan "010-1234-5678" -> "01012345678").
function normalizePhone(phone: string) {
  return phone.replace(/[^0-9]/g, "");
}

let cachedService: InstanceType<typeof SolapiMessageService> | null = null;

function getService() {
  const apiKey = process.env.SOLAPI_API_KEY;
  const apiSecret = process.env.SOLAPI_API_SECRET;

  if (!apiKey || !apiSecret) {
    throw new Error("SOLAPI_API_KEY yoki SOLAPI_API_SECRET sozlanmagan.");
  }

  if (!cachedService) {
    cachedService = new SolapiMessageService(apiKey, apiSecret);
  }
  return cachedService;
}

export async function sendSms(phone: string, text: string) {
  const senderNumber = process.env.SOLAPI_SENDER_NUMBER;
  if (!senderNumber) {
    throw new Error("SOLAPI_SENDER_NUMBER sozlanmagan.");
  }

  const messageService = getService();

  try {
    await messageService.send({
      to: normalizePhone(phone),
      from: normalizePhone(senderNumber),
      text,
    });
  } catch (err: any) {
    // Solapi SDK xatoliklari odatda "failedMessageList" yoki "errorMessage"
    // maydonlarida batafsil sabab qaytaradi — shuni API route'larga
    // uzatamiz, aks holda faqat umumiy "xatolik" matni ko'rinadi.
    const detail =
      err?.response?.data?.errorMessage ||
      err?.failedMessageList?.[0]?.statusMessage ||
      err?.errorMessage ||
      err?.message ||
      (typeof err === "string" ? err : "");
    throw new Error(detail || "Solapi SMS yuborishda xatolik.");
  }
}
