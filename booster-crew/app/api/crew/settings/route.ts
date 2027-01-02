import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, str } from "@/lib/api";
import { invalidateAvatarPresence } from "@/lib/avatar-proxy-server";
import { isCrewAdmin, isPlatformAdmin, resolveManagedCrew } from "@/lib/auth";
import { CREW_DESCRIPTION_MAX, normalizeInstagramHandle } from "@/lib/account";
import {
  CARD_BORDER_STYLES,
  CARD_FONT_STYLES,
  canUseCardStyles,
} from "@/lib/card-styles";
import { validateCustomCrewCode } from "@/lib/crew-code";
import { isValidProvince, isValidProvinceCity, MAX_EXTRA_REGIONS } from "@/lib/regions";
import { normalizeRoomTabOrder } from "@/lib/room-tabs";
import { invalidateTtlCache } from "@/lib/server-cache";
import { getDb } from "@/lib/supabase";

export const dynamic = "force-dynamic";


/**
 * 크루 정보 수정 (크루장)
 *  · 이름·한 줄 소개·대표 색상·활동 지역(시/도 > 시/군/구 > 메인 활동 장소)·크루 소개(50자 이내)·정기런 안내
 *  · 구독 전용 카드 꾸미기(cardBorderStyle / cardFontStyle) — trialing/active 크루만 적용 가능
 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const body = (await readJsonBody(request)) as Record<string, unknown>;
  // 본문에 crewId 가 있으면 그 크루(플랫폼 총관리자는 미소속 크루도 포함), 없으면 현재 활성 크루
  const managed = await resolveManagedCrew(auth.session, str(body.crewId));
  if (!managed) return jsonError("소속 크루가 없습니다.", 403);
  const { member, crew } = managed;
  if (!(isCrewAdmin(member) || isPlatformAdmin(member))) {
    return jsonError("크루장만 크루 정보를 바꿀 수 있습니다.", 403);
  }

  const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const db = getDb();

  // 크루 코드 변경 — 크루장·운영진 언제든 6~8자 영문·숫자 (대문자 자동 변환 · 중복 차단)
  if (has("inviteCode")) {
    const result = validateCustomCrewCode(body.inviteCode);
    if (!result.ok) return jsonError(result.error);
    if (!result.code) return jsonError("크루 코드는 영문·숫자 6~8자로 입력해 주세요.");
    if (result.code !== crew.invite_code) {
      const { data: clash } = await db.from("crews").select("id").eq("invite_code", result.code).maybeSingle();
      if (clash) return jsonError("이미 사용 중인 크루 코드입니다. 다른 코드를 입력해 주세요.", 409);
      update.invite_code = result.code;
    }
  }

  if (has("name")) {
    const name = str(body.name);
    if (name.length < 2 || name.length > 30) return jsonError("크루 이름을 2~30자로 입력해 주세요.");
    update.name = name;
  }
  if (has("tagline")) {
    update.tagline = str(body.tagline).slice(0, 80) || null;
  }
  if (has("color")) {
    const raw = str(body.color);
    update.color = /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : crew.color;
  }

  // 활동 지역 — 시/도(1단계) + 시/군/구(2단계) + 메인 활동 장소(3단계, 비우면 NULL)
  let nextRegion: string | null = null;
  if (has("region")) {
    const raw = str(body.region);
    if (!isValidProvince(raw)) return jsonError("활동 지역 시/도를 선택해 주세요.");
    update.region = raw;
    nextRegion = raw;
  }
  if (has("regionCity")) {
    const city = str(body.regionCity);
    const province = nextRegion ?? crew.region;
    if (city) {
      if (!isValidProvinceCity(province, city)) return jsonError("활동 지역 시/군/구를 선택해 주세요.");
      update.region_city = city;
    } else {
      update.region_city = null;
    }
  }
  if (has("mainSpot")) {
    update.main_spot = str(body.mainSpot).slice(0, 60) || null;
  }

  // 추가 활동 지역 — 대표 지역 아래에 최대 MAX_EXTRA_REGIONS개 (총 5개) [{region, regionCity, mainSpot}]
  if (has("extraRegions")) {
    let raw: unknown = body.extraRegions;
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw);
      } catch {
        return jsonError("추가 활동 지역 형식을 확인해 주세요.");
      }
    }
    if (!Array.isArray(raw)) return jsonError("추가 활동 지역 형식을 확인해 주세요.");
    if (raw.length > MAX_EXTRA_REGIONS) {
      return jsonError(`추가 활동 지역은 최대 ${MAX_EXTRA_REGIONS}개까지 등록할 수 있습니다.`);
    }
    const primaryProvince = String(update.region ?? crew.region ?? "").trim();
    const primaryCity = String(
      update.region_city !== undefined ? update.region_city ?? "" : crew.region_city ?? "",
    ).trim();
    const seen = new Set<string>([`${primaryProvince}|${primaryCity}`]);
    const cleaned: { region: string; regionCity: string | null; mainSpot: string | null }[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") return jsonError("추가 활동 지역 형식을 확인해 주세요.");
      const rec = item as Record<string, unknown>;
      const province = String(rec.region ?? "").trim();
      const city = String(rec.regionCity ?? "").trim();
      const spot = String(rec.mainSpot ?? "").trim().slice(0, 60);
      if (!isValidProvince(province)) return jsonError("추가 활동 지역의 시/도를 선택해 주세요.");
      if (city && !isValidProvinceCity(province, city)) {
        return jsonError("추가 활동 지역의 시/군/구를 선택해 주세요.");
      }
      const key = `${province}|${city}`;
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push({ region: province, regionCity: city || null, mainSpot: spot || null });
    }
    update.extra_regions = cleaned;
  }

  if (has("description")) {
    const description = str(body.description);
    if (description.length > CREW_DESCRIPTION_MAX) {
      return jsonError(`크루 소개는 ${CREW_DESCRIPTION_MAX}자 이내로 입력해 주세요.`);
    }
    update.description = description || null;
  }
  if (has("regularRunInfo")) {
    update.regular_run_info = str(body.regularRunInfo).slice(0, 120) || null;
  }
  if (has("instagramHandle")) {
    const rawIg = str(body.instagramHandle);
    const handle = normalizeInstagramHandle(rawIg);
    if (rawIg && !handle) {
      return jsonError("인스타그램 아이디는 영문·숫자·.·_ 만 입력해 주세요. (예: running_id)");
    }
    update.instagram_handle = handle || null;
  }
  // 크루 대표 사진 — https 이미지 URL 또는 브라우저에서 리사이즈한 data:image URL (최대 600KB)
  if (has("avatarUrl")) {
    const raw = str(body.avatarUrl).trim();
    if (!raw) {
      update.avatar_url = null;
    } else if (raw.length <= 500 && /^https?:\/\/[^\s]+$/i.test(raw)) {
      update.avatar_url = raw;
    } else if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(raw) && raw.length <= 600_000) {
      update.avatar_url = raw;
    } else {
      return jsonError("대표 사진은 이미지 파일(600KB 이하) 또는 http(s) 이미지 주소로 설정해 주세요.");
    }
  }

  // 구독 전용 — 크루 소개 카드 꾸미기
  const wantsCardStyle = has("cardBorderStyle") || has("cardFontStyle");
  if (wantsCardStyle) {
    if (!canUseCardStyles(crew.subscription_status)) {
      return jsonError("이용 중인 크루만 크루 소개 카드 꾸미기를 적용할 수 있습니다.", 403);
    }
    if (has("cardBorderStyle")) {
      const v = str(body.cardBorderStyle);
      if (!CARD_BORDER_STYLES.some((s) => s.id === v)) return jsonError("테두리 테마를 확인해 주세요.");
      update.card_border_style = v;
    }
    if (has("cardFontStyle")) {
      const v = str(body.cardFontStyle);
      if (!CARD_FONT_STYLES.some((s) => s.id === v)) return jsonError("글씨체 스타일을 확인해 주세요.");
      update.card_font_style = v;
    }
  }

  // 크루방 탭 순서 — 크루장·운영진 모두 설정 가능 (운영진이 탭 배치를 바꿔 달라는 요청)
  if (has("roomTabOrder")) {
    update.room_tab_order = normalizeRoomTabOrder(body.roomTabOrder);
  }

  // 크루원 모집 마감 / 다시 받기 — 크루장·운영진·플랫폼 총관리자
  //  · true(모집 중) / false(모집 마감) → crews.is_recruiting
  if (has("acceptingMembers")) {
    if (typeof body.acceptingMembers !== "boolean") {
      return jsonError("모집 상태 값을 확인해 주세요.");
    }
    update.is_recruiting = body.acceptingMembers;
  }

  if (Object.keys(update).length <= 1) return jsonError("변경할 내용이 없습니다.");

  const { error } = await db.from("crews").update(update).eq("id", crew.id);
  if (error) {
    if (error.code === "23505" && update.invite_code) {
      return jsonError("이미 사용 중인 크루 코드입니다. 다른 코드를 입력해 주세요.", 409);
    }
    return jsonError(error.message, 500);
  }
  // 크루 대표 사진 변경 시 아바타 경량 프록시 보유 캐시 즉시 무효화
  if (has("avatarUrl")) invalidateAvatarPresence("crew", crew.id);
  // 홈·광장 크루 탐색·크루 소개 모달·크루방 헤더·크루 관리가 같은 최신 crews 값을 즉시 다시 읽도록 캐시 무효화
  invalidateTtlCache("crew-directory");
  revalidatePath("/", "layout");
  revalidatePath("/home");
  revalidatePath("/lounge");
  revalidatePath("/crew");
  revalidatePath(`/crews/${crew.id}`);
  revalidatePath(`/crews/${crew.id}/room`);
  return jsonOk({
    inviteCode: (update.invite_code as string | undefined) ?? crew.invite_code,
    acceptingMembers:
      typeof update.is_recruiting === "boolean" ? update.is_recruiting : crew.is_recruiting !== false,
  });
}
