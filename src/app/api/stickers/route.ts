import { apiError, withAuth } from "@/lib/api";
import { StickerError, guardarStickerRecibido, listarStickers, subirSticker } from "@/server/stickers";

export const dynamic = "force-dynamic";

/** 098 — Los stickers del equipo. */
export const GET = withAuth(async (session) => {
  return Response.json({ stickers: await listarStickers(session.organizationId) });
});

/**
 * Agrega un sticker: multipart con `file` (WebP 512×512, máx. 100 KB) o JSON
 * con `assetId` (un sticker que mandó un cliente).
 */
export const POST = withAuth(async (session, req: Request) => {
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const form = await req.formData().catch(() => null);
      const file = form?.get("file");
      if (!(file instanceof File)) return apiError(422, "invalid", "Falta el archivo (campo `file`)");
      const data = Buffer.from(await file.arrayBuffer());
      const sticker = await subirSticker(session.organizationId, session.userId, data);
      return Response.json({ sticker }, { status: 201 });
    }
    const body = (await req.json().catch(() => null)) as { assetId?: unknown } | null;
    const assetId = typeof body?.assetId === "string" ? body.assetId.slice(0, 64) : "";
    if (!assetId) return apiError(422, "invalid", "Falta assetId o el archivo");
    const sticker = await guardarStickerRecibido(session.organizationId, session.userId, assetId);
    return Response.json({ sticker }, { status: 201 });
  } catch (err) {
    if (err instanceof StickerError) return apiError(err.status, err.code, err.message);
    throw err;
  }
});
