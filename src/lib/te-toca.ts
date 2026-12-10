import { esCerrado } from "@/lib/filtros-bandeja";
import { grupoHoy, nombrePlantilla, type GrupoHoy, type ParaHoy } from "@/lib/bandeja-hoy";
import { PASO_LABEL, estaVencido } from "@/lib/seguimiento-demo";
import { PASO_TEXTO, type Paso } from "@/lib/siguiente-paso";

/**
 * 095 — Las pestañas de trabajo de la Bandeja, por quién tiene que actuar:
 *  - «Te toca»: lo que pide una persona y es tuyo (demo sin marcar, demo de
 *    hoy o mañana, contestar, un siguiente paso que llegó, seguimiento).
 *    Tiende a cero.
 *  - «Sin dueño»: lo mismo, pero sin responsable y sin el agente atendiéndolo.
 *  - «Pospuestos»: lo que espera una fecha, al cliente o al seguimiento
 *    automático. No pide nada hoy.
 * Lo demás (dormidos, lo que contesta el agente) vive solo en «Embudo».
 */

export type PestanaTrabajo = "te_toca" | "sin_dueno" | "pospuestos";

/** Por qué está el chat en su pestaña. «paso»: llegó la fecha de su siguiente paso. */
export type Motivo = Exclude<GrupoHoy, "dormidos"> | "paso" | "pospuesto";

/** Las secciones de cada pestaña, en orden, con el verbo de lo que hay que hacer. */
export const SECCIONES: { id: Motivo; label: string }[] = [
  { id: "resultado", label: "Marca cómo fue la demo" },
  { id: "demos", label: "Demos hoy y mañana" },
  { id: "contestar", label: "Por contestar" },
  { id: "paso", label: "Siguiente paso para hoy" },
  { id: "seguimiento", label: "Volver a escribirle" },
  { id: "pospuesto", label: "Con fecha" },
  { id: "automatico", label: "Lo hace el seguimiento automático" },
  { id: "esperando", label: "Esperando al cliente" },
];

export type ParaTeToca = ParaHoy & {
  assignee: { id: string; name: string } | null;
  aiEnabled: boolean;
  handoffAt: string | null;
  snoozedUntil?: string | null;
  nextStep?: Paso | null;
};

/** `verDe`: "todos" o el id de la persona cuya cola se mira. */
export function clasificar(
  c: ParaTeToca,
  verDe: string,
  hoy: string,
  manana: string,
  ahora: Date
): { pestana: PestanaTrabajo; grupo: Motivo } | null {
  if (esCerrado(c)) return null;
  // Lo de otra persona no sale en mi cola (ni en mis pospuestos).
  if (c.assignee && verDe !== "todos" && c.assignee.id !== verDe) return null;
  const pospuesto = Boolean(c.snoozedUntil && Date.parse(c.snoozedUntil) > ahora.getTime());
  const base = grupoHoy(c, hoy, manana, ahora);
  // Una demo que ya pasó sin marcar, o una de hoy o mañana, se ve aunque esté pospuesto.
  const urgente = base === "resultado" || base === "demos";
  if (pospuesto && !urgente) return { pestana: "pospuestos", grupo: "pospuesto" };
  let grupo: Motivo | null = base === "dormidos" ? null : base;
  // Llegó la fecha de su siguiente paso: eso manda sobre «esperando» o «dormido».
  if (!urgente && base !== "contestar" && c.nextStep && c.nextStep !== "esperar" && c.snoozedUntil) grupo = "paso";
  if (!grupo) return null;
  if (grupo === "automatico" || grupo === "esperando") return { pestana: "pospuestos", grupo };
  if (c.assignee) return { pestana: "te_toca", grupo };
  // Sin dueño: si el agente lo está atendiendo, contestar es cosa suya.
  const agenteAtiende = c.aiEnabled && !c.handoffAt;
  if (grupo === "contestar" && agenteAtiende) return null;
  return { pestana: "sin_dueno", grupo };
}

