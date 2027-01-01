import type { Metadata } from "next";
import Link from "next/link";

import { PrivacyPageEn } from "@/components/legal/privacy-en";
import { getRequestLocale } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  if (locale === "en") {
    return {
      title: "Privacy Policy",
      description:
        "CrewOne Privacy Policy — what we collect, how we use and retain it, who processes it, your rights and how to contact us.",
    };
  }
  return {
    title: "개인정보처리방침",
    description: "CrewOne(크루원) 개인정보처리방침 — 수집 항목, 수집 목적, 보유·파기, 타인 비공개 원칙, 문의처를 안내합니다.",
  };
}

const UPDATED = "2026년 12월 21일";

export default async function PrivacyPage() {
  // 🌐 crewone_country 쿠키가 SG·MY·PH(en)면 English Privacy Policy, KR·없음이면 기존 한국어 원문 그대로
  const locale = await getRequestLocale();
  if (locale === "en") return <PrivacyPageEn />;
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="privacy-page">
      <section className="panel relative overflow-hidden p-5 sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 to-sky-400" />
        <div className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">CREW ONE LEGAL</div>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">개인정보처리방침</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          크루원(CrewOne)은 회원의 개인정보를 소중히 여기며, 수집·이용·보관·파기 전 과정에서 안전하게 보호하기 위해
          최선을 다합니다. 최종 업데이트: {UPDATED}
        </p>
      </section>

      <section className="panel space-y-6 p-5 text-[13px] leading-relaxed text-slate-700 sm:p-8">
        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">1. 수집하는 개인정보 항목</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-sky-100 bg-sky-50/70 text-[11px] text-slate-500">
                  <th className="px-3 py-2 font-bold">구분</th>
                  <th className="px-3 py-2 font-bold">수집 항목</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-50">
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">계정·회원 식별</td>
                  <td className="px-3 py-2.5">아이디(이메일 형식 가능), 비밀번호(암호화 해시 저장), 이름, 연락처</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">본인 확인·안내</td>
                  <td className="px-3 py-2.5">생년월일 앞 6자리, 성별(주민등록번호 뒷자리 1자리), 이메일(선택), 주소(선택)</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">러닝 프로필</td>
                  <td className="px-3 py-2.5">개인 기록(PB 5K/10K/하프/풀), 대표 PB, 한 줄 소개, 크루·팀 소속 및 역할</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">가민 연동 데이터</td>
                  <td className="px-3 py-2.5">가민 사용자 ID, OAuth 연동 토큰·만료 시각, 연동 설정 일시, 러닝 활동 데이터(활동 일시·종목·거리·시간·페이스·요약 정보)</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">이용 기록</td>
                  <td className="px-3 py-2.5">크루방·광장 게시글·댓글·첨부 사진, 대회 참여 신청·종목, 주간 훈련 참여, 조회·추천 기록, 로그인 세션 쿠키(60일)</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">자동 수집</td>
                  <td className="px-3 py-2.5">접속 IP·기기·브라우저 정보, 서비스 이용 일시·오류 로그 (호스팅·보안 목적)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">2. 개인정보의 수집·이용 목적</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>회원 식별, 로그인 유지(세션), 중복 가입 방지, 비밀번호 재설정 안내</li>
            <li>크루 개설·가입 승인·운영 및 크루원 관리</li>
            <li>크루 마일리지·이번 달/오늘 누적 거리·시즌 랭킹 집계 (가민 연동 설정 일시 이후 활동만 반영)</li>
            <li>가민 활동 데이터 기반 VDOT 산출 및 이지런(E)·마라톤(M)·템포(T)·인터벌(I)·리피티션(R) 훈련 페이스와 주간 훈련 추천 (수기 입력 PB는 프로필 참고용으로만 보관)</li>
            <li>경품 이벤트·대회 관련 안내, 중요 공지(서비스·약관 변경) 전달</li>
            <li>게시판 도배 방지·부정 이용 방지·보안 및 서비스 품질 개선</li>
          </ul>
          <p className="mt-1.5">
            수집한 정보는 위 목적 범위 내에서만 이용하며, 목적이 변경되는 경우 필요한 동의를 별도로 받습니다.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">3. 타인에게 공개되지 않는 정보 (비공개 원칙)</h2>
          <p className="mt-1.5">
            <b className="text-slate-900">생년월일·성별·연락처·주소·이메일·로그인 아이디</b>는 본인 전용 정보이며,
            다른 크루원의 프로필 카드, 광장 게시판, 랭킹, 크루원 목록 및 공개 API 응답에 절대 포함되지 않습니다.
          </p>
          <p className="mt-1.5">
            공개 프로필 카드에는 이름, 소속 크루·팀, 역할(크루장·운영진·크루원), 한 줄 소개, PB·대표 PB, 이번 달·누적
            마일리지, 가민 연동 인증 여부, 최근 러닝 기록 요약만 표시됩니다.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">4. 보유 및 이용 기간, 파기</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>회원의 개인정보는 원칙적으로 회원 탈퇴 또는 서비스 이용 종료 시 지체 없이 파기합니다.</li>
            <li>다만 관련 법령(전자상거래법, 통신비밀보호법 등)에 따라 보존이 필요한 경우 해당 기간 동안 분리·보관합니다.</li>
            <li>전자적 파일 형태의 정보는 복구할 수 없는 방법으로 삭제하며, 게시글 삭제 시 연결된 사진 파일도 저장소에서 함께 삭제합니다.</li>
            <li>로그인 세션은 최대 60일간 유효하며 만료·로그아웃·비밀번호 재설정 시 종료됩니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">5. 제3자 제공 및 처리위탁</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>크루원은 원칙적으로 회원의 개인정보를 제3자에게 판매·제공하지 않습니다.</li>
            <li>서비스 운영을 위해 아래 업체에 인프라를 위탁하며, 위탁 목적 범위 내에서만 데이터가 처리됩니다.
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                <li><b className="text-slate-800">Supabase Inc.</b> — 데이터베이스·사진 저장소·인증 호스팅 (국외 이전 가능)</li>
                <li><b className="text-slate-800">Vercel Inc.</b> — 웹 호스팅·콘텐츠 전송·배포 (국외 이전 가능)</li>
                <li><b className="text-slate-800">Garmin Ltd.</b> — 회원 동의 시 가민 커넥트 OAuth 연동 및 러닝 활동 데이터 수신</li>
              </ul>
            </li>
            <li>법령에 따른 수사기관의 적법한 요청이 있는 경우를 제외하고는 회원 동의 없이 제공하지 않습니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">6. 가민 연동 데이터 처리 원칙</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>가민 연동은 회원이 직접 OAuth 승인을 완료한 경우에만 개시되며, 연동 해제(/me)를 통해 언제든 중단할 수 있습니다.</li>
            <li>개인 마일리지(내 훈련 러닝 기록·이번 달/오늘 누적 거리)는 <b className="text-slate-800">가민 러닝 기록(야외·트레드밀·트레일·트랙)의 실제 거리</b>를 그대로 반영합니다.</li>
            <li>시즌·대항전·챌린지 집계에는 해당 시즌·크루·챌린지가 직접 설정한 룰(인정 종목·최소 거리·일일 상한·주말 배수)이 설정된 경우에만 그 집계 화면에 한해 적용됩니다.</li>
            <li>내 러닝 기록 공개 여부는 /me·/account에서 설정할 수 있으며, 비공개로 설정하면 다른 회원의 프로필 카드에 최근 러닝 기록이 표시되지 않습니다.</li>
            <li>연동 해제 시 크루원의 가민 연동 정보(토큰)는 삭제되며, 다른 서비스에 연결된 가민 연동은 별도로 유지됩니다.</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">7. 정보주체의 권리</h2>
          <p className="mt-1.5">
            회원은 언제든지 <Link href="/account" className="font-bold text-blue-700 hover:underline">프로필 · 기본정보 수정</Link>에서
            자신의 개인정보·프로필·PB·대표 PB를 열람·수정할 수 있고, 비밀번호를 변경하거나 크루를 탈퇴할 수 있습니다.
            개인정보 삭제·처리 정지·탈퇴를 요청하려면 아래 문의처로 연락해 주세요.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">8. 쿠키 및 세션</h2>
          <p className="mt-1.5">
            크루원은 로그인 상태 유지를 위해 필수 쿠키(HttpOnly, SameSite=Lax, Secure, 최대 60일)만 사용합니다.
            맞춤형 광고·추적을 위한 제3자 마케팅 쿠키는 사용하지 않습니다.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">9. 안전성 확보 조치</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>비밀번호는 scrypt 해시로 암호화하여 저장하며 원문을 보관하지 않습니다.</li>
            <li>민감 정보 조회·관리 화면은 권한 있는 사용자로 제한하고, 데이터베이스 접근은 서버 측 권한 제어를 적용합니다.</li>
            <li>전송 구간은 HTTPS(TLS)로 암호화합니다.</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">10. 개인정보 보호책임자 및 문의처</h2>
          <div className="mt-2 rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-[12.5px]">
            <div className="font-extrabold text-slate-800">CrewOne</div>
            <div className="mt-1 text-slate-600">개인정보 관련 문의: <a href="mailto:contact@crewone.co.kr" className="font-bold text-blue-700 hover:underline">contact@crewone.co.kr</a></div>
            <div className="mt-0.5 text-slate-500">시행일: {UPDATED}</div>
          </div>
          <p className="mt-2 text-[11.5px] text-slate-500">
            침해사고·불만 처리를 위해 문의를 접수하며, 관련 법령에 따라 신속히 처리합니다.
          </p>
        </article>
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/terms" className="btn-ghost !py-2 !text-[12.5px]">
          이용약관 보기 →
        </Link>
        <Link href="/" className="btn-ghost !py-2 !text-[12.5px]">
          CrewOne 홈으로
        </Link>
      </div>
    </div>
  );
}
