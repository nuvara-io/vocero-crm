import { esCerrado, esCliente, esDemo, pideSeguimiento } from "@/lib/filtros-bandeja";
import { PASO_LABEL, estaVencido, type PasoDemo } from "@/lib/seguimiento-demo";
import { esCortesia } from "@/lib/cortesia";

/**
 * 083 — La vista «Hoy» de la bandeja: cada chat en el grupo de lo que toca
 * hacer con él. Pura, para probarla sin navegador. El primer grupo que aplica
 * gana; lo que no toca hoy (clientes al día, cerrados) no sale.
 */

export type GrupoHoy =
  | "demos"
  | "resultado"
  | "contestar"
  | "seguimiento"
  | "automatico"
  | "esperando"
  | "dormidos";

/**
 * 093 — El orden es el de lo que más cuesta perder: una demo de hoy primero
 * (aunque el cliente haya escrito «gracias»), luego marcar las demos que ya
 * pasaron, contestar, y el seguimiento que hace una persona. Lo que ya hace
 * el seguimiento automático va aparte y plegado: es para mirarlo, no para
 * escribirle otra vez.
 */
export const GRUPOS_HOY: { id: GrupoHoy; label: string; plegado?: boolean }[] = [
  { id: "demos", label: "Demos hoy y mañana" },
  { id: "resultado", label: "¿Cómo te fue en la demo?" },
  { id: "contestar", label: "Contestar ahora" },
  { id: "seguimiento", label: "Te toca hacer seguimiento" },
  { id: "automatico", label: "Lo hace el seguimiento automático", plegado: true },
  { id: "esperando", label: "Esperando al cliente" },
  { id: "dormidos", label: "Dormidos", plegado: true },
];

/** Le escribimos hace estos días o más sin respuesta: toca volver a escribirle. */
export const DIAS_SEGUIMIENTO_HOY = 2;
/** Sin movimiento estos días o más, antes de la demo: se duerme. */
export const DIAS_DORMIDO = 7;

export type AgendaDeChat = {
  /** La próxima demo agendada. `dia` es el día del negocio (AAAA-MM-DD). */
  proxima: { startUtc: string; dia: string; hora: string } | null;
  /** Lo que quedó por hacer tras una demo (082). */
  porHacer: { paso: PasoDemo; fecha: string | null } | null;
  /** 093 — La última demo ya pasó y nadie marcó si asistió. */
  pasada?: { bookingId: string; startUtc: string; dia: string; hora: string } | null;
};

export type ParaHoy = {
  lastDirection: "in" | "out" | null;
  lastMessageAt: string | null;
  /** 093 — El último mensaje (o su tipo), para reconocer una cortesía. */
  preview?: string | null;
  lastInboundAt?: string | null;
  /** 093 — «No requiere respuesta»: lo que entró antes de esto ya está atendido. */
  attendedAt?: string | null;
  /** 093 — De una lista de prospección: «Hoy» solo lo trae si respondió. */
  prospecto?: boolean;
  /** 093 — Lo próximo del seguimiento automático, si hay. */
  auto?: { plantilla: string; cuando: string; accion: string } | null;
  stageKind: "open" | "won" | "lost" | null;
  stageName: string | null;
  archivedAt: string | null;
  agenda?: AgendaDeChat | null;
};

const sinTildes = (s: string | null) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();

const DIA_MS = 86_400_000;

/** 093 — El cliente habló último y eso pide respuesta (no un «gracias» ni algo ya atendido). */
export function pideRespuesta(c: ParaHoy): boolean {
  if (c.lastDirection !== "in") return false;
  if (c.attendedAt && c.lastInboundAt && Date.parse(c.lastInboundAt) <= Date.parse(c.attendedAt)) return false;
  return !esCortesia(c.preview);
}

export function grupoHoy(c: ParaHoy, hoy: string, manana: string, ahora: Date): GrupoHoy | null {
  if (esCerrado(c)) return null;
  const proxima = c.agenda?.proxima ?? null;
  if (proxima && (proxima.dia === hoy || proxima.dia === manana)) return "demos";
  if (c.agenda?.pasada && !esCliente(c)) return "resultado";
  if (pideRespuesta(c)) return "contestar";
  // Un prospecto que no ha respondido vive en su pestaña, no en «Hoy».
  if (c.prospecto && c.lastDirection !== "in") return null;
  const porHacer = c.agenda?.porHacer ?? null;
  if (porHacer && (porHacer.fecha === null || porHacer.fecha <= hoy)) return "seguimiento";
  // Un cliente al día no pide nada hoy; con algo por hacer más adelante, tampoco.
  if (esCliente(c) || porHacer) return null;
  if (proxima) return "esperando";
  const dias = c.lastMessageAt ? (ahora.getTime() - Date.parse(c.lastMessageAt)) / DIA_MS : 0;
  if (!esDemo(c) && dias >= DIAS_DORMIDO) return "dormidos";
  if (sinTildes(c.stageName) === "no asistio" || pideSeguimiento(c, DIAS_SEGUIMIENTO_HOY, ahora)) {
    // Si el automático ya tiene su próximo mensaje, no es de una persona.
    return c.auto ? "automatico" : "seguimiento";
  }
  return "esperando";
}