const PAGO = /\b(pag(o|ar|arle|amos)|cotizaci[oó]n|cotizar|cuenta de cobro|datos (para|de) (pago|consignar)|consignar|transferir)\b/i;

/** ¿El último mensaje pide pagar o una cotización? Va primero en «Te toca». */
export function quierePagar(preview: string | null | undefined): boolean {
  return Boolean(preview && PAGO.test(preview));
}

/** Cuánto lleva esperando respuesta, en tres tonos: así se lee de un vistazo. */
export function espera(
  desdeIso: string | null | undefined,
  ahora: Date
): { texto: string; tono: "neutral" | "warning" | "danger" } | null {
  if (!desdeIso) return null;
  const min = Math.max(0, Math.floor((ahora.getTime() - Date.parse(desdeIso)) / 60_000));
  const texto =
    min < 60 ? `${Math.max(1, min)} min` : min < 24 * 60 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 1440)} d`;
  return { texto, tono: min < 30 ? "neutral" : min < 120 ? "warning" : "danger" };
}

/**
 * Orden fijo dentro de la pestaña: por sección, y dentro de cada una lo que
 * más urge (las demos por hora, quien pide pagar y luego quien más espera, lo
 * pospuesto por la fecha en que vuelve). Fijo para que la lista no salte.
 */
export function ordenTeToca(c: ParaTeToca & { lastInboundAt?: string | null }, grupo: Motivo): number {
  const g = SECCIONES.findIndex((s) => s.id === grupo);
  const base = (g < 0 ? 99 : g) * 10 + (grupo === "contestar" && !quierePagar(c.preview) ? 1 : 0);
  const t =
    grupo === "demos"
      ? Date.parse(c.agenda?.proxima?.startUtc ?? "")
      : grupo === "contestar"
        ? Date.parse(c.lastInboundAt ?? "")
        : grupo === "pospuesto" || grupo === "paso"
          ? Date.parse(c.snoozedUntil ?? "")
          : Date.parse(c.lastMessageAt ?? "");
  return base * 1e13 + (Number.isNaN(t) ? 0 : t / 1e3);
}

const ddmm = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;
const DIA_MS = 86_400_000;

/**
 * La razón de la fila, en una línea: qué hay que hacer con este chat. Lo que
 * dijo el cliente va con `cita` (se muestra entre comillas).
 */
export function razon(
  c: ParaTeToca,
  grupo: Motivo,
  hoy: string,
  ahora: Date,
  diaDe: (iso: string) => string,
  horaDe: (iso: string) => string
): { texto: string; cita?: boolean; urgente?: boolean } {
  const dias = c.lastMessageAt ? Math.floor((ahora.getTime() - Date.parse(c.lastMessageAt)) / DIA_MS) : 0;
  switch (grupo) {
    case "resultado": {
      const p = c.agenda?.pasada;
      return { texto: p ? `Demo del ${ddmm(p.dia)} a las ${p.hora}` : "Demo sin marcar", urgente: true };
    }
    case "demos": {
      const p = c.agenda?.proxima;
      return p
        ? { texto: `Demo ${p.dia === hoy ? "hoy" : "mañana"} a las ${p.hora}`, urgente: p.dia === hoy }
        : { texto: "Demo próxima" };
    }
    case "contestar": {
      // 097 — Un audio o video sin texto se dice en palabras, no como cita.
      const t = (c.preview ?? "").trim().toLowerCase();
      if (t === "audio" || t === "voice") return { texto: "Mandó un audio" };
      if (t === "video") return { texto: "Mandó un video" };
      return { texto: c.preview?.trim() || "Te escribió", cita: true };
    }
    case "paso": {
      const paso = c.nextStep ? PASO_TEXTO[c.nextStep] : "Siguiente paso";
      const dia = c.snoozedUntil ? diaDe(c.snoozedUntil) : hoy;
      return { texto: `${paso}${dia < hoy ? ` · desde el ${ddmm(dia)}` : " · hoy"}`, urgente: dia < hoy };
    }
    case "seguimiento": {
      const porHacer = c.agenda?.porHacer ?? null;
      if (porHacer) {
        const vencido = estaVencido(porHacer.fecha, hoy);
        return { texto: `${PASO_LABEL[porHacer.paso]} tras la demo${vencido ? " · vencido" : ""}`, urgente: vencido };
      }
      return { texto: `Le escribimos hace ${dias} d y no ha respondido`, urgente: dias >= 4 };
    }
    case "pospuesto": {
      const vuelve = c.snoozedUntil ? `Vuelve el ${ddmm(diaDe(c.snoozedUntil))}` : "Pospuesto";
      return { texto: c.nextStep && c.nextStep !== "esperar" ? `${vuelve} · ${PASO_TEXTO[c.nextStep]}` : vuelve };
    }
    case "automatico": {
      const a = c.auto;
      if (!a) return { texto: "Seguimiento automático" };
      const dia = diaDe(a.cuando);
      const cuando = `${dia === hoy ? "hoy" : `el ${ddmm(dia)}`} a las ${horaDe(a.cuando)}`;
      if (a.accion === "archivar") return { texto: `Se archiva solo ${cuando}` };
      if (a.accion === "perdido") return { texto: `Pasa a Perdido ${cuando}` };
      return { texto: `Sale «${nombrePlantilla(a.plantilla)}» ${cuando}` };
    }
    case "esperando":
      // Habló último pero no pide respuesta («gracias», o marcado como atendido).
      if (c.lastDirection === "in") {
        const corto = (c.preview ?? "").trim();
        return { texto: corto ? `Cerró con «${corto.length > 40 ? `${corto.slice(0, 39)}…` : corto}»` : "No requiere respuesta" };
      }
      if (c.agenda?.proxima) return { texto: `Demo el ${ddmm(c.agenda.proxima.dia)} a las ${c.agenda.proxima.hora}` };
      return { texto: dias === 0 ? "Le escribimos hoy" : `Le escribimos hace ${dias} d` };
  }
}

/** Opciones de fecha del siguiente paso, en la zona del negocio (a las 8:00). */
export function opcionesPosponer(hoy: string): { id: string; label: string; dia: string }[] {
  const sumar = (n: number) => {
    const d = new Date(`${hoy}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const dow = new Date(`${hoy}T12:00:00Z`).getUTCDay();
  const hastaLunes = ((8 - dow) % 7) || 7;
  return [
    { id: "manana", label: "Mañana", dia: sumar(1) },
    { id: "3d", label: "En 3 días", dia: sumar(3) },
    { id: "lunes", label: "El lunes", dia: sumar(hastaLunes) },
    { id: "semana", label: "En una semana", dia: sumar(7) },
  ];
}

