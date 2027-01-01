import Link from "next/link";

/**
 * CrewOne — Terms of Service (English, for SG · MY · PH)
 *  · Mirrors the Korean Terms page (app/(site)/terms/page.tsx) clause by clause.
 *  · Rendered only when the request locale is en (crewone_country cookie = SG/MY/PH).
 *  · All visible copy is English — no Korean characters anywhere in this file.
 */
export const TERMS_UPDATED_EN = "December 21, 2026";

export function TermsPageEn() {
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="terms-page">
      <section className="panel relative overflow-hidden p-5 sm:p-8">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-blue-600 to-sky-400" />
        <div className="text-[10.5px] font-extrabold tracking-[0.2em] text-blue-600">CREW ONE LEGAL</div>
        <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[28px]">Terms of Service</h1>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          These Terms set out the conditions for using CrewOne (the &ldquo;Service&rdquo;), the rights and duties of
          members and the operator, and how crews and posts are managed. Last updated: {TERMS_UPDATED_EN}
        </p>
      </section>

      <section className="panel space-y-6 p-5 text-[13px] leading-relaxed text-slate-700 sm:p-8">
        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">1. Purpose</h2>
          <p className="mt-1.5">
            These Terms govern sign-up, use of the Service, crew operation, post management and responsibility in
            connection with CrewOne, a community service for running crews operated by CrewOne (&ldquo;we&rdquo;,
            &ldquo;us&rdquo; or &ldquo;the operator&rdquo;).
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">2. Definitions</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>&ldquo;Service&rdquo; means the CrewOne website and its features, including crew rooms, the public lounge, weekly training boards, race calendars, Garmin sync, VDOT and training paces, and the hall of fame.</li>
            <li>&ldquo;Member&rdquo; means a user who agrees to these Terms and creates an account.</li>
            <li>&ldquo;Crew&rdquo; means a running group that a member creates or joins, with roles of owner, manager and member.</li>
            <li>&ldquo;Post&rdquo; means text, comments, photos, links and other information a member shares in crew rooms, the lounge or other parts of the Service.</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">3. Acceptance and changes to these Terms</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>These Terms take effect when posted on the Service.</li>
            <li>We may revise these Terms to the extent permitted by applicable law, and will give advance notice of revisions inside the Service.</li>
            <li>If you do not agree to revised Terms, you may stop using the Service and delete your account. Continuing to use the Service after notice of a change means you accept the revised Terms.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">4. Sign-up and account management</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>Sign-up is completed by providing the required information (username, password, name, and contact details, plus date of birth and gender where required or offered for your country) and agreeing to these Terms and the Privacy Policy. You can also sign up with Google or Kakao where available.</li>
            <li>You are responsible for keeping your account and password safe, and may not transfer or lend them to anyone else.</li>
            <li>Passwords are stored as one-way hashes (scrypt). The operator cannot see your original password.</li>
            <li>A crew code is visible only inside that crew. Members must not publish it publicly or use it commercially without permission.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">5. Creating and running crews</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>New crews can be created free of charge. Under our operating policy a crew becomes fully approved after a set number of members join or after operator approval.</li>
            <li>Crew owners can appoint or remove managers, transfer ownership, approve or decline join requests, remove members, and pin notices.</li>
            <li>Meet-ups, weekly runs, training sessions and race entries arranged inside a crew are voluntary arrangements between members. Each crew sets its own rules.</li>
            <li>We may restrict or remove crews, posts or accounts where needed to keep the Service orderly.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">6. Community posting rules and anti-spam limits</h2>
          <p className="mt-1.5">
            To keep crew rooms and the lounge pleasant to use, the following limits are applied automatically:
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Posts: 30-second cooldown, up to 5 per hour and 15 per 24 hours (standard members)</li>
            <li>Comments: 10-second cooldown, up to 20 per hour and 60 per 24 hours (standard members)</li>
            <li>Repeated posting of the same title and body (or the same comment body) within 10 minutes is blocked</li>
            <li>Only platform administrators can post with the [Notice] prefix or pin posts; operational notices may be exempt from the limits</li>
          </ul>
          <p className="mt-1.5">
            Members must not post content that insults others, spreads false information, advertises or spams, is
            obscene, infringes copyright, or discloses someone else&apos;s personal information without permission.
            Posts that break these rules may be removed without prior notice.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">7. Garmin sync, mileage and training recommendations</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>Members can connect Garmin Connect so that their running activity data is reflected in CrewOne automatically.</li>
            <li>
              Personal mileage (your training run records and your month-to-date and today&apos;s distance) reflects the
              actual distance of your Garmin running activities (outdoor, treadmill, trail and track). Season, battle and
              challenge totals apply the rules set for that season, crew or challenge (eligible activity types, minimum
              distance, daily cap, weekend multiplier) only to that total.
            </li>
            <li>Garmin data and manually entered records are based on your real activity, but may be delayed, missing or inaccurate depending on your device and sync environment.</li>
            <li>VDOT, training paces and weekly recommendations are reference information based on general running-science formulas (such as Jack Daniels&apos; VDOT). They do not replace medical diagnosis or individual coaching.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">8. Member obligations and prohibited conduct</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Using another person&apos;s account or personal information, or signing up with false information</li>
            <li>Accessing the Service abnormally or collecting data with automated programs or macros</li>
            <li>Interfering with the stable operation of the Service or exploiting security vulnerabilities</li>
            <li>Infringing the intellectual property, likeness rights or personal information of the operator or third parties</li>
            <li>Any conduct that violates the law or public order and good morals</li>
          </ul>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">9. Posts and intellectual property</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>Copyright in a post you write belongs to you.</li>
            <li>You allow the operator to display, reproduce and edit your posts to the extent needed to operate, promote and show the Service.</li>
            <li>You must not post photos, text or videos you do not have the rights to. Copyright in external links such as YouTube belongs to their respective owners.</li>
            <li>When a post or photo is deleted, the related photo file in service storage may be deleted as well.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">10. Changes to or suspension of the Service</h2>
          <p className="mt-1.5">
            We may improve or change all or part of the Service, and may suspend the Service temporarily for system
            maintenance, failures, natural disasters or circumstances of third-party services (such as Supabase, Vercel
            or Garmin). Features offered free of charge may be changed or discontinued after advance notice.
          </p>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">11. Disclaimers</h2>
          <ol className="mt-1.5 list-decimal space-y-1 pl-5">
            <li>Running, marathons, training and race entries are undertaken at your own health status and risk. The operator is not responsible for injury, accidents or illness that occur during exercise.</li>
            <li>The operator does not intervene in disputes between members or between a member and a third party (including arrangements, meet-ups and transactions inside a crew) and is not responsible for them.</li>
            <li>The operator is not responsible for interruptions caused by natural disasters, communication failures, third-party service failures or a member&apos;s own acts.</li>
            <li>Race schedules, information and training recommendations posted in the lounge or crew rooms are for reference only, and the operator does not guarantee that they are current or accurate.</li>
          </ol>
        </article>

        <article>
          <h2 className="text-[15px] font-extrabold text-slate-900">12. Governing law and contact</h2>
          <p className="mt-1.5">
            These Terms are governed by and construed in accordance with the laws of the Republic of Korea. Where the
            consumer protection or other laws of your country of residence give you rights that cannot be waived by
            agreement, those rights are not affected. For questions about using the Service, contact us below.
          </p>
          <div className="mt-3 rounded-xl border border-sky-100 bg-sky-50/60 px-4 py-3 text-[12.5px]">
            <div className="font-extrabold text-slate-800">CrewOne</div>
            <div className="mt-1 text-slate-600">
              Email:{" "}
              <a href="mailto:contact@crewone.co.kr" className="font-bold text-blue-700 hover:underline">
                contact@crewone.co.kr
              </a>
            </div>
            <div className="mt-0.5 text-slate-500">Effective: {TERMS_UPDATED_EN}</div>
          </div>
        </article>
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/privacy" className="btn-ghost !py-2 !text-[12.5px]">
          View Privacy Policy →
        </Link>
        <Link href="/" className="btn-ghost !py-2 !text-[12.5px]">
          Back to CrewOne home
        </Link>
      </div>
    </div>
  );
}
