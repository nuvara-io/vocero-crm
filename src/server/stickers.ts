import { and, desc, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { STICKER_LADO, STICKER_MAX_BYTES, tamanoWebp } from "@/lib/webp";
import { saveMediaFile } from "@/server/whatsapp/media";

/** 098 — La biblioteca de stickers del equipo. */

export type StickerDto = { id: string; assetId: string; url: string };

export class StickerError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

export const TOPE_STICKERS = 60;

const aDto = (id: string, assetId: string): StickerDto => ({ id, assetId, url: `/api/media/${assetId}` });

export async function listarStickers(organizationId: string): Promise<StickerDto[]> {
  const filas = await getDb()
    .select({ id: schema.sticker.id, assetId: schema.sticker.mediaAssetId })
    .from(schema.sticker)
    .where(scoped(schema.sticker.organizationId, organizationId))
    .orderBy(desc(schema.sticker.createdAt));
  return filas.map((f) => aDto(f.id, f.assetId));
}

/** Valida que sea un WebP de 512×512 y de máx. 100 KB, como lo pide WhatsApp. */
export function validarSticker(data: Uint8Array, mime: string): void {
  if (mime.split(";")[0]!.trim() !== "image/webp") {
    throw new StickerError(415, "unsupported_type", "El sticker tiene que ser una imagen WebP");
  }
  if (data.byteLength > STICKER_MAX_BYTES) {
    throw new StickerError(413, "too_large", "El sticker pesa más de 100 KB");
  }
  const t = tamanoWebp(data);
  if (!t || t.ancho !== STICKER_LADO || t.alto !== STICKER_LADO) {
    throw new StickerError(422, "invalid_size", "El sticker tiene que medir 512 × 512");
  }
}

async function contar(organizationId: string): Promise<number> {
  const filas = await getDb()
    .select({ id: schema.sticker.id })
    .from(schema.sticker)
    .where(scoped(schema.sticker.organizationId, organizationId));
  return filas.length;
}

async function enlazar(organizationId: string, assetId: string, userId: string | null): Promise<StickerDto> {
  if ((await contar(organizationId)) >= TOPE_STICKERS) {
    throw new StickerError(409, "tope", `Ya hay ${TOPE_STICKERS} stickers: borra alguno antes de agregar otro`);
  }
  const id = newId("sticker");
  const filas = await getDb()
    .insert(schema.sticker)
    .values({ id, organizationId, mediaAssetId: assetId, createdBy: userId })
    .onConflictDoNothing()
    .returning({ id: schema.sticker.id });
  if (!filas[0]) throw new StickerError(409, "repetido", "Ese sticker ya está en la biblioteca");
  return aDto(id, assetId);
}

/** Sube un sticker nuevo (el navegador ya lo dejó en WebP 512×512). */
export async function subirSticker(
  organizationId: string,
  userId: string | null,
  data: Buffer
): Promise<StickerDto> {
  validarSticker(data, "image/webp");
  const assetId = newId("mediaAsset");
  const storagePath = await saveMediaFile(organizationId, assetId, data, "image/webp");
  await getDb().insert(schema.mediaAsset).values({
    id: assetId,
    organizationId,
    kind: "sticker",
    mimeType: "image/webp",
    fileName: "sticker.webp",
    fileSize: data.byteLength,
    storagePath,
    fetchStatus: "available",
  });
  return enlazar(organizationId, assetId, userId);
}

/** Guarda en la biblioteca un sticker que mandó un cliente. */
export async function guardarStickerRecibido(
  organizationId: string,
  userId: string | null,
  assetId: string
): Promise<StickerDto> {
  const filas = await getDb()
    .select()
    .from(schema.mediaAsset)
    .where(scoped(schema.mediaAsset.organizationId, organizationId, eq(schema.mediaAsset.id, assetId)))
    .limit(1);
  const asset = filas[0];
  if (!asset || asset.kind !== "sticker") throw new StickerError(404, "not_found", "Sticker no encontrado");
  if (asset.fetchStatus !== "available") {
    throw new StickerError(409, "no_disponible", "Ese sticker todavía no se descargó; ábrelo y vuelve a intentar");
  }
  return enlazar(organizationId, assetId, userId);
}

export async function borrarSticker(organizationId: string, id: string): Promise<boolean> {
  const filas = await getDb()
    .delete(schema.sticker)
    .where(and(eq(schema.sticker.organizationId, organizationId), eq(schema.sticker.id, id)))
    .returning({ id: schema.sticker.id });
  return filas.length > 0;
}

/** El adjunto de un sticker de la biblioteca, para enviarlo. */
export async function assetDeSticker(organizationId: string, id: string): Promise<string | null> {
  const filas = await getDb()
    .select({ assetId: schema.sticker.mediaAssetId })
    .from(schema.sticker)
    .where(scoped(schema.sticker.organizationId, organizationId, eq(schema.sticker.id, id)))
    .limit(1);
  return filas[0]?.assetId ?? null;
}
