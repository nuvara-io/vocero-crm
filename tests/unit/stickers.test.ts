import { describe, expect, it } from "vitest";
import { tamanoWebp } from "@/lib/webp";

/** Encabezados WebP mínimos para probar la lectura del tamaño. */
function riff(chunk: string, cuerpo: number[]): Uint8Array {
  const b = new Uint8Array(40);
  b.set([..."RIFF"].map((c) => c.charCodeAt(0)), 0);
  b.set([..."WEBP"].map((c) => c.charCodeAt(0)), 8);
  b.set([...chunk].map((c) => c.charCodeAt(0)), 12);
  b.set(cuerpo, 20);
  return b;
}

describe("098 — tamaño de un WebP", () => {
  it("VP8X (extendido, el que sale del canvas con transparencia)", () => {
    // ancho-1 y alto-1 en 24 bits desde el byte 24
    const b = riff("VP8X", [0, 0, 0, 0, 0xff, 0x01, 0x00, 0xff, 0x01, 0x00]);
    expect(tamanoWebp(b)).toEqual({ ancho: 512, alto: 512 });
  });
  it("VP8 (con pérdida)", () => {
    const b = riff("VP8 ", [0, 0, 0, 0, 0, 0, 0x00, 0x02, 0x00, 0x02]);
    expect(tamanoWebp(b)).toEqual({ ancho: 512, alto: 512 });
  });
  it("VP8L (sin pérdida)", () => {
    // 14 bits de ancho-1 y 14 de alto-1 desde el byte 22 (511 = 0x1FF)
    const w = 511, h = 511;
    const bits = w | (h << 14);
    const b = riff("VP8L", [0x2f, bits & 0xff, (bits >> 8) & 0xff, (bits >> 16) & 0xff, (bits >> 24) & 0xff]);
    expect(tamanoWebp(b)).toEqual({ ancho: 512, alto: 512 });
  });
  it("no es WebP", () => {
    expect(tamanoWebp(new Uint8Array(40))).toBeNull();
  });
});
