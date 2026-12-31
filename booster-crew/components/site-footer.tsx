import Link from "next/link";

import { CrewOneLogo } from "@/components/crewone-logo";

export function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-sky-100 bg-gradient-to-b from-white to-sky-50/80" data-testid="site-footer">
      <div className="mx-auto grid w-full max-w-6xl gap-7 px-4 py-8 sm:px-6 lg:grid-cols-[1.5fr_0.8fr_0.8fr] lg:gap-10 lg:px-8">
        <div>
          <CrewOneLogo href="/" sizeClassName="h-9 sm:h-10" />
          <p className="mt-3 max-w-sm text-[12.5px] leading-relaxed text-slate-500">
            전국 러닝 크루가 모이는 크루원.
            <br />
            시계 자동 연동·크루방·광장·주간 훈련표·대회 일정까지 한 곳에서 함께 달려요.
          </p>
          <a
            href="mailto:contact@crewone.co.kr"
            data-testid="footer-contact"
            className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-white px-3 py-1.5 text-[12px] font-bold text-slate-700 shadow-sm transition hover:border-blue-300 hover:text-blue-700"
          >
            운영 문의 · contact@crewone.co.kr
          </a>
        </div>

        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:gap-x-6 lg:contents" data-testid="footer-link-columns">
          <div>
            <div className="text-[10.5px] font-extrabold tracking-[0.18em] text-slate-400">COMMUNITY</div>
            <div className="mt-2.5 grid gap-2 text-[12.5px] font-bold text-slate-600">
              <Link href="/lounge" className="transition hover:text-blue-700">
                광장
              </Link>
              <Link href="/lounge?tab=marathon" className="transition hover:text-blue-700">
                대회 일정
              </Link>
              <Link href="/live" className="transition hover:text-blue-700">
                라이브 트래킹
              </Link>
              <Link href="/hall" className="transition hover:text-blue-700">
                명예의 전당
              </Link>
              <Link href="/board" className="transition hover:text-blue-700">
                대항전 보드
              </Link>
              <Link href="/guides" data-testid="footer-guides" className="transition hover:text-blue-700">
                러닝 가이드
              </Link>
            </div>
          </div>

          <div>
            <div className="text-[10.5px] font-extrabold tracking-[0.18em] text-slate-400">INFORMATION</div>
            <div className="mt-2.5 grid gap-2 text-[12.5px] font-bold text-slate-600">
              <Link href="/terms" data-testid="footer-terms" className="transition hover:text-blue-700">
                이용약관
              </Link>
              <Link href="/privacy" data-testid="footer-privacy" className="transition hover:text-blue-700">
                개인정보처리방침
              </Link>
              <Link href="/login?tab=signup" className="transition hover:text-blue-700">
                회원가입
              </Link>
              <Link href="/login?tab=login" className="transition hover:text-blue-700">
                로그인
              </Link>
            </div>
          </div>
        </div>
      </div>
      <div className="border-t border-sky-100">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-1 px-4 py-4 text-[11.5px] text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>© 2026 CrewOne. All rights reserved.</span>
          <span>CrewOne — 전국 러닝 크루가 모이는 크루원</span>
        </div>
      </div>
    </footer>
  );
}
