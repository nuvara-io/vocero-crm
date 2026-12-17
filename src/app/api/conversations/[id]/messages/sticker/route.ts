import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getConversation } from "@/server/inbox/queries";
import { SendError, sendMediaMessage } from "@/server/inbox/send";
import { asignarSiNoTiene } from "@/server/leads/autoasignar";
import { assetDeSticker } from "@/server/stickers";
import { MediaValidationError, readMediaFile } from "@/server/whatsapp/media";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  stickerId: z.string().min(1).max(64),
  replyToMessageId: z.string().min(1).max(64).optional(),
});

/** 098 — Envía un sticker de la biblioteca por la conversación. */
export const POST = withAuth(async (session, req: Request, ctx: Params) => {
  const { id } = await ctx.params;
  const conv = await getConversation(session.organizationId, id);
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const assetId = await assetDeSticker(session.organizationId, body.data.stickerId);
  if (!assetId) return apiError(404, "not_found", "Sticker no encontrado");
  const data = await readMediaFile(session.organizationId, assetId).catch(() => null);
  if (!data) return apiError(410, "gone", "El archivo del sticker ya no está");

  try {
    const result = await sendMediaMessage({
      conversationId: id,
      organizationId: session.organizationId,
      file: { data, mimeType: "image/webp", fileName: "sticker.webp" },
      replyToMessageId: body.data.replyToMessageId,
      sticker: true,
    });
    await asignarSiNoTiene(session.organizationId, id, session.userId);
    return Response.json({ messageId: result.messageId }, { status: 201 });
  } catch (err) {
    if (err instanceof MediaValidationError) {
      return apiError(err.code === "too_large" ? 413 : 415, err.code, err.message);
    }
    if (err instanceof SendError) {
      const status = err.code === "window_closed" ? 409 : err.code === "not_connected" ? 409 : 422;
      return apiError(status, err.code, err.message);
    }
    throw err;
  }
});
