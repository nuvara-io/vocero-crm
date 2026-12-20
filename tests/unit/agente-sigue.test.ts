import { describe, expect, it } from "vitest";
import { agenteSigueACargo } from "@/server/bot/handoff";

describe("100 — fuera de horario el agente no suelta el chat por un error", () => {
  it("fuera de horario, un error deja al agente a cargo", () => {
    expect(agenteSigueACargo("error", false)).toBe(true);
  });
  it("en horario del equipo, el error pasa a una persona", () => {
    expect(agenteSigueACargo("error", true)).toBe(false);
  });
  it("otros motivos siempre pasan a una persona", () => {
    for (const m of ["cliente", "modelo", "hostilidad", "ventana", "plantilla", "audio", "manual_reply", null]) {
      expect(agenteSigueACargo(m, false)).toBe(false);
    }
  });
});
