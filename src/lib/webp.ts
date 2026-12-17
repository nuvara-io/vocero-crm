/**
 * 098 — Lee ancho y alto de un WebP (VP8, VP8L o VP8X) sin decodificarlo.
 * WhatsApp exige stickers de 512×512: se valida antes de guardarlos.
 */
export function tamanoWebp(buf: Uint8Array): { ancho: number; alto: number } | null {
  if (buf.length < 30) return null;
  const txt = (i: number, n: number) => String.fromCharCode(...buf.subarray(i, i + n));
  if (txt(0, 4) !== "RIFF" || txt(8, 4) !== "WEBP") return null;
  const chunk = txt(12, 4);
  const u16 = (i: number) => buf[i]! | (buf[i + 1]! << 8);
  const u24 = (i: number) => buf[i]! | (buf[i + 1]! << 8) | (buf[i + 2]! << 16);
  if (chunk === "VP8X") return { ancho: u24(24) + 1, alto: u24(27) + 1 };
  if (chunk === "VP8 ") return { ancho: u16(26) & 0x3fff, alto: u16(28) & 0x3fff };
  if (chunk === "VP8L") {
    const b = (i: number) => buf[21 + i]!;
    const ancho = 1 + (((b(1) & 0x3f) << 8) | b(0));
    const alto = 1 + (((b(3) & 0x0f) << 10) | (b(2) << 2) | ((b(1) & 0xc0) >> 6));
    return { ancho, alto };
  }
  return null;
}

export const STICKER_LADO = 512;
export const STICKER_MAX_BYTES = 100 * 1024;
