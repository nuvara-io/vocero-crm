import { describe, expect, it } from "vitest";
import { mediana, resumirTurnos } from "@/lib/analytics";
import { esVentaPropia } from "@/server/comisiones/ventas";

describe("099 — nadie confirma una venta suya", () => {
  it("es propia si está a su nombre", () => {
    expect(esVentaPropia({ attributedUserId: "u1", createdBy: "u2" }, "u1")).toBe(true);
  });
  it("es propia si la registró esa persona", () => {
    expect(esVentaPropia({ attributedUserId: "u2", createdBy: "u1" }, "u1")).toBe(true);
  });
  it("no es propia si es de otra persona", () => {
    expect(esVentaPropia({ attributedUserId: "u2", createdBy: "u3" }, "u1")).toBe(false);
    expect(esVentaPropia({ attributedUserId: null, createdBy: null }, "u1")).toBe(false);
  });
});

describe("099 — actividad del equipo", () => {
  it("mediana", () => {
    expect(mediana([])).toBeNull();
    expect(mediana([5, 1, 3])).toBe(3);
    expect(mediana([4, 1, 3, 2])).toBe(2.5);
  });
  it("resume turnos por responsable", () => {
    const { total, porPersona } = resumirTurnos([
      { userId: "a", respuestaSeg: 60, quien: "equipo" },
      { userId: "a", respuestaSeg: 5, quien: "agente" },
      { userId: "a", respuestaSeg: null, quien: null },
      { userId: null, respuestaSeg: 120, quien: "equipo" },
    ]);
    expect(total).toMatchObject({ turnos: 4, equipo: 2, agente: 1, sin: 1, tiempos: [60, 120] });
    expect(porPersona.get("a")).toMatchObject({ turnos: 3, equipo: 1, agente: 1, sin: 1, tiempos: [60] });
    expect(porPersona.get(null)?.turnos).toBe(1);
  });
});
