import { MemberAvatar } from "@/components/member-avatar";
import { MemberNameButton } from "@/components/member-profile-modal";
import { RankingPrizeBox } from "@/components/ranking-prize-box";
import type { AttendanceRankingEntry, CrewRankingMember } from "@/lib/crew-ranking";

/**
 * 크루방 메인(월간 랭킹) 하단 — 마일리지 랭킹 카드 · 출석 랭킹 카드 (서버 컴포넌트)
 *  · 두 카드는 components/ranking-carousel.tsx 슬라이드에 담겨 좌우 스와이프·탭·점·화살표로 전환된다
 *  · 카드 안 🎁 상품 박스는 RankingPrizeBox(클라이언트) — 크루장·운영진만 입력/수정 모달
 *  · 기존 마일리지 랭킹 포디움·리스트 마크업·data-testid 유지 (높이·배지·정렬 그대로)
 */

type RankingVariant = "mileage" | "attendance";

const MEDAL = ["🥇", "🥈", "🥉"];

const VARIANT_TEST_BASE: Record<RankingVariant, { podium: string; list: string; row: string }> = {
  mileage: { podium: "ranking-podium", list: "ranking-list", row: "ranking-row" },
  attendance: { podium: "attendance-podium", list: "attendance-list", row: "attendance-row" },
};

function roleTag(role: string): string | null {
  return role === "owner" ? "크루장" : role === "manager" ? "운영진" : null;
}

type RankedMember = { member: CrewRankingMember; rank: number };

function metricMain(variant: RankingVariant, m: CrewRankingMember) {
  if (variant === "attendance") {
    return (
      <>
        {m.attendanceCount}
        <span className="ml-0.5 text-[10px] font-bold text-slate-500">회</span>
      </>
    );
  }
  return (
    <>
      {m.monthlyKm.toFixed(1)}
      <span className="ml-0.5 text-[10px] font-bold text-slate-500">km</span>
    </>
  );
}

function metricSub(variant: RankingVariant, m: CrewRankingMember): string {
  if (variant === "attendance") return `🏃 ${m.runCount}회 · ${m.monthlyKm.toFixed(1)}km`;
  return `🏃 ${m.runCount}회 · ✅ 출석 ${m.attendanceCount}회`;
}

/**
 * 1~3위 포디움 — 2위 좌 · 1위 중앙 강조 · 3위 우
 *  카드 높이는 배지(나·운영진·크루장) 유무와 무관하게 1위 > 2위 > 3위 고정 계단
 *  (1위 256 · 2위 214 · 3위 178px — 1위 대비 2위 -42px, 3위 -78px).
 *  배지는 1줄 고정 슬롯에 넣고 km·횟수 블록은 mt-auto로 하단 정렬한다.
 *  3위(178px)는 px-2 py-2.5·gap-0.5·슬림 배지 슬롯으로 내용이 절대 잘리지 않게 한다.
 */
