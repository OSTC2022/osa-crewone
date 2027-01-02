/**
 * 크루원(CrewOne) — 크루방 투표 서버 로더
 *  · loadCrewVotes(crewId, viewerId, { isCrewAdmin }) : 투표 목록 + 선택지별 득표·투표자 + 내 선택
 *  · 모든 테이블은 RLS 전면 차단 → 서버(service role)에서만 읽는다
 */
import { getMembersByCrew } from "@/lib/data";
import { isCrewVoteClosed, type CrewVoteItem, type CrewVoteOptionItem, type CrewVoteVoter } from "@/lib/crew-votes";
import { getDb } from "@/lib/supabase";

type VoteRow = {
  id: string;
  crew_id: string;
  created_by: string | null;
  title: string;
  description: string | null;
  allow_multiple: boolean;
  closes_at: string | null;
  closed_at: string | null;
  created_at: string;
};

type OptionRow = {
  id: string;
  vote_id: string;
  label: string;
  position: number;
};

type ResponseRow = {
  vote_id: string;
  option_id: string;
  member_id: string;
};

export async function loadCrewVotes(
  crewId: string,
  viewerId: string,
  opts?: {
    isCrewAdmin?: boolean;
    /** 일정 카드처럼 특정 투표 id 만 필요할 때 — 이 id 들만 읽는다(최근 100개 제한 밖의 투표도 포함) */
    onlyIds?: string[];
  },
): Promise<CrewVoteItem[]> {
  const db = getDb();
  const onlyIds = (opts?.onlyIds ?? []).map((id) => String(id ?? "").trim()).filter(Boolean);
  if (opts?.onlyIds && onlyIds.length === 0) return [];
  let voteQuery = db.from("crew_votes").select("*").eq("crew_id", crewId);
  voteQuery = opts?.onlyIds
    ? voteQuery.in("id", onlyIds)
    : voteQuery.order("created_at", { ascending: false }).limit(100);
  const { data: voteData, error: voteErr } = await voteQuery;
  if (voteErr) {
    console.error("[crew-votes] votes", voteErr.message);
    return [];
  }
  const votes = (voteData ?? []) as VoteRow[];
  if (votes.length === 0) return [];
  const voteIds = votes.map((v) => v.id);

  const [optionsRes, responsesRes, members] = await Promise.all([
    db
      .from("crew_vote_options")
      .select("id, vote_id, label, position")
      .in("vote_id", voteIds)
      .order("position", { ascending: true })
      .order("created_at", { ascending: true }),
    db.from("crew_vote_responses").select("vote_id, option_id, member_id").in("vote_id", voteIds),
    getMembersByCrew(crewId).catch(() => []),
  ]);
  if (optionsRes.error) console.error("[crew-votes] options", optionsRes.error.message);
  if (responsesRes.error) console.error("[crew-votes] responses", responsesRes.error.message);

  const optionRows = (optionsRes.data ?? []) as OptionRow[];
  const responseRows = (responsesRes.data ?? []) as ResponseRow[];

  const voterById = new Map<string, CrewVoteVoter>();
  for (const m of members) {
    voterById.set(m.id, { id: m.id, name: m.name, avatarUrl: m.avatar_url ?? null });
  }
  const nameOf = (memberId: string): CrewVoteVoter =>
    voterById.get(memberId) ?? { id: memberId, name: "크루원", avatarUrl: null };

  const optionsByVote = new Map<string, OptionRow[]>();
  for (const row of optionRows) {
    const list = optionsByVote.get(row.vote_id) ?? [];
    list.push(row);
    optionsByVote.set(row.vote_id, list);
  }

  const responsesByVote = new Map<string, ResponseRow[]>();
  for (const row of responseRows) {
    const list = responsesByVote.get(row.vote_id) ?? [];
    list.push(row);
    responsesByVote.set(row.vote_id, list);
  }

  const nowMs = Date.now();
  return votes.map((vote) => {
    const rows = optionsByVote.get(vote.id) ?? [];
    const responses = responsesByVote.get(vote.id) ?? [];
    const totalVotersSet = new Set(responses.map((r) => r.member_id));
    const totalVoters = totalVotersSet.size;
    const myOptionIds: string[] = [];

    const options: CrewVoteOptionItem[] = rows.map((opt) => {
      const optResponses = responses.filter((r) => r.option_id === opt.id);
      const voters = optResponses.map((r) => nameOf(r.member_id));
      const votedByMe = optResponses.some((r) => r.member_id === viewerId);
      if (votedByMe) myOptionIds.push(opt.id);
      const count = optResponses.length;
      const percent = totalVoters > 0 ? Math.round((count / totalVoters) * 100) : 0;
      return {
        id: opt.id,
        label: opt.label,
        position: opt.position,
        count,
        percent,
        voters,
        votedByMe,
      };
    });

    const isClosed = isCrewVoteClosed(vote, nowMs);
    const closedReason: CrewVoteItem["closedReason"] = vote.closed_at
      ? "manual"
      : isClosed
        ? "deadline"
        : null;

    return {
      id: vote.id,
      crewId: vote.crew_id,
      title: vote.title,
      description: (vote.description ?? "").trim() || null,
      allowMultiple: vote.allow_multiple === true,
      closesAt: vote.closes_at,
      closedAt: vote.closed_at,
      createdAt: vote.created_at,
      createdBy: vote.created_by,
      createdByName: vote.created_by ? nameOf(vote.created_by).name : null,
      isClosed,
      closedReason,
      options,
      totalVoters,
      totalResponses: responses.length,
      myOptionIds,
      myVoted: myOptionIds.length > 0,
      canManage: viewerId === vote.created_by || opts?.isCrewAdmin === true,
    };
  });
}

