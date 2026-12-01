import { describe, expect, it } from "vitest";
import { atiendeElEquipo, normalizarHorarioAgente } from "@/lib/horario-agente";
import { ultimoCorreo } from "@/lib/correo-en-texto";

const TZ = "America/Bogota";
const h = normalizarHorarioAgente({ enabled: true, dias: [1, 2, 3, 4, 5], desde: "08:00", hasta: "17:00" });
// Bogotá es UTC-5: las 08:00 locales son las 13:00Z.
const en = (iso: string) => new Date(iso);

describe("090 horario del equipo", () => {
  it("martes 10:00 atiende el equipo", () => {
    expect(atiendeElEquipo(h, en("2026-12-01T15:00:00Z"), TZ)).toBe(true);
  });
  it("los bordes: 08:00 adentro, 17:00 afuera, 07:59 afuera", () => {
    expect(atiendeElEquipo(h, en("2026-12-01T13:00:00Z"), TZ)).toBe(true);
    expect(atiendeElEquipo(h, en("2026-12-01T22:00:00Z"), TZ)).toBe(false);
    expect(atiendeElEquipo(h, en("2026-12-01T12:59:00Z"), TZ)).toBe(false);
  });
  it("de noche, el sábado y el domingo contesta el agente", () => {
    expect(atiendeElEquipo(h, en("2026-12-02T03:00:00Z"), TZ)).toBe(false);
    expect(atiendeElEquipo(h, en("2026-12-05T15:00:00Z"), TZ)).toBe(false);
    expect(atiendeElEquipo(h, en("2026-12-06T15:00:00Z"), TZ)).toBe(false);
  });
  it("un festivo o día cerrado contesta el agente", () => {
    expect(atiendeElEquipo(h, en("2026-12-08T15:00:00Z"), TZ, new Set(["2026-12-08"]))).toBe(false);
  });
  it("apagado, el agente contesta siempre", () => {
    expect(atiendeElEquipo({ ...h, enabled: false }, en("2026-12-01T15:00:00Z"), TZ)).toBe(false);
  });
  it("normaliza valores raros a lo de por defecto y no se enciende sin días", () => {
    const n = normalizarHorarioAgente({ enabled: true, dias: [], desde: "25:00", hasta: "x" });
    expect(n).toEqual({ enabled: false, dias: [], desde: "08:00", hasta: "17:00" });
    expect(normalizarHorarioAgente(null).enabled).toBe(false);
  });
});

describe("090 correo del chat", () => {
  it("toma el último correo que escribió", () => {
    expect(ultimoCorreo(["listo gracias", "mi correo es Jesquica@Gmail.com", "otro@viejo.co"])).toBe("jesquica@gmail.com");
  });
  it("sin correo devuelve null", () => {
    expect(ultimoCorreo([null, "lunes 4pm", undefined])).toBeNull();
  });
});
