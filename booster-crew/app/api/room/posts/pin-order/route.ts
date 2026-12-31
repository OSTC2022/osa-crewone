import { jsonError, jsonOk, readJsonBody, requireSession, scopedApprovedMember, str } from "@/lib/api";
import { isCrewManagerOrAdmin } from "@/lib/auth";
import { movePinnedPost } from "@/lib/pin-order";

export const dynamic = "force-dynamic";

/** 크루방 상단 고정 글 순서 변경 (▲/▼) — 크루장·운영진 전용 */
export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  const body = await readJsonBody(request);
  const crewId = str(body.crewId);
  const postId = str(body.postId);
  const direction = str(body.direction);
  const member = scopedApprovedMember(auth.session, crewId);
  if (!member) {
    return jsonError("이 크루의 운영진만 고정 순서를 바꿀 수 있습니다.", 403);
  }
  if (!isCrewManagerOrAdmin(member)) return jsonError("크루장·운영진만 고정 순서를 바꿀 수 있습니다.", 403);
  if (!postId) return jsonError("글을 선택해 주세요.");
  if (direction !== "up" && direction !== "down") return jsonError("이동 방향을 확인해 주세요.");

  const result = await movePinnedPost({ table: "crew_posts", crewId, postId, direction });
  if (!result.ok) return jsonError(result.error);
  return jsonOk({ order: result.order });
}