/**
 * 095 — Fase 3: en el embudo, un lead abierto sin nada agendado ni siguiente
 * paso queda «sin siguiente paso»; en «Por decidir» con 4 días o más sin
 * movimiento, «quieto»; en «Demo agendada» sin cita, «sin fecha de demo».
 */
export function avisoEmbudo(c: ParaTeToca, ahora: Date): { texto: string; tono: "warning" | "danger" } | null {
  if (esCerrado(c) || c.stageKind !== "open") return null;
  const etapa = (c.stageName ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const dias = c.lastMessageAt ? Math.floor((ahora.getTime() - Date.parse(c.lastMessageAt)) / DIA_MS) : 0;
  if (etapa === "demo agendada" && !c.agenda?.proxima && !c.agenda?.pasada) {
    return { texto: "Sin fecha de demo", tono: "danger" };
  }
  const conPaso =
    Boolean(c.snoozedUntil) ||
    Boolean(c.agenda?.proxima) ||
    Boolean(c.agenda?.pasada) ||
    Boolean(c.agenda?.porHacer) ||
    Boolean(c.auto);
  if (etapa === "por decidir" && dias >= 4 && !conPaso) return { texto: `Quieto ${dias} d`, tono: "danger" };
  if (["calificado", "interesado", "demo hecha", "por decidir", "seguimiento"].includes(etapa) && !conPaso) {
    return { texto: "Sin siguiente paso", tono: "warning" };
  }
  return null;
}
