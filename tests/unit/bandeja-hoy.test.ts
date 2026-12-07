import { describe, expect, it } from "vitest";
import { detalleHoy, grupoHoy, nombrePlantilla, pideRespuesta, textoAuto, type ParaHoy } from "@/lib/bandeja-hoy";
import { esCortesia } from "@/lib/cortesia";
import { agendaDeChat } from "@/server/inbox/queries";

const ahora = new Date("2026-11-26T15:00:00Z");
const hoy = "2026-11-26";
const manana = "2026-11-27";
const haceDias = (d: number) => new Date(ahora.getTime() - d * 86_400_000).toISOString();
const c = (o: Partial<ParaHoy>): ParaHoy => ({
  lastDirection: "out",
  lastMessageAt: haceDias(0.2),
  stageKind: "open",
  stageName: "En conversación",
  archivedAt: null,
  agenda: null,
  ...o,
});
const demo = (dia: string) => ({ proxima: { startUtc: `${dia}T13:35:00Z`, dia, hora: "08:35" }, porHacer: null });
const g = (o: Partial<ParaHoy>) => grupoHoy(c(o), hoy, manana, ahora);

describe("083 — vista «Hoy» de la bandeja", () => {
  it("093 — una demo de hoy gana aunque el cliente haya escrito último", () => {
    expect(g({ lastDirection: "in", preview: "¿A qué hora era?", agenda: demo(hoy) })).toBe("demos");
    expect(g({ lastDirection: "in", preview: "¿Cuánto cuesta?" })).toBe("contestar");
  });
  it("demo hoy o mañana; una más adelante espera", () => {
    expect(g({ agenda: demo(hoy) })).toBe("demos");
    expect(g({ agenda: demo(manana) })).toBe("demos");
    expect(g({ agenda: demo("2026-12-02"), lastMessageAt: haceDias(9) })).toBe("esperando");
  });
  it("lo de «Por hacer» con fecha de hoy, vencido o sin fecha; el de más adelante no sale", () => {
    const ph = (fecha: string | null) => ({ proxima: null, porHacer: { paso: "oferta" as const, fecha } });
    expect(g({ agenda: ph(hoy) })).toBe("seguimiento");
    expect(g({ agenda: ph("2026-11-20") })).toBe("seguimiento");
    expect(g({ agenda: ph(null) })).toBe("seguimiento");
    expect(g({ agenda: ph("2026-11-30") })).toBeNull();
  });
  it("le escribimos hace 2 días o más: seguimiento; 7 o más antes de la demo: dormido", () => {
    expect(g({ lastMessageAt: haceDias(1) })).toBe("esperando");
    expect(g({ lastMessageAt: haceDias(3) })).toBe("seguimiento");
    expect(g({ lastMessageAt: haceDias(10) })).toBe("dormidos");
    // En una etapa de demo no se duerme: sigue pidiendo seguimiento.
    expect(g({ stageName: "Demo hecha", lastMessageAt: haceDias(10) })).toBe("seguimiento");
    expect(g({ stageName: "No asistió", lastMessageAt: haceDias(0.1) })).toBe("seguimiento");
  });
  it("cerrados y clientes al día no salen", () => {
    expect(g({ archivedAt: haceDias(1), lastDirection: "in" })).toBeNull();
    expect(g({ stageKind: "lost" })).toBeNull();
    expect(g({ stageKind: "won", stageName: "Activado", lastMessageAt: haceDias(5) })).toBeNull();
    expect(g({ stageName: "Registrado", lastDirection: "in" })).toBe("contestar");
  });
  it("la etiqueta dice qué hacer", () => {
    expect(detalleHoy(c({ agenda: demo(hoy) }), "demos", hoy, ahora)).toEqual({ texto: "Demo hoy 08:35", urgente: true });
    expect(
      detalleHoy(c({ agenda: { proxima: null, porHacer: { paso: "oferta", fecha: "2026-11-24" } } }), "seguimiento", hoy, ahora)
    ).toEqual({ texto: "Enviar oferta · vencido", urgente: true });
    expect(detalleHoy(c({ lastMessageAt: haceDias(3) }), "seguimiento", hoy, ahora)?.texto).toBe("Sin respuesta · 3 d");
  });
  it("la agenda del servidor, en la zona del negocio", () => {
    expect(agendaDeChat(null, null, "America/Bogota")).toBeNull();
    expect(agendaDeChat("2026-11-27T03:00:00Z", "oferta|", "America/Bogota")).toEqual({
      proxima: { startUtc: "2026-11-27T03:00:00Z", dia: "2026-11-26", hora: expect.any(String) },
      porHacer: { paso: "oferta", fecha: null },
      pasada: null,
    });
    expect(agendaDeChat(null, "otra|2026-11-26", "America/Bogota")).toBeNull();
  });
});

describe("084 — Por decidir", () => {
  it("demo hecha y sin decisión: espera 2 días y luego pide recontactar; nunca se duerme", () => {
    expect(g({ stageName: "Por decidir", lastMessageAt: haceDias(1) })).toBe("esperando");
    expect(g({ stageName: "Por decidir", lastMessageAt: haceDias(3) })).toBe("seguimiento");
    expect(g({ stageName: "Por decidir", lastMessageAt: haceDias(20) })).toBe("seguimiento");
    expect(detalleHoy(c({ stageName: "Por decidir", lastMessageAt: haceDias(5) }), "seguimiento", hoy, ahora)).toEqual({
      texto: "Por decidir · 5 d",
      urgente: true,
    });
  });
});

