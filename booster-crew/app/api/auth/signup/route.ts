import { randomInt } from "crypto";
import { after } from "next/server";

import {
  isEmailLike,
  isValidBirthDate6,
  isValidGenderDigit,
  isValidPassword,
  isValidUsername,
  normalizeUsername,
  passwordRuleText,
  usernameRuleText,
} from "@/lib/account";
import { jsonError, jsonOk, readJsonBody, str } from "@/lib/api";
import { issueSession, setSessionCookie } from "@/lib/auth";
import { validateCustomCrewCode } from "@/lib/crew-code";
import { isValidPhone, normalizePhone } from "@/lib/format";
import {
  genderToLegacyDigit,
  getCountry,
  isValidBirthDateForCountry,
  isValidPhoneForCountry,
  isValidRegionForCountry,
  normalizeCountryCode,
  normalizeIntlGender,
  normalizePhoneForCountry,
  toLegacyBirthDate6,
} from "@/lib/i18n/countries";
import { inviteSlugFromCookieHeader } from "@/lib/invite-links";
import { recordInviteSignup } from "@/lib/invite-links-server";
import { hashPassword } from "@/lib/password";
import { getBetaInstantCrewApproval } from "@/lib/platform-settings";
import { CREW_APPROVAL_THRESHOLD, getPlan } from "@/lib/plans";
import { enforceRateLimit } from "@/lib/rate-limit";
import { isValidProvince, isValidProvinceCity } from "@/lib/regions";
import { notifyCrewApprovalRequest, notifyCrewApproved, notifyCrewJoinRequest } from "@/lib/social";
import { getDb } from "@/lib/supabase";
import type { CrewRow, CrewTeamRow } from "@/lib/types";
import { CREW_PUBLIC_COLUMNS } from "@/lib/query-columns";

export const dynamic = "force-dynamic";

/** 영문 대문자 + 숫자 6자리 — 혼동되는 O/0, I/1 제외 */
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeInviteCode(length = 6): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  return out;
}

function digitOnly(value: unknown, maxLength: number): string {
  return String(value ?? "")
    .replace(/[^0-9]/g, "")
    .slice(0, maxLength);
}

type PersonalFields = {
  /** DB crew_members.birth_date6 ('^[0-9]{6}$') — 해외도 YYYY-MM-DD → YYMMDD 로 호환 저장 */
  birthDate6: string;
  /** DB crew_members.gender_digit ('1'~'4') — 해외는 선택적 성별 male→'1' · female→'2' · 미선택→NULL */
  genderDigit: string | null;
  address: string | null;
  pb5k: string | null;
  pb10k: string | null;
  pbHalf: string | null;
  pbFull: string | null;
};

/** 해외(SG·MY·PH) 개인정보 필드 — YYYY-MM-DD 생년월일 + 선택적 성별 → 기존 DB 컬럼과 호환 저장 */
function readIntlPersonalFields(
  body: Record<string, unknown>,
  country: string,
): { ok: true; value: PersonalFields } | { ok: false; error: string } {
  const birthDate = str(body.birthDate).trim();
  if (!isValidBirthDateForCountry(country, birthDate)) {
    return { ok: false, error: "Please enter your date of birth as YYYY-MM-DD." };
  }
  const gender = normalizeIntlGender(body.gender);
  const address = str(body.address).slice(0, 200) || null;
  const pb5k = str(body.pb5k).slice(0, 20) || null;
  const pb10k = str(body.pb10k).slice(0, 20) || null;
  const pbHalf = str(body.pbHalf).slice(0, 20) || null;
  const pbFull = str(body.pbFull).slice(0, 20) || null;
  return {
    ok: true,
    value: {
      birthDate6: toLegacyBirthDate6(country, birthDate),
      genderDigit: gender === "unspecified" ? null : genderToLegacyDigit(gender),
      address,
      pb5k,
      pb10k,
      pbHalf,
      pbFull,
    },
  };
}