function HORA_AUTO(iso: string, tz: string): string {
  const partes = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(iso));
  const h = Number(partes.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = partes.find((p) => p.type === "minute")?.value ?? "00";
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "a. m." : "p. m."}`;
}

/** 093 — «Automático: retomar · hoy 8:00 a. m.», para la fila y la cabecera. */
export function textoAuto(
  auto: NonNullable<ParaHoy["auto"]>,
  hoy: string,
  tz: string
): string {
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(auto.cuando));
  const cuando =
    dia === hoy
      ? `hoy ${HORA_AUTO(auto.cuando, tz)}`
      : `${dia.slice(8)}/${dia.slice(5, 7)} ${HORA_AUTO(auto.cuando, tz)}`;
  if (auto.accion === "archivar") return `Se archiva solo · ${cuando}`;
  if (auto.accion === "perdido") return `Pasa a Perdido · ${cuando}`;
  return `Automático: ${nombrePlantilla(auto.plantilla)} · ${cuando}`;
}

/** «retomar_conversacion_valeria» → «retomar conversación». */
export function nombrePlantilla(nombre: string): string {
  return nombre
    .replace(/_(valeria|sofia|v\d+)$/i, "")
    .replace(/_/g, " ")
    .replace("conversacion", "conversación")
    .replace("demostracion", "demostración");
}

/** La única etiqueta de la fila: lo que hay que saber del chat en su grupo. */
export function detalleHoy(
  c: ParaHoy,
  grupo: GrupoHoy,
  hoy: string,
  ahora: Date
): { texto: string; urgente: boolean } | null {
  const dias = c.lastMessageAt ? Math.floor((ahora.getTime() - Date.parse(c.lastMessageAt)) / DIA_MS) : null;
  const proxima = c.agenda?.proxima ?? null;
  const porHacer = c.agenda?.porHacer ?? null;
  switch (grupo) {
    case "contestar":
      return null;
    case "resultado": {
      const p = c.agenda?.pasada;
      return p ? { texto: `Demo del ${p.dia.slice(8)}/${p.dia.slice(5, 7)} ${p.hora} · sin marcar`, urgente: true } : null;
    }
    case "automatico":
      return { texto: `Sin respuesta · ${dias ?? 0} d`, urgente: false };
    case "demos":
      return proxima ? { texto: `Demo ${proxima.dia === hoy ? "hoy" : "mañana"} ${proxima.hora}`, urgente: proxima.dia === hoy } : null;
    case "seguimiento":
      if (porHacer) {
        const vencido = estaVencido(porHacer.fecha, hoy);
        return { texto: `${PASO_LABEL[porHacer.paso]}${vencido ? " · vencido" : ""}`, urgente: vencido };
      }
      if (sinTildes(c.stageName) === "no asistio") return { texto: "No asistió", urgente: true };
      if (sinTildes(c.stageName) === "por decidir") {
        return { texto: `Por decidir · ${dias ?? 0} d`, urgente: (dias ?? 0) >= 4 };
      }
      return { texto: `Sin respuesta · ${dias ?? 0} d`, urgente: (dias ?? 0) >= 4 };
    case "esperando":
      // 093 — Habló último pero no pide respuesta: se dice cómo cerró.
      if (c.lastDirection === "in" && c.attendedAt && !esCortesia(c.preview)) {
        return { texto: "Marcado: no requiere respuesta", urgente: false };
      }
      if (c.lastDirection === "in" && c.preview) {
        const corto = c.preview.length > 24 ? `${c.preview.slice(0, 23)}…` : c.preview;
        return { texto: `Cerró con «${corto}»`, urgente: false };
      }
      return proxima
        ? { texto: `Demo ${proxima.dia.slice(8)}/${proxima.dia.slice(5, 7)} ${proxima.hora}`, urgente: false }
        : c.stageName
          ? { texto: c.stageName, urgente: false }
          : null;
    case "dormidos":
      return { texto: `${dias ?? 0} d sin movimiento`, urgente: false };
  }
}
