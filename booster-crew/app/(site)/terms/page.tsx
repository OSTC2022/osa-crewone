import type { Metadata } from "next";
import Link from "next/link";

import { TermsPageEn } from "@/components/legal/terms-en";
import { getRequestLocale } from "@/lib/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  if (locale === "en") {
    return {
      title: "Terms of Service",
      description:
        "CrewOne Terms of Service — using the service, running crews, community rules, anti-spam limits and disclaimers.",
    };
  }
  return {
    title: "이용약관",
    description: "CrewOne(크루원) 서비스 이용약관 — 서비스 이용, 크루 운영, 게시판 이용 제한, 면책 사항을 안내합니다.",
  };
}

const UPDATED = "2026년 12월 21일";

export default async function TermsPage() {
  // 🌐 crewone_country 쿠키가 SG·MY·PH(en)면 English Terms of Service, KR·없음이면 기존 한국어 원문 그대로
  const locale = await getRequestLocale();
  if (locale === "en") return <TermsPageEn />;
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="terms-page">
      <section className="panel relative overflow-hidden p-5 sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 to-sky-400" />
        <div className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">CREW ONE LEGAL</div>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">이용약관</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          본 약관은 크루원(CrewOne, 이하 &ldquo;서비스&rdquo;)의 이용 조건과 절차, 회원과 운영자의 권리·의무 및 책임
          사항을 규정합니다. 최종 업데이트: {UPDATED}
        </p>
      </section>

      <section className="panel space-y-6 p-5 text-[13px] leading-relaxed text-slate-700 sm:p-8">
        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제1조 (목적)</h2>
          <p className="mt-1.5">
            이 약관은 크루원(CrewOne, 이하 &ldquo;운영자&rdquo;)가 제공하는 전국 러닝 크루 커뮤니티 서비스
            크루원(CrewOne)과 관련하여 회원의 가입, 서비스 이용, 크루 운영, 게시물 관리 및 책임 사항을 정하는 것을
            목적으로 합니다.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제2조 (정의)</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>&ldquo;서비스&rdquo;란 크루원 웹사이트 및 이에 부속된 기능(크루방, 광장, 주간 훈련표, 대회 일정, 가민 연동, VDOT·훈련 페이스, 명예의 전당 등)을 말합니다.</li>
            <li>&ldquo;회원&rdquo;이란 약관에 동의하고 계정을 생성한 이용자를 말합니다.</li>
            <li>&ldquo;크루&rdquo;란 회원이 개설하거나 참여하는 러닝 모임 단위를 말하며, 크루장(owner)·운영진(manager)·크루원(member)으로 역할이 나뉩니다.</li>
            <li>&ldquo;게시물&rdquo;이란 회원이 크루방·광장 등에 작성한 글, 댓글, 사진, 링크 및 기타 정보를 말합니다.</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제3조 (약관의 효력 및 변경)</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>이 약관은 서비스 화면에 게시함으로써 효력이 발생합니다.</li>
            <li>운영자는 관련 법령을 위배하지 않는 범위에서 약관을 개정할 수 있으며, 개정 시 사전에 서비스 내 공지로 안내합니다.</li>
            <li>개정 약관에 동의하지 않는 회원은 서비스 이용을 중단하고 탈퇴할 수 있습니다. 변경 안내 후 계속 이용하는 경우 개정 약관에 동의한 것으로 봅니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제4조 (회원가입 및 계정 관리)</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>회원가입은 아이디(이메일 형식 가능), 비밀번호, 이름, 생년월일 앞 6자리·성별 1자리, 연락처 등 필수 정보를 입력하고 약관 및 개인정보처리방침에 동의함으로써 완료됩니다.</li>
            <li>회원은 자신의 계정과 비밀번호를 안전하게 관리할 책임이 있으며, 타인에게 양도·대여할 수 없습니다.</li>
            <li>비밀번호는 일방향 암호화(scrypt 해시)되어 저장되며, 운영자도 원래 비밀번호를 알 수 없습니다.</li>
            <li>크루 코드는 해당 크루 내부에서만 확인할 수 있으며, 회원은 이를 무단으로 외부에 공개하거나 상업적으로 이용해서는 안 됩니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제5조 (크루 개설·운영 및 역할)</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>새 크루는 무료로 개설할 수 있으며, 운영 정책에 따라 일정 인원이 모이거나 운영자 승인을 거쳐 정식 승인됩니다.</li>
            <li>크루장은 운영진 선임·해임, 크루장 양도, 가입 신청 승인·거절, 크루원 내보내기, 공지·상단 고정 등 크루 운영 권한을 가집니다.</li>
            <li>크루 내에서 발생하는 모임·정기런·훈련·대회 참가는 회원 간 자발적 약속이며, 개별 크루의 운영 규칙은 크루 내부에서 정합니다.</li>
            <li>운영자는 서비스 질서 유지를 위해 필요한 경우 크루·게시물·계정에 대해 이용 제한 또는 삭제 조치를 할 수 있습니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제6조 (게시판 이용 및 도배·부정이용 제한)</h2>
          <p className="mt-1.5">
            서비스의 쾌적한 커뮤니티 운영을 위해 게시판(크루방·광장)에는 다음의 이용 제한이 자동 적용됩니다.
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>글 작성: 최근 30초 쿨타임, 1시간 최대 5건, 24시간 최대 15건 (일반 회원 기준)</li>
            <li>댓글 작성: 최근 10초 쿨타임, 1시간 최대 20건, 24시간 최대 60건 (일반 회원 기준)</li>
            <li>10분 이내 동일한 제목·본문(댓글은 동일 본문)의 반복 게시 차단</li>
            <li>광장 [공지] 말머리 작성과 상단 고정은 플랫폼 관리자만 가능하며, 운영 목적의 공지·안내는 제한이 면제될 수 있습니다.</li>
          </ul>
          <p className="mt-1.5">
            회원은 타인을 비방하거나 허위 정보, 광고·스팸, 음란물, 저작권을 침해하는 내용, 개인정보를 무단으로 유포하는
            게시물을 작성해서는 안 됩니다. 위반 게시물은 사전 통지 없이 삭제될 수 있습니다.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제7조 (가민 연동·마일리지·훈련 추천)</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>회원은 가민 커넥트 연동을 통해 러닝 활동 데이터를 크루원에 자동 반영할 수 있습니다.</li>
            <li>개인 마일리지(내 훈련 러닝 기록·이번 달/오늘 누적 거리)는 <b className="text-slate-900">가민 러닝 기록(야외·트레드밀·트레일·트랙)의 실제 거리</b>가 그대로 반영됩니다. 시즌·대항전·챌린지 집계에는 해당 시즌·크루·챌린지가 설정한 룰(인정 종목·최소 거리·일일 상한·주말 배수)이 설정된 경우에만 그 집계에 한해 적용됩니다.</li>
            <li>가민 데이터 또는 입력 기록은 사용자의 실제 활동을 바탕으로 하지만, 기기·동기화 환경에 따라 지연·누락·오차가 발생할 수 있습니다.</li>
            <li>VDOT·훈련 페이스·주간 추천은 일반적인 러닝 과학 공식(잭 대니얼스 VDOT 등)을 활용한 참고 정보이며, 의학적 진단이나 개별 코칭을 대체하지 않습니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제8조 (회원의 의무 및 금지행위)</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>타인의 계정·개인정보를 도용하거나 허위 정보로 가입하는 행위</li>
            <li>자동화 프로그램·매크로 등을 이용해 비정상적으로 서비스에 접근하거나 데이터를 수집하는 행위</li>
            <li>서비스의 안정적 운영을 방해하거나 보안 취약점을 악용하는 행위</li>
            <li>운영자 또는 제3자의 지식재산권·초상권·개인정보를 침해하는 행위</li>
            <li>법령 또는 공공질서·미풍양속에 반하는 행위</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제9조 (게시물의 관리 및 저작권)</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>회원이 작성한 게시물의 저작권은 작성자 본인에게 귀속됩니다.</li>
            <li>회원은 서비스 운영·홍보·화면 표시를 위해 필요한 범위에서 운영자가 게시물을 노출·복제·편집할 수 있도록 허락합니다.</li>
            <li>회원은 자신이 권리를 갖지 않은 사진·글·영상을 무단으로 게시해서는 안 되며, 유튜브 등 외부 링크의 저작권은 해당 권리자에게 있습니다.</li>
            <li>게시글·사진이 삭제되면 연결된 서비스 저장소의 사진 파일도 함께 삭제될 수 있습니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제10조 (서비스의 변경·중단)</h2>
          <p className="mt-1.5">
            운영자는 서비스의 전부 또는 일부를 개선·변경하거나, 시스템 점검·장애·천재지변·제3자 서비스(Supabase,
            Vercel, 가민 등)의 사정으로 서비스를 일시 중단할 수 있습니다. 무료로 제공되는 기능은 사전 고지 후 변경·종료될
            수 있습니다.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제11조 (면책 조항)</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>러닝·마라톤·훈련 및 대회 참가는 회원 본인의 건강 상태와 책임 아래 이루어져야 하며, 운영자는 운동 중 발생한 부상·사고·질병에 대해 책임을 지지 않습니다.</li>
            <li>운영자는 회원 간 또는 회원과 제3자 간에 발생한 분쟁(크루 내 약속·모임·거래 포함)에 개입하지 않으며 책임을 지지 않습니다.</li>
            <li>운영자는 천재지변, 통신 장애, 제3자 서비스 장애, 회원의 귀책사유로 인한 서비스 이용 장애에 대해 책임을 지지 않습니다.</li>
            <li>광장·크루방에 게시된 대회 일정·정보·훈련 추천은 참고 자료이며, 운영자는 정보의 최신성·정확성을 보증하지 않습니다.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">제12조 (준거법 및 문의)</h2>
          <p className="mt-1.5">
            본 약관은 대한민국 법률에 따라 해석되며, 서비스 이용 관련 문의는 아래 연락처로 보내 주세요.
          </p>
          <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-[12.5px]">
            <div className="font-extrabold text-slate-800">CrewOne</div>
            <div className="mt-1 text-slate-600">이메일: <a href="mailto:contact@crewone.co.kr" className="font-bold text-blue-700 hover:underline">contact@crewone.co.kr</a></div>
            <div className="mt-0.5 text-slate-500">시행일: {UPDATED}</div>
          </div>
        </article>
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/privacy" className="btn-ghost !py-2 !text-[12.5px]">
          개인정보처리방침 보기 →
        </Link>
        <Link href="/" className="btn-ghost !py-2 !text-[12.5px]">
          CrewOne 홈으로
        </Link>
      </div>
    </div>
  );
}
