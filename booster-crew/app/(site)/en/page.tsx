import type { Metadata } from "next";
import Link from "next/link";

import { CrewOneWordmark } from "@/components/crewone-logo";
import { COUNTRY_LIST } from "@/lib/i18n/countries";
import {
  SITE_LOCALE_EN,
  SITE_NAME_EN,
  SITE_OG_IMAGE_ALT_EN,
  SITE_OG_IMAGE_EN,
  SITE_OG_IMAGE_HEIGHT,
  SITE_OG_IMAGE_WIDTH,
  SITE_URL,
} from "@/lib/site-brand";

export const metadata: Metadata = {
  title: "CrewOne — Run together, anywhere",
  description:
    "CrewOne is a free running-crew platform: crew boards, shared calendars, weekly runs, races and more. Sign up in seconds for Singapore, Malaysia and the Philippines.",
  // 🌐 한/영 상호 연결 — /en ↔ / (x-default 는 한국어 홈)
  alternates: {
    canonical: "/en",
    languages: {
      ko: "/",
      en: "/en",
      "x-default": "/",
    },
  },
  openGraph: {
    title: `CrewOne — Run together, anywhere · ${SITE_NAME_EN}`,
    description:
      "A free running-crew platform for crews everywhere — crew boards, shared calendars, weekly runs and races.",
    url: `${SITE_URL}/en`,
    siteName: SITE_NAME_EN,
    locale: SITE_LOCALE_EN,
    type: "website",
    images: [
      {
        url: SITE_OG_IMAGE_EN,
        width: SITE_OG_IMAGE_WIDTH,
        height: SITE_OG_IMAGE_HEIGHT,
        alt: SITE_OG_IMAGE_ALT_EN,
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: `CrewOne — Run together, anywhere · ${SITE_NAME_EN}`,
    description: "A free running-crew platform for crews everywhere.",
    images: [SITE_OG_IMAGE_EN],
  },
};

const FEATURES: { icon: string; title: string; body: string }[] = [
  {
    icon: "🏃",
    title: "Weekly runs & RSVP",
    body: "Post regular runs and events on your crew calendar. Guests can RSVP with a nickname — no login needed.",
  },
  {
    icon: "📅",
    title: "Shared crew calendar",
    body: "One link shows every run and race for the whole crew. Recurring runs, races and meet-ups in one place.",
  },
  {
    icon: "🗳️",
    title: "Crew board & votes",
    body: "Announcements, gear talk and course tips — plus quick votes for the next meet-up or race.",
  },
  {
    icon: "🎽",
    title: "Free to start",
    body: "CrewOne is free for runners and crews. Create a crew, invite friends with a code and start running.",
  },
];

const STEPS = [
  { n: "1", title: "Pick your country", body: "Choose your country on this page or with the 🌐 globe button anywhere." },
  { n: "2", title: "Quick sign-up", body: "Local phone number, date of birth and region — the form adapts to your country." },
  { n: "3", title: "Run together", body: "Join a crew with a code or start your own crew in minutes." },
];

export default function EnglishLandingPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 py-2" data-testid="en-landing-page">
      <section className="panel relative overflow-hidden p-6 text-center sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-56 w-56 rounded-full bg-sky-100 blur-3xl" />
        <div className="relative flex flex-col items-center">
          <CrewOneWordmark className="h-20" />
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-3 py-1 text-[11.5px] font-extrabold text-blue-700 ring-1 ring-sky-100">
            🌏 Global · English
          </p>
          <h1 className="mt-3 text-2xl font-extrabold leading-tight text-slate-900 sm:text-3xl">
            Run together, anywhere.
          </h1>
          <p className="mt-2 max-w-lg text-[13.5px] leading-relaxed text-slate-600">
            CrewOne is a free platform for running crews — crew boards, shared calendars, weekly runs and races.
            Pick your country and sign up in under a minute.
          </p>
          <div className="mt-4 flex w-full flex-col items-stretch justify-center gap-2 sm:flex-row">
            <Link href="/login?tab=signup&country=SG" className="btn-primary !px-5" data-testid="en-cta-signup">
              Sign up free →
            </Link>
            <Link href="/login?tab=login" className="btn-ghost !px-5" data-testid="en-cta-login">
              Log in
            </Link>
          </div>
          <p className="mt-2 text-[11.5px] text-slate-400">Already a member in Korea? Your account works here too — just log in.</p>
        </div>
      </section>

      <section aria-labelledby="en-countries">
        <h2 id="en-countries" className="mb-2 px-1 text-[14px] font-extrabold text-slate-900">
          Choose your country
        </h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" data-testid="en-country-grid">
          {COUNTRY_LIST.map((c) => {
            const isKr = c.code === "KR";
            return (
              <Link
                key={c.code}
                href={`/login?tab=signup&country=${c.code}`}
                data-testid={`en-country-${c.code}`}
                className="panel flex items-center gap-3 p-3.5 transition-colors hover:border-blue-200 hover:bg-sky-50/60"
              >
                <span className="text-[28px] leading-none" aria-hidden="true">
                  {c.flag}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] font-extrabold text-slate-900">{c.name}</span>
                  <span className="block text-[11.5px] font-semibold text-slate-500">
                    {c.dialCode} · {c.timeZone.replace(/_/g, " ")} · {isKr ? "Korean sign-up" : "English sign-up"}
                  </span>
                </span>
                <span className="shrink-0 text-[12px] font-extrabold text-blue-600">{c.code} →</span>
              </Link>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="en-features">
        <h2 id="en-features" className="mb-2 px-1 text-[14px] font-extrabold text-slate-900">
          What you get
        </h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title} className="panel p-4">
              <div className="text-[20px] leading-none" aria-hidden="true">
                {f.icon}
              </div>
              <h3 className="mt-2 text-[13.5px] font-extrabold text-slate-900">{f.title}</h3>
              <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="en-steps" className="panel p-4 sm:p-5">
        <h2 id="en-steps" className="text-[14px] font-extrabold text-slate-900">
          How it works
        </h2>
        <ol className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {STEPS.map((s) => (
            <li key={s.n} className="rounded-xl border border-sky-100 bg-sky-50/60 p-3">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-blue-600 text-[12px] font-extrabold text-white">
                {s.n}
              </span>
              <div className="mt-1.5 text-[12.5px] font-extrabold text-slate-900">{s.title}</div>
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-slate-600">{s.body}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4 text-center">
          <Link
            href="/login?tab=signup&country=MY"
            className="inline-block rounded-xl bg-blue-600 px-5 py-2.5 text-[13px] font-extrabold text-white transition hover:bg-blue-700"
          >
            Start your crew — it&apos;s free →
          </Link>
        </div>
      </section>

      <p className="text-center text-[11.5px] text-slate-400">
        <Link href="/" className="font-bold text-blue-600 hover:underline">
          ← CrewOne home
        </Link>
      </p>
    </div>
  );
}
