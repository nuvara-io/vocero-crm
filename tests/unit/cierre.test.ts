import { describe, expect, it } from "vitest";
import { avisoDeCierre, fechaDeRegreso, respuestaAudioEnCierre, sumarDiasAbiertos } from "@/lib/cierre";
import { diasCerrados } from "@/lib/festivos";
import { normalizarHorarioAgente } from "@/lib/horario-agente";
import { buildCandidateSlots, cerradosDesde, filterFreeSlots } from "@/server/agenda/availability";
import { DEFAULT_CALENDAR_SETTINGS, type CalendarSettings } from "@/server/agenda/settings";
import { armarHuecos } from "@/server/agenda/spread";

const TZ = "America/Bogota";
const FIESTAS = ["2026-12-30", "2026-12-31", "2027-01-02", "2027-01-03"];
const cerrados = diasCerrados("2026-12-29", "2027-02-01", { pais: "CO", cerradas: FIESTAS });
const equipo = normalizarHorarioAgente({ enabled: true, dias: [1, 2, 3, 4, 5, 6], desde: "08:00", hasta: "17:00" });
const regreso = (iso: string) => fechaDeRegreso(equipo, new Date(iso), TZ, cerrados);

describe("101 modo cierre", () => {
  it("va del 30 a las 00:00 al 3 de enero a las 23:59 (hora de Bogotá)", () => {
    expect(regreso("2026-12-30T05:00:00Z")).toBe("2027-01-04");
    expect(regreso("2027-01-01T15:00:00Z")).toBe("2027-01-04");
    expect(regreso("2027-01-04T04:59:00Z")).toBe("2027-01-04");
    expect(regreso("2027-01-04T05:00:00Z")).toBeNull();
  });
  it("la víspera cuenta solo cuando ya terminó la jornada", () => {
    expect(regreso("2026-12-29T21:59:00Z")).toBeNull();
    expect(regreso("2026-12-29T22:00:00Z")).toBe("2027-01-04");
  });
  it("un domingo cualquiera no es un cierre", () => {
    expect(regreso("2027-01-17T15:00:00Z")).toBeNull();
  });
  it("los días cerrados no gastan la ventana de la agenda", () => {
    expect(sumarDiasAbiertos("2026-12-30", 2, cerrados)).toBe("2027-01-05");
    expect(sumarDiasAbiertos("2027-01-18", 2, cerrados)).toBe("2027-01-20");
    expect(sumarDiasAbiertos("2027-01-18", 0, cerrados)).toBe("2027-01-18");
  });
  it("el 30 de diciembre se ofrecen el lunes 4 y el martes 5, nada antes", () => {
    const settings: CalendarSettings = {
      ...DEFAULT_CALENDAR_SETTINGS,
      timezone: TZ,
      maxDaysAhead: 2,
      closedDates: FIESTAS,
      holidayCountry: "CO",
    };
    const now = new Date("2026-12-30T05:00:00Z");
    const c = cerradosDesde(settings, "2026-12-30");
    const todos = filterFreeSlots(buildCandidateSlots(settings, "2026-12-30", sumarDiasAbiertos("2026-12-30", 2, c)), [], {
      now,
      minNoticeHours: 2,
      timezone: TZ,
    });
    const { slots, query } = armarHuecos({ todos, timezone: TZ, now, maxDaysAhead: 2, limit: 12, perDay: 3, days: 5, cerrados: c });
    expect([...new Set(slots.map((s) => s.dayIso))]).toEqual(["2027-01-04", "2027-01-05"]);
    expect(query.horizonEnd).toBe("2027-01-05");
  });
  it("los textos dicen el día del regreso", () => {
    expect(avisoDeCierre("2027-01-04")).toContain("el equipo vuelve el lunes 4 de enero");
    expect(respuestaAudioEnCierre("2027-01-04")).toContain("El equipo vuelve el lunes 4 de enero");
  });
});
