import { revalidatePath } from "next/cache";

import { jsonError, jsonOk, readJsonBody, requireSession, scopedApprovedMember, str } from "@/lib/api";
import { isCrewAdmin, isPlatformAdmin } from "@/lib/auth";
import { parseCrewVoteInput } from "@/lib/crew-votes";
import { createCrewVoteRecord, loadCrewVotes } from "@/lib/crew-votes-server";

export const dynamic = "force-dynamic";

/**
 * 크루방 투표 목록 · 만들기 (해당 크루 승인 크루원만)
 *  · GET  /api/crew/votes?crewId=...
 *      → { votes: CrewVoteItem[] } (선택지별 득표·투표자·내 선택 포함)
 *  · POST /api/crew/votes  { crewId, title, description?, options: string[], allowMultiple?, closesAt? }
 *      → 투표 + 선택지 저장 후 { vote, votes } 반환
 */
export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const url = new URL(request.url);
  const crewId = (url.searchParams.get("crewId") ?? "").trim();
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 투표를 볼 수 있습니다.", 403);
  const votes = await loadCrewVotes(crewId, member.id, {
    isCrewAdmin: isCrewAdmin(member) || isPlatformAdmin(member),
  });
  return jsonOk({ votes });
}

export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;
  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) return jsonError("이 크루의 크루원만 투표를 만들 수 있습니다.", 403);

  const parsed = parseCrewVoteInput(body);
  if (!parsed.ok) return jsonError(parsed.error, 400);
  const input = parsed.value;

  const created = await createCrewVoteRecord({
    crewId,
    createdBy: member.id,
    title: input.title,
    description: input.description,
    allowMultiple: input.allowMultiple,
    closesAt: input.closesAt,
    options: input.options,
  });
  if (!created.ok) return jsonError(created.error, 500);
  const voteId = created.voteId;

  const votes = await loadCrewVotes(crewId, member.id, {
    isCrewAdmin: isCrewAdmin(member) || isPlatformAdmin(member),
  });
  revalidatePath(`/crews/${crewId}/votes`);
  return jsonOk({ vote: votes.find((v) => v.id === voteId) ?? null, votes });
}