function RankingPodium({
  variant,
  items,
  viewerId,
}: {
  variant: RankingVariant;
  items: RankedMember[];
  viewerId: string;
}) {
  const testBase = VARIANT_TEST_BASE[variant].podium;
  const slots: (RankedMember | undefined)[] = [items[1], items[0], items[2]];
  return (
    <div className="relative mt-5 grid grid-cols-3 items-end gap-2 sm:gap-3" data-testid={testBase}>
      {slots.map((item, slot) => {
        if (!item) return <div key={`empty-${slot}`} aria-hidden="true" />;
        const m = item.member;
        const rank = item.rank;
        const isSelf = m.id === viewerId;
        const role = roleTag(m.crewRole);
        const first = slot === 1 && rank === 1;
        const podiumHeight = first ? "h-[256px]" : rank === 2 ? "h-[214px]" : "h-[178px]";
        const podiumAvatar = first ? 66 : rank === 2 ? 50 : 42;
        // 마일리지 랭킹은 기존 testid 그대로(ranking-podium-1/2/3·ranking-podium-avatar-1/2/3),
        // 출석 랭킹은 공동 순위(2·2 등)가 있을 수 있어 자리(slot) 기준 testid
        const slotTestId = variant === "mileage" ? `${rank}` : `${slot}`;
        return (
          <MemberNameButton
            key={m.id}
            memberId={m.id}
            name={m.name}
            avatarUrl={m.avatarUrl}
            className={`flex w-full flex-col overflow-hidden rounded-2xl px-2 py-2.5 text-center transition-transform active:scale-[0.98] sm:px-2.5 ${podiumHeight} ${
              first
                ? "border-2 border-amber-400 bg-gradient-to-b from-amber-50 via-white to-blue-50 shadow-[0_18px_36px_-16px_rgba(245,158,11,0.7),0_4px_12px_-6px_rgba(245,158,11,0.35)]"
                : rank === 2
                  ? "border border-slate-200 bg-gradient-to-b from-slate-50 to-white shadow-[0_10px_22px_-16px_rgba(100,116,139,0.55)]"
                  : "border border-orange-200 bg-gradient-to-b from-orange-50/70 to-white"
            } ${isSelf ? "ring-2 ring-blue-300" : ""}`}
          >
            <span
              className={`flex min-h-0 w-full flex-1 flex-col items-center ${first ? "gap-1" : "gap-0.5"}`}
              data-testid={`${testBase}-${slotTestId}`}
              data-rank={rank}
              data-member-id={m.id}
            >
              <span className="flex w-full shrink-0 flex-col items-center gap-0.5">
                <span className={`leading-none ${first ? "text-[18px]" : "text-[16px]"}`} aria-hidden="true">
                  {MEDAL[rank - 1] ?? "🏅"}
                </span>
                <span
                  className={`inline-flex items-center rounded-full px-1.5 py-0.5 leading-none font-extrabold ${
                    first ? "bg-amber-200/80 text-[10px] text-amber-900" : "bg-slate-100 text-[9.5px] text-slate-600"
                  }`}
                >
                  {rank}위
                </span>
              </span>
              <span
                className={`relative inline-flex shrink-0 ${first ? "mt-1 ring-2 ring-amber-300 ring-offset-2 ring-offset-white" : "mt-0.5"} rounded-full`}
              >
                <MemberAvatar
                  name={m.name}
                  avatarUrl={m.avatarUrl}
                  size={podiumAvatar}
                  ring={false}
                  frame={m.avatarFrame ?? null}
                  testId={`${testBase}-avatar-${slotTestId}`}
                />
              </span>
              {/* 이름 + `나` 배지 — 1줄 고정 슬롯(넘치면 말줄임) */}
              <span
                className={`flex w-full shrink-0 items-center justify-center gap-1 overflow-hidden px-0.5 ${first ? "h-[20px]" : "h-[18px]"}`}
              >
                <span
                  className={`min-w-0 truncate leading-none font-extrabold text-slate-900 ${first ? "text-[13.5px]" : "text-[12.5px]"}`}
                >
                  {m.name}
                </span>
                {isSelf ? (
                  <span className="shrink-0 rounded-full bg-blue-600 px-1.5 py-0.5 text-[9px] leading-none font-extrabold text-white">
                    나
                  </span>
                ) : null}
              </span>
              {/* 운영진·크루장 배지 — 역할이 없어도 같은 높이의 슬림 슬롯 유지 */}
              <span
                className={`flex w-full shrink-0 items-center justify-center overflow-hidden ${first ? "h-[16px]" : "h-[15px]"}`}
              >
                {role ? (
                  <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9.5px] leading-none font-bold text-slate-700">
                    {role}
                  </span>
                ) : null}
              </span>
              {/* 지표 — 카드 하단 고정 정렬 */}
              <span className="mt-auto flex w-full shrink-0 flex-col items-center">
                <span className={`font-mono leading-none font-extrabold text-blue-600 ${first ? "text-[18px]" : "text-[14px]"}`}>
                  {metricMain(variant, m)}
                </span>
                <span
                  className={`text-[10px] leading-none font-semibold whitespace-nowrap text-slate-500 ${first ? "mt-1" : "mt-0.5"}`}
                >
                  {metricSub(variant, m)}
                </span>
              </span>
            </span>
          </MemberNameButton>
        );
      })}
    </div>
  );
}

