import Link from "next/link";

/**
 * CrewOne — Privacy Policy (English, for SG · MY · PH)
 *  · Mirrors the Korean Privacy page (app/(site)/privacy/page.tsx) section by section,
 *    plus a plain-language summary of local rights under the Singapore PDPA, Malaysia PDPA
 *    and the Philippines Data Privacy Act (general notice only, not legal advice).
 *  · Rendered only when the request locale is en (crewone_country cookie = SG/MY/PH).
 *  · All visible copy is English — no Korean characters anywhere in this file.
 */
export const PRIVACY_UPDATED_EN = "December 21, 2026";

export function PrivacyPageEn() {
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="privacy-page">
      <section className="panel relative overflow-hidden p-5 sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 to-sky-400" />
        <div className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">CREW ONE LEGAL</div>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">Privacy Policy</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          CrewOne respects your personal information and works to protect it through collection, use, storage and
          deletion. Last updated: {PRIVACY_UPDATED_EN}
        </p>
      </section>

      <section className="panel space-y-6 p-5 text-[13px] leading-relaxed text-slate-700 sm:p-8">
        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">1. Personal information we collect</h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full min-w-[520px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-sky-100 bg-sky-50/70 text-[11px] text-slate-500">
                  <th className="px-3 py-2 font-bold">Category</th>
                  <th className="px-3 py-2 font-bold">What we collect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-sky-50">
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">Account &amp; identity</td>
                  <td className="px-3 py-2.5">Username (an email address may be used), password (stored as a one-way hash), name, phone number</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">Verification &amp; contact</td>
                  <td className="px-3 py-2.5">Email address (for sign-up verification and password reset), date of birth (stored as 6 digits), gender (optional where offered), address (optional), country and time zone chosen at sign-up</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">Social sign-in</td>
                  <td className="px-3 py-2.5">If you sign up with Google or Kakao: your provider account ID, email address and profile name</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">Running profile</td>
                  <td className="px-3 py-2.5">Personal records (PB 5K/10K/half/full), featured PB, short bio, crew and team membership and role</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">Garmin data</td>
                  <td className="px-3 py-2.5">Garmin user ID, OAuth link token and expiry time, link settings and timestamps, running activity data (time, activity type, distance, duration, pace, summary)</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">Usage records</td>
                  <td className="px-3 py-2.5">Crew room and lounge posts, comments and attached photos, race entries, weekly training participation, view and reaction records, login session cookie (60 days)</td>
                </tr>
                <tr>
                  <td className="px-3 py-2.5 font-bold text-slate-700">Automatically collected</td>
                  <td className="px-3 py-2.5">IP address, device and browser information, time of use and error logs (for hosting and security)</td>
                </tr>
              </tbody>
            </table>
          </div>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">2. How we use personal information</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Identifying members, keeping you signed in (session), preventing duplicate accounts and sending password reset instructions</li>
            <li>Creating crews, approving join requests, running crews and managing members</li>
            <li>Calculating crew mileage, month-to-date and today&apos;s distance and season rankings (only activities after the time Garmin sync was connected are included)</li>
            <li>Calculating VDOT from Garmin activity data and suggesting easy (E), marathon (M), tempo (T), interval (I) and repetition (R) paces and weekly training (manually entered PBs are kept for profile reference only)</li>
            <li>Sending event, race and important service or policy notices</li>
            <li>Preventing spam and misuse, keeping the Service secure and improving its quality</li>
          </ul>
          <p className="mt-1.5">
            We use information only for the purposes above. If a purpose changes, we will ask for separate consent
            where required.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">3. Information kept private from others</h2>
          <p className="mt-1.5">
            <b className="text-slate-900">Date of birth, gender, phone number, address, email address and login username</b>{" "}
            are for you only. They are never included in other members&apos; profile cards, the lounge, rankings, member
            lists or public API responses.
          </p>
          <p className="mt-1.5">
            Public profile cards show only your name, crew and team, role (owner, manager or member), short bio, PBs
            and featured PB, month-to-date and total mileage, whether Garmin sync is connected, and a summary of recent
            running records.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">4. Retention and deletion</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>As a rule, personal information is deleted without delay when you delete your account or stop using the Service.</li>
            <li>Where applicable law (for example e-commerce or communications laws that apply to us) requires us to keep certain records, we store them separately for that period.</li>
            <li>Electronic files are deleted in a way that cannot be recovered. When a post is deleted, its attached photo file is deleted from storage as well.</li>
            <li>Login sessions are valid for up to 60 days and end on expiry, logout or a password reset.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">5. Sharing with third parties and service providers</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>CrewOne does not sell or provide your personal information to third parties.</li>
            <li>
              We use the following providers to run the Service, and data is processed only for the purposes listed.
              Because these providers operate globally, your data may be stored or processed outside your country.
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                <li><b className="text-slate-800">Supabase Inc.</b> — database, photo storage and authentication hosting</li>
                <li><b className="text-slate-800">Vercel Inc.</b> — web hosting, content delivery and deployment</li>
                <li><b className="text-slate-800">Garmin Ltd.</b> — Garmin Connect OAuth link and activity data, only when you connect it</li>
                <li><b className="text-slate-800">Google / Kakao</b> — only when you choose social sign-in, to confirm your profile</li>
              </ul>
            </li>
            <li>We do not disclose your information without your consent except where a lawful request is made by an authority under applicable law.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">6. Garmin data principles</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Garmin sync starts only after you complete OAuth approval yourself, and you can stop it at any time by disconnecting in your account settings.</li>
            <li>Personal mileage (your training run records and month-to-date and today&apos;s distance) reflects the <b className="text-slate-800">actual distance of your Garmin running activities (outdoor, treadmill, trail and track)</b>.</li>
            <li>Season, battle and challenge totals apply rules set for that season, crew or challenge (eligible activity types, minimum distance, daily cap, weekend multiplier) only to that total.</li>
            <li>You can choose whether to show your running records in your profile settings. When set to private, recent records are not shown on other members&apos; profile cards.</li>
            <li>When you disconnect Garmin, CrewOne deletes its link token. Connections to other services remain unchanged.</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">7. Your rights</h2>
          <p className="mt-1.5">
            You can view and edit your personal information, profile, PBs and featured PB at any time in{" "}
            <Link href="/account" className="font-bold text-blue-700 hover:underline">
              Profile &amp; account settings
            </Link>
            , change your password, or leave a crew. To request deletion of your personal information, to withdraw
            consent, to restrict or object to processing, or to delete your account, contact us at{" "}
            <a href="mailto:contact@crewone.co.kr" className="font-bold text-blue-700 hover:underline">
              contact@crewone.co.kr
            </a>
            . We may need to verify your identity before acting on a request, and we aim to respond within a reasonable
            period.
          </p>
          <p className="mt-1.5">
            Depending on where you live, you may also have the following rights. This is a plain-language summary of
            how we handle requests, not legal advice; where local law gives you greater rights, those rights apply.
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>
              <b className="text-slate-800">Singapore (Personal Data Protection Act 2012)</b> — you may request access
              to and correction of your personal data, and withdraw consent to its collection, use or disclosure. If
              you are not satisfied with our response, you may contact the Personal Data Protection Commission (PDPC).
            </li>
            <li>
              <b className="text-slate-800">Malaysia (Personal Data Protection Act 2010)</b> — you may request access
              to and correction of your personal data, withdraw consent, and contact the Personal Data Protection
              Commissioner if you are not satisfied with our response.
            </li>
            <li>
              <b className="text-slate-800">Philippines (Data Privacy Act of 2012)</b> — you have the right to be
              informed, to access, object, correct and erase or block your personal data, to claim damages and to
              complain to the National Privacy Commission (NPC).
            </li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">8. Cookies and sessions</h2>
          <p className="mt-1.5">
            CrewOne uses only essential cookies, including a login session cookie (HttpOnly, SameSite=Lax, Secure, up
            to 60 days) and a country/language preference cookie (1 year). We do not use third-party marketing or
            advertising cookies.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">9. How we protect your information</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Passwords are stored as scrypt hashes; the original is never stored.</li>
            <li>Access to sensitive management screens is limited to authorized users, and database access is controlled on the server side.</li>
            <li>Data in transit is encrypted with HTTPS (TLS).</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">10. Privacy contact</h2>
          <div className="mt-2 rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-[12.5px]">
            <div className="font-extrabold text-slate-800">CrewOne</div>
            <div className="mt-1 text-slate-600">
              Privacy questions and requests:{" "}
              <a href="mailto:contact@crewone.co.kr" className="font-bold text-blue-700 hover:underline">
                contact@crewone.co.kr
              </a>
            </div>
            <div className="mt-0.5 text-slate-500">Effective: {PRIVACY_UPDATED_EN}</div>
          </div>
          <p className="mt-2 text-[11.5px] text-slate-500">
            We receive reports of privacy incidents and complaints at this address and handle them promptly in line
            with applicable law.
          </p>
        </article>
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/terms" className="btn-ghost !py-2 !text-[12.5px]">
          View Terms of Service →
        </Link>
        <Link href="/" className="btn-ghost !py-2 !text-[12.5px]">
          Back to CrewOne home
        </Link>
      </div>
    </div>
  );
}