function readPersonalFields(body: Record<string, unknown>): { ok: true; value: PersonalFields } | { ok: false; error: string } {
  const birthDate6 = digitOnly(body.birthDate6, 6);
  const genderDigit = digitOnly(body.genderDigit, 1);
  if (!isValidBirthDate6(birthDate6)) {
    return { ok: false, error: "생년월일 앞 6자리(예: 900101)를 정확히 입력해 주세요." };
  }
  if (!isValidGenderDigit(genderDigit)) {
    return { ok: false, error: "생년월일 뒷자리 1자리(성별, 1~4)를 입력해 주세요." };
  }
  const address = str(body.address).slice(0, 200) || null;
  const pb5k = str(body.pb5k).slice(0, 20) || null;
  const pb10k = str(body.pb10k).slice(0, 20) || null;
  const pbHalf = str(body.pbHalf).slice(0, 20) || null;
  const pbFull = str(body.pbFull).slice(0, 20) || null;
  return { ok: true, value: { birthDate6, genderDigit, address, pb5k, pb10k, pbHalf, pbFull } };
}

/**
 * 정식 회원가입 — 아이디·비밀번호 계정 생성 + [크루 코드로 합류] 또는 [새 크루 개설].
 *  · 비밀번호는 scrypt 해시로만 저장하고, 가입 즉시 로그인 쿠키(60일)를 발급한다.
 *  · 베타 테스트 기간에는 새 크루를 개설 즉시 정식 크루('approved')로 승인한다(개설자는 owner·approved).
 *    무작위 크루 코드(영문 대문자+숫자 6자리)를 서버에서 자동 발급한다.
 *  · 크루 코드로 기존 크루에 가입 신청하는 경우만 크루장·운영진 승인 대기('pending') → 승인 후 입장 흐름을 유지한다.
 *  · (레거시) 개설 승인 대기 중이던 크루는 승인 크루원이 10명 도달하면 자동 'approved'로 전환한다.
 */
