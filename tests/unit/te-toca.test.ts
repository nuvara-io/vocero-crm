import { describe, expect, it } from "vitest";
import { marcadoAtendido } from "@/lib/cortesia";
import { avisoEmbudo, clasificar, espera, opcionesPosponer, ordenTeToca, quierePagar, razon, type ParaTeToca } from "@/lib/te-toca";
import { pideAviso } from "@/lib/lista-compartida";

const AHORA = new Date("2026-12-09T15:00:00Z"); // 10:00 en Bogotá, miércoles
const HOY = "2026-12-09";
const MANANA = "2026-12-10";
const YO = { id: "u1", name: "Ana" };
const OTRO = { id: "u2", name: "Beto" };

const c = (o: Partial<ParaTeToca> = {}): ParaTeToca => ({
  lastDirection: "in",
  lastMessageAt: "2026-12-09T14:00:00Z",
  lastInboundAt: "2026-12-09T14:00:00Z",
  preview: "¿Cuánto cuesta?",
  stageKind: "open",
  stageName: "En conversación",
  archivedAt: null,
  assignee: YO,
  aiEnabled: true,
  handoffAt: null,
  ...o,
});
const k = (x: ParaTeToca, verDe = "u1") => clasificar(x, verDe, HOY, MANANA, AHORA);

describe("095 — clasificar en Te toca / Sin dueño / Pospuestos", () => {
  it("mío y pide respuesta: te toca, contestar", () => {
    expect(k(c())).toEqual({ pestana: "te_toca", grupo: "contestar" });
  });
  it("de otra persona: no sale en mi cola, sí en la de todo el equipo", () => {
    expect(k(c({ assignee: OTRO }))).toBeNull();
    expect(k(c({ assignee: OTRO }), "todos")).toEqual({ pestana: "te_toca", grupo: "contestar" });
  });
  it("sin dueño y con el agente atendiendo: contestar es del agente", () => {
    expect(k(c({ assignee: null }))).toBeNull();
  });
  it("sin dueño y con la IA en pausa: sin dueño", () => {
    expect(k(c({ assignee: null, aiEnabled: false }))).toEqual({ pestana: "sin_dueno", grupo: "contestar" });
    expect(k(c({ assignee: null, handoffAt: "2026-12-09T14:01:00Z" }))?.pestana).toBe("sin_dueno");
  });
  it("demo sin marcar sin dueño: sin dueño aunque el agente esté activo", () => {
    const pasada = { bookingId: "b1", startUtc: "2026-12-08T15:00:00Z", dia: "2026-12-08", hora: "10:00" };
    expect(k(c({ assignee: null, lastDirection: "out", agenda: { proxima: null, porHacer: null, pasada } }))).toEqual({
      pestana: "sin_dueno",
      grupo: "resultado",
    });
  });
  it("pospuesto a futuro: pospuestos; vencido, vuelve a te toca", () => {
    expect(k(c({ snoozedUntil: "2026-12-10T13:00:00Z" }))).toEqual({ pestana: "pospuestos", grupo: "pospuesto" });
    expect(k(c({ snoozedUntil: "2026-12-09T13:00:00Z" }))?.pestana).toBe("te_toca");
  });
  it("esperando al cliente: pospuestos", () => {
    expect(k(c({ lastDirection: "out", lastMessageAt: "2026-12-09T14:00:00Z" }))).toEqual({
      pestana: "pospuestos",
      grupo: "esperando",
    });
  });
  it("cerrado o dormido: no sale", () => {
    expect(k(c({ stageKind: "lost" }))).toBeNull();
    expect(k(c({ lastDirection: "out", lastMessageAt: "2026-11-20T14:00:00Z" }))).toBeNull();
  });
});

describe("095 — espera y orden", () => {
  it("espera en tres tonos", () => {
    expect(espera("2026-12-09T14:50:00Z", AHORA)).toEqual({ texto: "10 min", tono: "neutral" });
    expect(espera("2026-12-09T14:00:00Z", AHORA)).toEqual({ texto: "1 h", tono: "warning" });
    expect(espera("2026-12-07T15:00:00Z", AHORA)).toEqual({ texto: "2 d", tono: "danger" });
    expect(espera(null, AHORA)).toBeNull();
  });
  it("quien pide pagar va antes que el resto de contestar; dentro, quien más espera", () => {
    const pagar = c({ preview: "Me pasas los datos para el pago", lastInboundAt: "2026-12-09T14:59:00Z" });
    const viejo = c({ lastInboundAt: "2026-12-08T10:00:00Z" });
    const nuevo = c({ lastInboundAt: "2026-12-09T14:30:00Z" });
    const orden = [nuevo, viejo, pagar].sort((a, b) => ordenTeToca(a, "contestar") - ordenTeToca(b, "contestar"));
    expect(orden).toEqual([pagar, viejo, nuevo]);
    expect(ordenTeToca(c(), "resultado")).toBeLessThan(ordenTeToca(pagar, "contestar"));
  });
  it("reconoce pedir pago o cotización", () => {
    expect(quierePagar("quiero una cotización")).toBe(true);
    expect(quierePagar("¿cómo hago para pagar?")).toBe(true);
    expect(quierePagar("gracias")).toBe(false);
  });
  it("posponer: mañana, 3 días, lunes y una semana", () => {
    expect(opcionesPosponer(HOY).map((o) => o.dia)).toEqual(["2026-12-10", "2026-12-12", "2026-12-14", "2026-12-16"]);
  });
});