/* ─────────────────────────── 쓰기 공용 헬퍼 (투표 탭 · 캘린더 일정 투표 공용) ─────────────────────────── */

/**
 * 투표 + 선택지 저장 — /api/crew/votes POST 와 캘린더 일정 만들기/수정이 함께 쓴다
 *  · 입력 검증(질문·선택지 2~10개·중복)은 parseCrewVoteInput 을 먼저 통과한 값을 받는다
 *  · 선택지 저장에 실패하면 빈 투표가 남지 않게 되돌린다
 */
export async function createCrewVoteRecord(input: {
  crewId: string;
  createdBy: string;
  title: string;
  description: string | null;
  allowMultiple: boolean;
  closesAt: string | null;
  options: string[];
}): Promise<{ ok: true; voteId: string } | { ok: false; error: string }> {
  const db = getDb();
  const { data: voteData, error: voteErr } = await db
    .from("crew_votes")
    .insert({
      crew_id: input.crewId,
      created_by: input.createdBy,
      title: input.title,
      description: input.description,
      allow_multiple: input.allowMultiple,
      closes_at: input.closesAt,
    })
    .select("id")
    .maybeSingle();
  if (voteErr || !voteData) {
    console.error("[crew-votes] insert vote", voteErr?.message);
    return { ok: false, error: "투표를 만들지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  const voteId = (voteData as { id: string }).id;
  const optionRows = input.options.map((label, index) => ({ vote_id: voteId, label, position: index }));
  const { error: optionErr } = await db.from("crew_vote_options").insert(optionRows);
  if (optionErr) {
    console.error("[crew-votes] insert options", optionErr.message);
    await db.from("crew_votes").delete().eq("id", voteId).eq("crew_id", input.crewId);
    return { ok: false, error: "투표 선택지를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  return { ok: true, voteId };
}

/**
 * 투표 제목·선택지 수정 — 캘린더 일정 수정에서 연결된 투표를 폼 값으로 다시 맞출 때 쓴다
 *  · 같은 순서(position)의 기존 선택지는 id 를 유지하고 라벨만 바꾼다(그 선택지의 표는 유지)
 *  · 줄어든 선택지는 삭제(그 선택지의 응답은 CASCADE 로 함께 삭제), 늘어난 선택지는 새로 넣는다
 */
export async function updateCrewVoteRecord(
  crewId: string,
  voteId: string,
  input: { title: string; options: string[] },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getDb();
  const { data: voteData, error: voteErr } = await db
    .from("crew_votes")
    .select("id")
    .eq("id", voteId)
    .eq("crew_id", crewId)
    .maybeSingle();
  if (voteErr) {
    console.error("[crew-votes] update lookup", voteErr.message);
    return { ok: false, error: "투표를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  if (!voteData) return { ok: false, error: "연결된 투표를 찾을 수 없습니다." };

  const { data: optionData, error: optErr } = await db
    .from("crew_vote_options")
    .select("id, label, position")
    .eq("vote_id", voteId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });
  if (optErr) {
    console.error("[crew-votes] update options fetch", optErr.message);
    return { ok: false, error: "투표 선택지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  const existing = (optionData ?? []) as { id: string; label: string; position: number }[];
  const nowIso = new Date().toISOString();

  const { error: titleErr } = await db
    .from("crew_votes")
    .update({ title: input.title, updated_at: nowIso })
    .eq("id", voteId)
    .eq("crew_id", crewId);
  if (titleErr) {
    console.error("[crew-votes] update title", titleErr.message);
    return { ok: false, error: "투표를 수정하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }

  // 1) 기존 선택지 — 같은 자리 라벨 갱신 · 남는 자리는 삭제
  for (let i = 0; i < existing.length; i += 1) {
    const row = existing[i];
    if (i < input.options.length) {
      const label = input.options[i];
      if (row.label !== label || row.position !== i) {
        const { error } = await db.from("crew_vote_options").update({ label, position: i }).eq("id", row.id);
        if (error) {
          console.error("[crew-votes] update option", error.message);
          return { ok: false, error: "투표 선택지를 수정하지 못했습니다. 잠시 후 다시 시도해 주세요." };
        }
      }
    } else {
      const { error } = await db.from("crew_vote_options").delete().eq("id", row.id).eq("vote_id", voteId);
      if (error) {
        console.error("[crew-votes] delete option", error.message);
        return { ok: false, error: "투표 선택지를 수정하지 못했습니다. 잠시 후 다시 시도해 주세요." };
      }
    }
  }
  // 2) 늘어난 선택지 — 새로 넣기
  if (input.options.length > existing.length) {
    const insertRows = input.options.slice(existing.length).map((label, idx) => ({
      vote_id: voteId,
      label,
      position: existing.length + idx,
    }));
    const { error } = await db.from("crew_vote_options").insert(insertRows);
    if (error) {
      console.error("[crew-votes] insert added options", error.message);
      return { ok: false, error: "투표 선택지를 수정하지 못했습니다. 잠시 후 다시 시도해 주세요." };
    }
  }
  return { ok: true };
}

/** 투표 하나 삭제 — 선택지·응답은 CASCADE 로 함께 지워진다 (crew_id 격리) */
export async function deleteCrewVoteRecord(
  crewId: string,
  voteId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = getDb();
  const { error } = await db.from("crew_votes").delete().eq("id", voteId).eq("crew_id", crewId);
  if (error) {
    console.error("[crew-votes] delete record", error.message);
    return { ok: false, error: "투표를 삭제하지 못했습니다. 잠시 후 다시 시도해 주세요." };
  }
  return { ok: true };
}
