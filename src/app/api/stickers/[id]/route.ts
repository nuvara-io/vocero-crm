import { apiError, withAuth } from "@/lib/api";
import { borrarSticker } from "@/server/stickers";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** 098 — Quita un sticker de la biblioteca (el adjunto queda en los chats donde se usó). */
export const DELETE = withAuth(async (session, _req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const ok = await borrarSticker(session.organizationId, id);
  if (!ok) return apiError(404, "not_found", "Sticker no encontrado");
  return new Response(null, { status: 204 });
});
