import { describe, expect, it } from "vitest";
import { esAudioEntrante } from "@/lib/audio-entrante";
import { HANDOFF_LABELS } from "@/lib/eventos-hilo";
import { normalizar } from "@/server/crm-ajustes";

describe("esAudioEntrante (094)", () => {
  it.each([
    ["audio", null, true],
    ["voice", null, true],
    ["text", null, false],
    ["image", { kind: "image", mimeType: "image/jpeg" }, false],
    ["document", { kind: "document", mimeType: "audio/mpeg" }, true],
    ["unknown", { kind: "audio", mimeType: null }, true],
  ] as const)("%s → %s", (type, media, esperado) => {
    expect(esAudioEntrante(type, media)).toBe(esperado);
  });

  it("el panel explica por qué la IA quedó en pausa", () => {
    expect(HANDOFF_LABELS.audio).toMatch(/audio/);
  });
});

describe("ocultarVisto (094)", () => {
  it("apagado por defecto: se sigue marcando leído", () => {
    expect(normalizar({}).ocultarVisto).toBe(false);
  });
  it("solo true lo enciende", () => {
    expect(normalizar({ ocultarVisto: true }).ocultarVisto).toBe(true);
    expect(normalizar({ ocultarVisto: "si" }).ocultarVisto).toBe(false);
  });
});
