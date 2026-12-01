/**
 * 090 — Horario del equipo: mientras atiende una persona, el agente no
 * contesta. Fuera de ese horario (noches, fines de semana, festivos y días
 * cerrados de la agenda) contesta el agente.
 *
 * Puro: se prueba sin base ni reloj.
 */

export type HorarioAgente = {
  enabled: boolean;
  /** Días en que atiende el equipo: 0 = domingo … 6 = sábado. */
  dias: number[];
  /** "HH:MM" en la zona del negocio, inclusive. */
  desde: string;
  /** "HH:MM" en la zona del negocio, exclusivo. */
  hasta: string;
};

export const HORARIO_AGENTE_POR_DEFECTO: HorarioAgente = {
  enabled: false,
  dias: [1, 2, 3, 4, 5],
  desde: "08:00",
  hasta: "17:00",
};

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizarHorarioAgente(raw: unknown): HorarioAgente {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const dias = Array.isArray(r.dias)
    ? [...new Set(r.dias.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : HORARIO_AGENTE_POR_DEFECTO.dias;
  const desde = typeof r.desde === "string" && HORA.test(r.desde) ? r.desde : HORARIO_AGENTE_POR_DEFECTO.desde;
  const hasta = typeof r.hasta === "string" && HORA.test(r.hasta) ? r.hasta : HORARIO_AGENTE_POR_DEFECTO.hasta;
  return { enabled: r.enabled === true && dias.length > 0 && desde < hasta, dias, desde, hasta };
}

/** Fecha (AAAA-MM-DD), día de la semana y hora "HH:MM" de un instante en una zona. */
export function relojEn(ahora: Date, timezone: string): { fecha: string; dia: number; hora: string } {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(ahora)
      .map((p) => [p.type, p.value])
  );
  const DIAS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return {
    fecha: `${partes.year}-${partes.month}-${partes.day}`,
    dia: DIAS.indexOf(partes.weekday ?? ""),
    hora: `${partes.hour}:${partes.minute}`,
  };
}

/**
 * ¿Está atendiendo el equipo en este momento? Si sí, el agente calla.
 * `cerrados` son los festivos y fechas cerradas de la agenda: ese día no hay
 * equipo y contesta el agente.
 */
export function atiendeElEquipo(
  horario: HorarioAgente,
  ahora: Date,
  timezone: string,
  cerrados: ReadonlySet<string> = new Set()
): boolean {
  if (!horario.enabled) return false;
  const r = relojEn(ahora, timezone);
  if (cerrados.has(r.fecha)) return false;
  if (!horario.dias.includes(r.dia)) return false;
  return r.hora >= horario.desde && r.hora < horario.hasta;
}