/** 4위 ~ 전체 순위 리스트 */
function RankingList({
  variant,
  items,
  viewerId,
  maxValue,
}: {
  variant: RankingVariant;
  items: RankedMember[];
  viewerId: string;
  maxValue: number;
}) {
  const testBase = VARIANT_TEST_BASE[variant];
  const safeMax = Math.max(maxValue, 0.01);
  return (
    <ol className="mt-5 space-y-2" data-testid={testBase.list}>
      {items.map(({ member: m, rank }) => {
        const isSelf = m.id === viewerId;
        const role = roleTag(m.crewRole);
        const value = variant === "attendance" ? m.attendanceCount : m.monthlyKm;
        const pct = Math.min(100, Math.max(0, (value / safeMax) * 100));
        return (
          <li
            key={m.id}
            data-testid={`${testBase.row}-${m.id}`}
            data-rank={rank}
            data-self={isSelf ? "true" : "false"}
            className={`rounded-2xl border px-2.5 py-2 transition-colors ${
              isSelf ? "border-blue-300 bg-blue-50/70" : "border-sky-100 bg-white hover:border-sky-200"
            }`}
          >
            <MemberNameButton memberId={m.id} name={m.name} avatarUrl={m.avatarUrl} className="w-full">
              <span className="flex w-full items-center gap-2.5">
                <span className="w-5 shrink-0 text-center text-[13px] font-extrabold tabular-nums text-slate-500">
                  {rank}
                </span>
                <MemberAvatar
                  name={m.name}
                  avatarUrl={m.avatarUrl}
                  size={34}
                  ring={false}
                  frame={m.avatarFrame ?? null}
                  testId={`${testBase.row}-avatar-${m.id}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1">
                    <span className="truncate text-[13px] font-extrabold text-slate-900">{m.name}</span>
                    {isSelf ? (
                      <span className="rounded-full bg-blue-600 px-1.5 py-0.5 text-[9.5px] font-extrabold text-white">
                        나
                      </span>
                    ) : null}
                    {role ? (
                      <span className="rounded-full bg-sky-100 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-700">
                        {role}
                      </span>
                    ) : null}
                    {m.garminConnected ? (
                      <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-700">
                        ⌚
                      </span>
                    ) : null}
                  </span>
                  <span className="mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-sky-50">
                    <span
                      className="block h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400"
                      style={{ width: `${pct}%` }}
                    />
                  </span>
                </span>
                <span className="shrink-0 text-right whitespace-nowrap">
                  <span className="block font-mono text-[13.5px] font-extrabold text-blue-600">
                    {metricMain(variant, m)}
                  </span>
                  <span className="mt-0.5 block text-[10px] font-semibold text-slate-500">
                    {metricSub(variant, m)}
                  </span>
                </span>
              </span>
            </MemberNameButton>
          </li>
        );
      })}
    </ol>
  );
}

function rankingCardHeader({
  emoji,
  title,
  subtitle,
  monthLabel,
}: {
  emoji: string;
  title: string;
  subtitle: string;
  monthLabel: string;
}) {
  return (
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-[15px] font-extrabold tracking-tight text-slate-900 sm:text-[16px]">
          {emoji} {title}
        </h3>
        <p className="mt-0.5 text-[11px] font-semibold text-slate-500">{subtitle}</p>
      </div>
      <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-extrabold text-blue-700 ring-1 ring-sky-100">
        {monthLabel}
      </span>
    </div>
  );
}

/** 카드 1 — 🏅 마일리지 랭킹 (기존 크루방 월간 마일리지 랭킹 그대로 + 🎁 이달의 마일리지 상품) */
export function MileageRankingCard({
  crewId,
  viewerId,
  canManage,
  monthLabel,
  members,
  prize,
}: {
  crewId: string;
  viewerId: string;
  canManage: boolean;
  monthLabel: string;
  /** sortMileageRanking 으로 정렬된 크루원 */
  members: CrewRankingMember[];
  prize: string | null;
}) {
  const top3: RankedMember[] = members.slice(0, 3).map((member, idx) => ({ member, rank: idx + 1 }));
  const rest: RankedMember[] = members.slice(3).map((member, idx) => ({ member, rank: idx + 4 }));
  const maxKm = Math.max(members[0]?.monthlyKm ?? 0, 0.01);
  const totalRuns = members.reduce((sum, m) => sum + m.runCount, 0);

  return (
    <div
      className="flex flex-col rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/60 via-white to-white p-3 sm:p-4"
      data-testid="ranking-card-mileage"
    >
      {rankingCardHeader({
        emoji: "🏅",
        title: "마일리지 랭킹",
        subtitle: "이번 달 인정 마일리지 순위",
        monthLabel,
      })}

      <RankingPrizeBox crewId={crewId} kind="mileage" text={prize} canManage={canManage} />

      {members.length === 0 ? (
        <p className="mt-6 rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-8 text-center text-[12.5px] text-slate-500">
          아직 크루원이 없습니다.
        </p>
      ) : (
        <>
          <RankingPodium variant="mileage" items={top3} viewerId={viewerId} />

          {rest.length > 0 ? (
            <RankingList variant="mileage" items={rest} viewerId={viewerId} maxValue={maxKm} />
          ) : members.length <= 3 ? (
            <p className="mt-4 text-center text-[11.5px] text-slate-400">
              크루원이 3명 이하라 포디움에 모두 표시됐어요.
            </p>
          ) : null}

          <p className="mt-4 text-center text-[10.5px] text-slate-400">
            이름을 누르면 멤버 프로필 카드가 열립니다 · 이번 달 인정 기록 {totalRuns}회
          </p>
        </>
      )}
    </div>
  );
}

/** 카드 2 — ✅ 출석 랭킹 (이번 달 정기런 출석 인정 횟수 TOP + 🎁 이달의 출석 상품) */
export function AttendanceRankingCard({
  crewId,
  viewerId,
  canManage,
  monthLabel,
  entries,
  prize,
}: {
  crewId: string;
  viewerId: string;
  canManage: boolean;
  monthLabel: string;
  /** rankAttendanceMembers 결과 — 출석 1회 이상인 크루원만, 공동 순위 포함 */
  entries: AttendanceRankingEntry<CrewRankingMember>[];
  prize: string | null;
}) {
  const top3: RankedMember[] = entries.slice(0, 3).map((e) => ({ member: e.member, rank: e.rank }));
  const rest: RankedMember[] = entries.slice(3).map((e) => ({ member: e.member, rank: e.rank }));
  const maxAttendance = Math.max(entries[0]?.attendanceCount ?? 0, 1);
  const totalAttendance = entries.reduce((sum, e) => sum + e.attendanceCount, 0);

  return (
    <div
      className="flex flex-col rounded-2xl border border-sky-100 bg-gradient-to-b from-sky-50/60 via-white to-white p-3 sm:p-4"
      data-testid="ranking-card-attendance"
    >
      {rankingCardHeader({
        emoji: "✅",
        title: "출석 랭킹",
        subtitle: "이번 달 정기런 출석 인정 횟수 순위",
        monthLabel,
      })}

      <RankingPrizeBox crewId={crewId} kind="attendance" text={prize} canManage={canManage} />

      {entries.length === 0 ? (
        <div
          data-testid="attendance-ranking-empty"
          className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-sky-200 bg-sky-50/40 px-3 py-10 text-center"
        >
          <span className="text-[22px] leading-none" aria-hidden="true">
            ✅
          </span>
          <p className="mt-2 text-[12.5px] font-extrabold text-slate-600">이번 달 출석 기록이 아직 없어요</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            정기런 출석체크가 승인되면 여기에 출석 랭킹이 차곡차곡 쌓여요.
          </p>
        </div>
      ) : (
        <>
          <RankingPodium variant="attendance" items={top3} viewerId={viewerId} />

          {rest.length > 0 ? (
            <RankingList variant="attendance" items={rest} viewerId={viewerId} maxValue={maxAttendance} />
          ) : entries.length <= 3 ? (
            <p className="mt-4 text-center text-[11.5px] text-slate-400">
              출석한 크루원이 {entries.length}명이라 포디움에 모두 표시됐어요.
            </p>
          ) : null}

          <p className="mt-4 text-center text-[10.5px] text-slate-400">
            이름을 누르면 멤버 프로필 카드가 열립니다 · 이번 달 출석 인정 {totalAttendance}회
          </p>
        </>
      )}
    </div>
  );
}