describe("093 — Bandeja para manejar leads", () => {
  const pasada = { proxima: null, porHacer: null, pasada: { bookingId: "bk_1", startUtc: "2026-11-24T15:00:00Z", dia: "2026-11-24", hora: "10:00" } };
  it("una demo que pasó sin marcar va a «¿Cómo te fue?», antes que contestar", () => {
    expect(g({ stageName: "Demo agendada", agenda: pasada, lastMessageAt: haceDias(3) })).toBe("resultado");
    expect(g({ stageName: "Demo agendada", agenda: pasada, lastDirection: "in", preview: "¿Me reagendas?" })).toBe("resultado");
    expect(detalleHoy(c({ agenda: pasada }), "resultado", hoy, ahora)).toEqual({ texto: "Demo del 24/11 10:00 · sin marcar", urgente: true });
    // Un cliente ya registrado no pide marcar la demo.
    expect(g({ stageKind: "won", stageName: "Registrado", agenda: pasada, lastMessageAt: haceDias(1) })).toBeNull();
  });
  it("un «gracias» o un «ok» de último no es «Contestar ahora»", () => {
    expect(g({ lastDirection: "in", preview: "Ok gracias" })).toBe("esperando");
    expect(detalleHoy(c({ lastDirection: "in", preview: "Ok gracias" }), "esperando", hoy, ahora)?.texto).toBe("Cerró con «Ok gracias»");
  });
  it("«No requiere respuesta» saca del grupo hasta que vuelva a escribir", () => {
    const base = { lastDirection: "in" as const, preview: "La semana entrante programamos", lastInboundAt: haceDias(1) };
    expect(pideRespuesta(c({ ...base, attendedAt: haceDias(0.5) }))).toBe(false);
    expect(pideRespuesta(c({ ...base, attendedAt: haceDias(2) }))).toBe(true);
    expect(pideRespuesta(c(base))).toBe(true);
    expect(detalleHoy(c({ ...base, attendedAt: haceDias(0.5) }), "esperando", hoy, ahora)?.texto).toBe("Marcado: no requiere respuesta");
  });
  it("lo que ya hace el seguimiento automático no es de una persona", () => {
    const auto = { plantilla: "retomar_conversacion_valeria", cuando: "2026-11-26T18:00:00Z", accion: "enviar" };
    expect(g({ lastMessageAt: haceDias(3), auto })).toBe("automatico");
    expect(g({ lastMessageAt: haceDias(3) })).toBe("seguimiento");
    expect(textoAuto(auto, hoy, "America/Bogota")).toBe("Automático: retomar conversación · hoy 1:00 p. m.");
    expect(textoAuto({ ...auto, accion: "archivar", cuando: "2026-11-28T13:00:00Z" }, hoy, "America/Bogota")).toBe("Se archiva solo · 28/11 8:00 a. m.");
    expect(nombrePlantilla("invitar_demostracion")).toBe("invitar demostración");
  });
  it("un prospecto que no ha respondido no sale en «Hoy»; si responde, sí", () => {
    expect(g({ prospecto: true, lastMessageAt: haceDias(3) })).toBeNull();
    expect(g({ prospecto: true, lastDirection: "in", preview: "¿Cómo funciona?" })).toBe("contestar");
  });
});

describe("093 — cortesías", () => {
  it.each(["Ok gracias", "Gracias", "Buenas tardes", "👍", "Listo, muchas gracias!", "ok", "Perfecto 🙏", "Muy amable"])("«%s» no pide respuesta", (t) => {
    expect(esCortesia(t)).toBe(true);
  });
  it.each(["Gracias, ¿y cuánto cuesta?", "La semana entrante programamos por favor", "hola, quiero info", "audio", "", null])("«%s» sí pide (o no es cortesía)", (t) => {
    expect(esCortesia(t)).toBe(false);
  });
});

describe("093 — panel", () => {
  it("las etapas de prospección solo salen para prospectos (o si ya está en una)", async () => {
    const { etapasVisibles } = await import("@/lib/filtros-bandeja");
    const st = ["Prospecto", "Permiso pedido", "Permiso sí", "Nuevo", "Calificado"].map((name, i) => ({ id: `s${i}`, name }));
    expect(etapasVisibles(st, "s4", false).map((s) => s.name)).toEqual(["Nuevo", "Calificado"]);
    expect(etapasVisibles(st, "s1", false).map((s) => s.name)).toEqual(["Permiso pedido", "Nuevo", "Calificado"]);
    expect(etapasVisibles(st, "s4", true)).toHaveLength(5);
  });
  it("la ficha encuentra los datos clave por alias y el correo escrito en otro campo", async () => {
    const { DATOS_CLAVE, claveDeDato, correoEnOtroCampo } = await import("@/lib/ficha");
    const ficha = { Sistemas: "Siigo", "Tamano aprox": 60, notas: "Correo: Sandracita25@gmail.com" };
    expect(claveDeDato(ficha, DATOS_CLAVE[1]!)).toBe("Sistemas");
    expect(claveDeDato(ficha, DATOS_CLAVE[2]!)).toBe("Tamano aprox");
    expect(correoEnOtroCampo(ficha)).toBe("sandracita25@gmail.com");
    expect(correoEnOtroCampo({ ...ficha, correo: "x@y.co" })).toBeNull();
  });
});
