import { revalidatePath } from "next/cache";

import { isEmailLike, isValidBirthDate6, isValidGenderDigit, normalizeInstagramHandle } from "@/lib/account";
import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { invalidateAvatarPresence } from "@/lib/avatar-proxy-server";
import { normalizeFeaturedPb, normalizePbDetails } from "@/lib/pb";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function digitOnly(value: unknown, maxLength: number): string {
  return String(value ?? "")
    .replace(/[^0-9]/g, "")
    .slice(0, maxLength);
}

/**
 * 내 프로필·내 정보 수정 (본인만)
 *  · 프로필: 한 줄 소개 · 개인 PB(5K/10K/하프/풀, 선택 입력)
 *  · 내 정보: 생년월일 앞 6자리 · 뒷자리 1자리(성별) · 주소 · 이메일(선택)
 *  · 보낸 필드만 부분 업데이트한다. (생년월일·주소·전화번호는 본인 전용 — 공개 API로 내보내지 않음)
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const { member } = auth.session;

  const body = await readJsonBody(request);
  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (has("bio")) update.bio = str(body.bio).slice(0, 200) || null;
  if (has("instagramHandle")) {
    const rawIg = str(body.instagramHandle);
    const handle = normalizeInstagramHandle(rawIg);
    if (rawIg && !handle) {
      return jsonError("인스타그램 아이디는 영문·숫자·.·_ 만 입력해 주세요. (예: running_id)");
    }
    update.instagram_handle = handle || null;
  }
  if (has("pb5k")) update.pb_5k = str(body.pb5k).slice(0, 20) || null;
  if (has("pb10k")) update.pb_10k = str(body.pb10k).slice(0, 20) || null;
  if (has("pbHalf")) update.pb_half = str(body.pbHalf).slice(0, 20) || null;
  if (has("pbFull")) update.pb_full = str(body.pbFull).slice(0, 20) || null;
  if (has("featuredPb")) update.featured_pb = normalizeFeaturedPb(body.featuredPb);
  if (has("pbDetails")) {
    // PB 달성 대회 정보 — 종목별 { race, date } (둘 다 비어 있으면 해당 종목 제거)
    update.pb_details = normalizePbDetails(body.pbDetails);
  }

  if (has("avatarUrl")) {
    const rawAvatar = body.avatarUrl;
    if (rawAvatar === null || rawAvatar === "") {
      update.avatar_url = null;
    } else if (typeof rawAvatar === "string") {
      const avatar = rawAvatar.trim();
      if (
        !/^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/.test(avatar) ||
        avatar.length > 400_000
      ) {
        return jsonError("프로필 사진은 256×256 JPEG 형식(400KB 이하)으로 저장해 주세요.");
      }
      update.avatar_url = avatar;
    } else {
      return jsonError("프로필 사진 형식을 확인해 주세요.");
    }
  }

  if (has("birthDate6") || has("genderDigit")) {
    const birthDate6 = digitOnly(body.birthDate6 ?? member.birth_date6 ?? "", 6);
    const genderDigit = digitOnly(body.genderDigit ?? member.gender_digit ?? "", 1);
    if (has("birthDate6") && !isValidBirthDate6(birthDate6)) {
      return jsonError("생년월일 앞 6자리(예: 900101)를 정확히 입력해 주세요.");
    }
    if (has("genderDigit") && !isValidGenderDigit(genderDigit)) {
      return jsonError("생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요.");
    }
    if (birthDate6) update.birth_date6 = birthDate6;
    if (genderDigit) update.gender_digit = genderDigit;
  }

  if (has("address")) update.address = str(body.address).slice(0, 200) || null;

  if (has("email")) {
    const email = str(body.email).toLowerCase();
    if (email && !isEmailLike(email)) return jsonError("이메일 형식을 확인해 주세요.");
    if (email) {
      const db0 = getDb();
      const { data: taken } = await db0
        .from("crew_members")
        .select("id")
        .eq("email", email)
        .maybeSingle();
      if (taken && (taken as { id: string }).id !== member.id) {
        return jsonError("이미 사용 중인 이메일입니다. 다른 이메일을 입력해 주세요.", 409);
      }
    }
    update.email = email || null;
  }

  if (Object.keys(update).length <= 1) return jsonError("변경할 내용이 없습니다.");

  const db = getDb();
  const { error } = await db.from("crew_members").update(update).eq("id", member.id);
  if (error) {
    if (error.code === "23505") {
      const msg = String(error.message ?? "");
      if (msg.includes("identity_unique") || msg.includes("name, birth_date6, gender_digit") || msg.includes("(name, birth_date6")) {
        return jsonError(
          "같은 이름·생년월일·성별로 이미 등록된 다른 계정이 있어 저장할 수 없습니다. 운영자에게 문의해 주세요.",
          409,
        );
      }
      if (msg.includes("phone")) return jsonError("이미 사용 중인 전화번호입니다.", 409);
      if (msg.includes("email")) return jsonError("이미 사용 중인 이메일입니다.", 409);
      if (msg.includes("username")) return jsonError("이미 사용 중인 아이디입니다.", 409);
      return jsonError("이미 사용 중인 계정 정보가 있어 저장할 수 없습니다. 입력값을 확인해 주세요.", 409);
    }
    console.error("[me/profile] update", error.message);
    return jsonError("정보를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }
  // 아바타 경량 프록시 보유 캐시 즉시 무효화 + 화면 캐시 무효화
  if (has("avatarUrl")) invalidateAvatarPresence("member", member.id);
  // 프로필 사진·PB·한 줄 소개가 홈·광장·크루방·프로필 모달·/me 어디서나 즉시 최신 값으로 보이도록 캐시 무효화
  revalidatePath("/", "layout");
  revalidatePath("/home");
  revalidatePath("/account");
  revalidatePath("/me");
  revalidatePath("/lounge");
  revalidatePath("/board");
  return jsonOk();
}