const dia = (iso: string) => iso.slice(0, 10);
const hora = () => "8:00 a. m.";

describe("095 — siguiente paso, razón de la fila y avisos", () => {
  it("lo pospuesto de otra persona no sale en mis pospuestos", () => {
    expect(k(c({ assignee: OTRO, snoozedUntil: "2026-12-12T13:00:00Z" }))).toBeNull();
    expect(k(c({ assignee: OTRO, snoozedUntil: "2026-12-12T13:00:00Z" }), "todos")?.pestana).toBe("pospuestos");
  });
  it("una demo sin marcar se ve aunque el chat esté pospuesto", () => {
    const pasada = { bookingId: "b1", startUtc: "2026-12-08T15:00:00Z", dia: "2026-12-08", hora: "10:00" };
    expect(
      k(c({ lastDirection: "out", snoozedUntil: "2026-12-12T13:00:00Z", agenda: { proxima: null, porHacer: null, pasada } }))
    ).toEqual({ pestana: "te_toca", grupo: "resultado" });
  });
  it("llegó la fecha del siguiente paso: vuelve como «paso»", () => {
    const x = c({ lastDirection: "out", nextStep: "llamar", snoozedUntil: "2026-12-09T13:00:00Z" });
    expect(k(x)).toEqual({ pestana: "te_toca", grupo: "paso" });
    expect(razon(x, "paso", HOY, AHORA, dia, hora)).toEqual({ texto: "Llamar · hoy", urgente: false });
    const viejo = c({ lastDirection: "out", nextStep: "oferta", snoozedUntil: "2026-12-07T13:00:00Z" });
    expect(razon(viejo, "paso", HOY, AHORA, dia, hora)).toEqual({ texto: "Enviar la oferta · desde el 07/12", urgente: true });
  });
  it("si el cliente escribió, contestar gana al paso", () => {
    expect(k(c({ nextStep: "llamar", snoozedUntil: "2026-12-09T13:00:00Z" }))?.grupo).toBe("contestar");
  });
  it("la razón de contestar es lo que dijo; la de pospuesto, cuándo vuelve", () => {
    expect(razon(c(), "contestar", HOY, AHORA, dia, hora)).toEqual({ texto: "¿Cuánto cuesta?", cita: true });
    expect(razon(c({ snoozedUntil: "2026-12-14T13:00:00Z", nextStep: "llamar" }), "pospuesto", HOY, AHORA, dia, hora).texto).toBe(
      "Vuelve el 14/12 · Llamar"
    );
  });
  it("embudo: sin siguiente paso, quieto y sin fecha de demo", () => {
    expect(avisoEmbudo(c({ stageName: "Calificado" }), AHORA)).toEqual({ texto: "Sin siguiente paso", tono: "warning" });
    expect(avisoEmbudo(c({ stageName: "Calificado", snoozedUntil: "2026-12-12T13:00:00Z" }), AHORA)).toBeNull();
    expect(avisoEmbudo(c({ stageName: "Por decidir", lastMessageAt: "2026-12-03T14:00:00Z" }), AHORA)).toEqual({
      texto: "Quieto 6 d",
      tono: "danger",
    });
    expect(avisoEmbudo(c({ stageName: "Demo agendada" }), AHORA)).toEqual({ texto: "Sin fecha de demo", tono: "danger" });
    expect(avisoEmbudo(c({ stageName: "Nuevo" }), AHORA)).toBeNull();
  });
  it("avisos: solo lo mío o lo sin dueño que el agente no atiende", () => {
    const base = { id: "x", unreadCount: 1, contact: { name: "A", phone: null } };
    expect(pideAviso({ ...base, assignee: { id: "u1" } }, "u1")).toBe(true);
    expect(pideAviso({ ...base, assignee: { id: "u2" } }, "u1")).toBe(false);
    expect(pideAviso({ ...base, assignee: null, aiEnabled: true, handoffAt: null }, "u1")).toBe(false);
    expect(pideAviso({ ...base, assignee: null, aiEnabled: false }, "u1")).toBe(true);
    expect(pideAviso({ ...base, assignee: null, aiEnabled: true, handoffAt: "2026-12-09T14:00:00Z" }, "u1")).toBe(true);
  });
});

describe("095 — esperando", () => {
  it("si el cliente cerró con una cortesía, se dice así", () => {
    expect(razon(c({ preview: "Gracias" }), "esperando", HOY, AHORA, dia, hora).texto).toBe("Cerró con «Gracias»");
    expect(razon(c({ lastDirection: "out" }), "esperando", HOY, AHORA, dia, hora).texto).toBe("Le escribimos hoy");
  });
});

describe("097 — audios y videos atendidos", () => {
  it("un audio marcado como atendido sigue pidiendo respuesta", () => {
    expect(marcadoAtendido({ attendedAt: "2026-12-10T14:00:00Z", lastInboundAt: "2026-12-10T13:00:00Z", preview: "audio" })).toBe(false);
    expect(marcadoAtendido({ attendedAt: "2026-12-10T14:00:00Z", lastInboundAt: "2026-12-10T13:00:00Z", preview: "video" })).toBe(false);
    expect(marcadoAtendido({ attendedAt: "2026-12-10T14:00:00Z", lastInboundAt: "2026-12-10T13:00:00Z", preview: "¿y el precio?" })).toBe(true);
  });
  it("la razón dice que mandó un audio", () => {
    expect(razon(c({ preview: "audio" }), "contestar", HOY, AHORA, dia, hora).texto).toBe("Mandó un audio");
  });
});