export async function POST(request: Request) {
  // 인증 민감 API — IP당 10회/분
  const limited = await enforceRateLimit(request, "auth:signup");
  if (limited) return limited;
  const body = await readJsonBody(request);
  const username = normalizeUsername(body.username);
  const password = typeof body.password === "string" ? body.password : "";
  const rawMode = str(body.mode);
  const mode = rawMode === "create" ? "create" : rawMode === "solo" || rawMode === "none" ? "solo" : "join";
  const name = str(body.name);
  // 🌐 국가 코드 — 없거나 알 수 없으면 KR (기존 한국 가입 경로 100% 그대로)
  const country = normalizeCountryCode(str(body.country));
  const isIntl = country !== "KR";
  const countryCfg = getCountry(country);
  const requestedTimeZone = str(body.timeZone).slice(0, 60) || countryCfg.timeZone;
  const phoneRaw = str(body.phone);
  // 저장 형식: KR 은 기존 숫자(01012345678) 그대로 · SG/MY/PH 는 E.164 (+6591234567)
  const phone = isIntl ? normalizePhoneForCountry(country, phoneRaw) : normalizePhone(phoneRaw);
  const remember = body.remember !== false;
  // 초대 링크(?from=) 첫 유입 슬러그 — proxy.ts 가 저장한 crewone_from 쿠키(없으면 null)
  const inviteSlug = inviteSlugFromCookieHeader(request.headers.get("cookie"));

  if (!isValidUsername(username)) {
    return jsonError(isIntl ? "Username must be 4–20 lowercase letters, numbers, . _ - or an email address." : usernameRuleText());
  }
  if (!isValidPassword(password)) {
    return jsonError(isIntl ? "Password must be at least 6 characters." : passwordRuleText());
  }
  if (name.trim().length < 2) return jsonError(isIntl ? "Please enter your name (at least 2 characters)." : "이름을 2자 이상 입력해 주세요.");
  if (isIntl) {
    if (!isValidPhoneForCountry(country, phoneRaw)) {
      return jsonError(`Enter a valid ${countryCfg.name} mobile number.`);
    }
  } else if (!isValidPhone(phone)) {
    return jsonError("연락처를 정확히 입력해 주세요.");
  }

  const personal = isIntl ? readIntlPersonalFields(body, country) : readPersonalFields(body);
  if (!personal.ok) return jsonError(personal.error);
  const p = personal.value;

  // 이메일: 필수 입력(비밀번호 찾기·안내·이메일 인증용, 소문자 정규화)
  const emailInput = str(body.email).trim().toLowerCase();
  if (!emailInput) {
    return jsonError(isIntl ? "Please enter your email address. (required · for password reset)" : "이메일을 입력해 주세요. (필수 · 비밀번호 찾기용)");
  }
  if (!isEmailLike(emailInput)) return jsonError(isIntl ? "Please check the email format." : "이메일 형식을 확인해 주세요.");
  const email = emailInput;

  const db = getDb();

  // 아이디 중복 확인 (아이디·이메일 모두 소문자 정규화)
  const { data: takenUsername } = await db
    .from("crew_members")
    .select("id")
    .eq("username", username)
    .maybeSingle();
  if (takenUsername) {
    return jsonError(isIntl ? "That username is already taken. Please choose another." : "이미 사용 중인 아이디입니다. 다른 아이디를 입력해 주세요.", 409);
  }

  // 중복 가입 원천 차단 — 이메일 · 연락처 · 이름+생년월일6+성별1
  const { data: takenEmail } = await db
    .from("crew_members")
    .select("id")
    .ilike("email", email)
    .maybeSingle();
  if (takenEmail) {
    return jsonError(
      isIntl ? "This email is already registered. Try resetting your password." : "이미 가입된 이메일입니다. 비밀번호 찾기를 이용해 주세요.",
      409,
    );
  }
  const { data: takenPhone } = await db
    .from("crew_members")
    .select("id")
    .eq("phone", phone)
    .maybeSingle();
  if (takenPhone) {
    return jsonError(
      isIntl ? "This phone number is already registered. Try resetting your password." : "이미 가입된 연락처입니다. 비밀번호 찾기를 이용해 주세요.",
      409,
    );
  }
  // 이름+생년월일6+성별1 중복은 DB 부분 유니크 인덱스(crew_members_identity_unique_idx)가 최종 판정한다 — 삽입 시 23505 → 안내

  // 이메일 인증번호 확인 완료 여부 (최근 30분 내 인증)
  const verifiedSince = new Date(Date.now() - 30 * 60_000).toISOString();
  const { data: verification } = await db
    .from("crew_email_verifications")
    .select("id")
    .ilike("email", email)
    .not("verified_at", "is", null)
    .gte("verified_at", verifiedSince)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!verification) {
    return jsonError(
      isIntl
        ? "Please verify your email first. Tap [Send code], then [Verify]."
        : "이메일 인증을 완료해 주세요. [인증번호 발송] 후 [인증 확인]을 해 주세요.",
    );
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);

  // 인증에 사용한 이메일 인증 기록은 가입 완료 후 정리(재사용 방지)
  const consumeVerification = async () => {
    await db.from("crew_email_verifications").delete().ilike("email", email);
  };

  // 선택 SQL(069_global_country_signup.sql)이 적용돼 있으면 country·time_zone 컬럼에 기록한다.
  //  · 마이그레이션 전에도 가입이 절대 실패하지 않도록 best-effort — 컬럼이 없으면 오류를 삼킨다.
  const saveCountryMeta = async (memberId: string) => {
    if (!isIntl) return;
    try {
      const { error: metaError } = await db
        .from("crew_members")
        .update({ country, time_zone: requestedTimeZone })
        .eq("id", memberId);
      if (metaError) console.warn("[signup] country meta skipped:", metaError.message);
    } catch {
      // 선택 컬럼 미적용 — 무시
    }
  };

  // 크루 없이 먼저 시작하기 — 무소속 회원(crew_id NULL), 가입 즉시 정식 계정
  if (mode === "solo") {
    const { data: created, error } = await db
      .from("crew_members")
      .insert({
        crew_id: null,
        name,
        phone,
        email,
        birth_date6: p.birthDate6,
        gender_digit: p.genderDigit,
        address: p.address,
        pb_5k: p.pb5k,
        pb_10k: p.pb10k,
        pb_half: p.pbHalf,
        pb_full: p.pbFull,
        username,
        password_hash: passwordHash,
        crew_role: "member",
        join_status: "approved",
        updated_at: now,
      })
      .select("id")
      .single();
    if (error || !created) {
      if (error?.code === "23505") {
        return jsonError(
          isIntl
            ? "This phone, email or member details are already registered. Try resetting your password."
            : "이미 가입된 연락처/이메일 또는 회원 정보입니다. 비밀번호 찾기를 이용해 주세요.",
          409,
        );
      }
      return jsonError(error?.message ?? (isIntl ? "Could not sign up." : "회원가입에 실패했습니다."), 500);
    }
    await saveCountryMeta(created.id);
    await consumeVerification();
    await recordInviteSignup(db, created.id, inviteSlug);
    const response = jsonOk({
      member: { id: created.id, name },
      crew: null,
      crewless: true,
      redirect: "/home?welcome=1",
    });
    const token = await issueSession(created.id, remember);
    setSessionCookie(response, token, remember);
    return response;
  }

  if (mode === "join") {
    const inviteCode = str(body.inviteCode).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const teamId = str(body.teamId) || null;
    if (!inviteCode) return jsonError(isIntl ? "Please enter the crew code." : "크루 코드를 입력해 주세요.");

    const { data: crewData } = await db
      .from("crews")
      .select(CREW_PUBLIC_COLUMNS)
      .eq("invite_code", inviteCode)
      .maybeSingle();
    if (!crewData) return jsonError(isIntl ? "That crew code doesn't match any crew." : "크루 코드가 맞지 않습니다.", 404);
    const crew = crewData as CrewRow;
    // 크루원 모집 마감(is_recruiting=false) 크루는 크루 코드 가입 신청을 서버에서 차단
    if (crew.is_recruiting === false) {
      return jsonError(
        isIntl ? "This crew is not accepting new members right now." : "현재 신규 크루원을 모집하지 않는 크루입니다.",
        403,
      );
    }

    let validTeamId: string | null = null;
    if (teamId) {
      const { data: team } = await db
        .from("crew_teams")
        .select("*")
        .eq("id", teamId)
        .eq("crew_id", crew.id)
        .maybeSingle();
      if (team) validTeamId = (team as CrewTeamRow).id;
    }

    const crewIsPending = (crew.approval_status ?? "approved") !== "approved";
    // 개설 승인 대기(pending) 크루는 코드로 모인 인원이 바로 10명 카운트에 포함되도록 즉시 승인,
    // 정식 승인 크루는 크루장·운영진 승인 전까지 '승인 대기(pending)'
    const joinStatus = crewIsPending ? "approved" : "pending";
    const { data: created, error } = await db
      .from("crew_members")
      .insert({
        crew_id: crew.id,
        name,
        phone,
        email,
        birth_date6: p.birthDate6,
        gender_digit: p.genderDigit,
        address: p.address,
        pb_5k: p.pb5k,
        pb_10k: p.pb10k,
        pb_half: p.pbHalf,
        pb_full: p.pbFull,
        username,
        password_hash: passwordHash,
        team_id: validTeamId,
        crew_role: "member",
        join_status: joinStatus,
        updated_at: now,
      })
      .select("id")
      .single();
    if (error || !created) {
      if (error?.code === "23505") {
        return jsonError(
          isIntl
            ? "This phone, email or member details are already registered. Try resetting your password."
            : "이미 가입된 연락처/이메일 또는 회원 정보입니다. 비밀번호 찾기를 이용해 주세요.",
          409,
        );
      }
      return jsonError(error?.message ?? (isIntl ? "Could not sign up." : "회원가입에 실패했습니다."), 500);
    }
    await saveCountryMeta(created.id);

    // 가입 승인제 — 승인된 크루는 크루장·운영진 승인 전까지 '승인 대기(pending)'
    // 승인 대기 신청이면 크루장·운영진 우측 상단 🔔 알림 (join 카테고리 · 인앱 + 웹 푸시)
    if (joinStatus === "pending" && created) {
      after(async () => {
        await notifyCrewJoinRequest({
          crewId: crew.id,
          crewName: crew.name,
          actorMemberId: (created as { id: string }).id,
          actorName: name,
        });
      });
    }
    let approvalStatus = crew.approval_status ?? "approved";
    let approvedNow = false;
    if (crewIsPending) {
      const { count } = await db
        .from("crew_members")
        .select("id", { count: "exact", head: true })
        .eq("crew_id", crew.id)
        .eq("join_status", "approved");
      if ((count ?? 0) >= CREW_APPROVAL_THRESHOLD) {
        const { error: approveErr } = await db
          .from("crews")
          .update({ approval_status: "approved", updated_at: now })
          .eq("id", crew.id)
          .eq("approval_status", "pending");
        if (!approveErr) {
          approvalStatus = "approved";
          approvedNow = true;
          await db.from("crew_subscription_events").insert({
            crew_id: crew.id,
            event_type: "status_changed",
            plan: crew.plan,
            note: `승인 크루원 ${count}명 도달 — 개설 자동 승인`,
          });
          // 개설 자동 승인 → 크루장·운영진에게 알림 (join 카테고리 · 인앱+웹 푸시)
          after(async () => {
            await notifyCrewApproved({ crewId: crew.id, crewName: crew.name });
          });
        }
      }
    }
    await consumeVerification();
    await recordInviteSignup(db, created.id, inviteSlug);

    const response = jsonOk({
      member: { id: created.id, name },
      crew: { id: crew.id, name: crew.name, approvalStatus },
      approvedNow,
      pending: joinStatus !== "approved",
      redirect: approvedNow ? "/home?approved=1" : crewIsPending ? "/home?welcome=1" : "/home?pending=1",
    });
    const token = await issueSession(created.id, remember);
    setSessionCookie(response, token, remember);
    return response;
  }

  // ── 새 크루 개설 — 3단계 활동 지역 + 50자 이내 소개 + 크루 코드(직접 입력 6~8자 또는 자동 발급) ──
  const crewName = str(body.crewName);
  const color = /^#[0-9a-fA-F]{6}$/.test(str(body.color)) ? str(body.color) : "#2563eb";
  const region = str(body.region);
  const regionCity = str(body.regionCity);
  const mainSpot = str(body.mainSpot).slice(0, 60) || null;
  const descriptionRaw = str(body.description);
  if (descriptionRaw.length > 50) {
    return jsonError(isIntl ? "Crew intro must be 50 characters or fewer." : "크루 소개는 50자 이내로 입력해 주세요.");
  }

  if (crewName.length < 2) return jsonError(isIntl ? "Please enter a crew name (at least 2 characters)." : "크루 이름을 2자 이상 입력해 주세요.");
  if (isIntl) {
    if (!isValidRegionForCountry(country, region)) {
      return jsonError("Please select your activity region.");
    }
  } else {
    if (!isValidProvince(region)) return jsonError("활동 지역 시/도를 선택해 주세요.");
    if (!isValidProvinceCity(region, regionCity)) return jsonError("활동 지역 시/군/구를 선택해 주세요.");
  }

  // 크루 코드 — 선택 입력(영문·숫자 6~8자, 대문자 자동 변환) · 비우면 서버가 무작위 6자리 자동 발급(중복 시 재발급)
  const customCodeResult = validateCustomCrewCode(body.crewCode);
  if (!customCodeResult.ok) return jsonError(customCodeResult.error);
  let inviteCode: string;
  if (customCodeResult.code) {
    const { data: clash } = await db.from("crews").select("id").eq("invite_code", customCodeResult.code).maybeSingle();
    if (clash) return jsonError("이미 사용 중인 크루 코드입니다. 다른 코드를 입력해 주세요.", 409);
    inviteCode = customCodeResult.code;
  } else {
    inviteCode = makeInviteCode(6);
    let codeFound = false;
    for (let i = 0; i < 12; i += 1) {
      const { data: clash } = await db.from("crews").select("id").eq("invite_code", inviteCode).maybeSingle();
      if (!clash) {
        codeFound = true;
        break;
      }
      inviteCode = makeInviteCode(i >= 8 ? 8 : 6);
    }
    if (!codeFound) return jsonError("크루 코드를 발급하지 못했습니다. 잠시 후 다시 시도해 주세요.", 500);
  }

  // 베타 모드(플랫폼 설정) ON → 새 크루 개설 즉시 정식 승인 / OFF → 첫 신청자 포함 10명 도달까지 pending
  const betaInstant = await getBetaInstantCrewApproval();
  const crewApprovalStatus = betaInstant ? "approved" : "pending";

  // 해외 크루는 선택 SQL(069)로 추가되는 country·time_zone 컬럼과 지역 CHECK 완화가 필요하다.
  //  · 마이그레이션 전이면 친절한 안내로 돌려보낸다(기존 KR 크루 개설은 그대로).
  const crewInsert: Record<string, unknown> = {
    name: crewName,
    tagline: null,
    color,
    region,
    region_city: regionCity || null,
    main_spot: mainSpot,
    description: descriptionRaw || null,
    invite_code: inviteCode,
    plan: "basic",
    subscription_status: "active",
    trial_ends_at: null,
    approval_status: crewApprovalStatus,
  };
  if (isIntl) {
    crewInsert.country = country;
    crewInsert.time_zone = requestedTimeZone;
  }
  const { data: crewData, error: crewError } = await db
    .from("crews")
    .insert(crewInsert)
    .select("*")
    .single();
  if (crewError || !crewData) {
    if (crewError?.code === "23505") {
      return jsonError(
        isIntl ? "That crew code is already in use. Please choose another." : "이미 사용 중인 크루 코드입니다. 다른 코드를 사용해 주세요.",
        409,
      );
    }
    if (isIntl && (crewError?.code === "23514" || crewError?.code === "42703" || crewError?.code === "PGRST204")) {
      return jsonError(
        "Global crew creation is not open yet. You can still join with a crew code or start solo — please check back soon.",
        400,
      );
    }
    return jsonError(crewError?.message ?? (isIntl ? "Could not create the crew." : "크루 개설에 실패했습니다."), 500);
  }
  const crew = crewData as CrewRow;

  const { data: created, error: memberError } = await db
    .from("crew_members")
    .insert({
      crew_id: crew.id,
      name,
      phone,
      email,
      birth_date6: p.birthDate6,
      gender_digit: p.genderDigit,
      address: p.address,
      pb_5k: p.pb5k,
      pb_10k: p.pb10k,
      pb_half: p.pbHalf,
      pb_full: p.pbFull,
      username,
      password_hash: passwordHash,
      crew_role: "owner",
      join_status: "approved",
      updated_at: now,
    })
    .select("id")
    .single();
  if (memberError || !created) {
    await db.from("crews").delete().eq("id", crew.id);
    if (memberError?.code === "23505") {
      return jsonError(
        isIntl
          ? "This phone, email or member details are already registered. Try resetting your password."
          : "이미 가입된 연락처/이메일 또는 회원 정보입니다. 비밀번호 찾기를 이용해 주세요.",
        409,
      );
    }
    return jsonError(memberError?.message ?? (isIntl ? "Could not sign up." : "회원가입에 실패했습니다."), 500);
  }
  await db.from("crews").update({ owner_member_id: created.id }).eq("id", crew.id);
  await saveCountryMeta(created.id);
  await consumeVerification();
  await recordInviteSignup(db, created.id, inviteSlug);

  await db.from("crew_subscription_events").insert({
    crew_id: crew.id,
    event_type: "created_trial",
    plan: "basic",
    note: betaInstant
      ? `${getPlan("basic").name}(무료) 플랜으로 크루 개설 · 베타 테스트 기간 개설 즉시 정식 승인`
      : `${getPlan("basic").name}(무료) 플랜으로 크루 개설 · 첫 신청자 포함 ${CREW_APPROVAL_THRESHOLD}명 도달 시 자동 승인`,
  });

  // 개설 승인 대기(pending) 크루 → 플랫폼 총관리자에게 승인 요청 알림 (join 카테고리 · 인앱+웹 푸시)
  if (crewApprovalStatus === "pending") {
    after(async () => {
      await notifyCrewApprovalRequest({
        crewId: crew.id,
        crewName: crew.name,
        actorMemberId: created.id,
        actorName: name,
      });
    });
  }

  const response = jsonOk({
    member: { id: created.id, name },
    crew: {
      id: crew.id,
      name: crew.name,
      inviteCode: crew.invite_code,
      approvalStatus: crew.approval_status,
    },
    redirect: "/home?welcome=1",
  });
  const token = await issueSession(created.id, remember);
  setSessionCookie(response, token, remember);
  return response;
}
