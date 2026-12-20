/**
 * Motivos por los que un cerebro externo devuelve la conversación a un humano.
 *
 * El catálogo es cerrado, pero se aplica con FALLBACK, nunca rechazando: un
 * motivo fuera de lista no puede costar el handoff. Un 422 aquí dejaría al bot
 * hablándole a alguien que acaba de pedir una persona — el peor final posible
 * de esa ruta. Del otro lado hay un LLM: tarde o temprano manda "porque se
 * enojó" en vez de "hostilidad".
 */

export const HANDOFF_REASONS = [
  "cliente",
  "modelo",
  "error",
  "ventana",
  "hostilidad",
] as const;

export type HandoffReason = (typeof HANDOFF_REASONS)[number];

export function toHandoffReason(raw: string | undefined | null): HandoffReason {
  const v = raw?.trim().toLowerCase() ?? "";
  return (HANDOFF_REASONS as readonly string[]).includes(v)
    ? (v as HandoffReason)
    : "modelo";
}

/**
 * 100 — Fuera del horario del equipo no hay a quién pasarle el chat: un
 * traspaso por `error` (el agente falló al reservar, el modelo no contestó…)
 * no apaga la IA. El agente sigue a cargo y vuelve a intentarlo con el
 * siguiente mensaje del cliente. En horario del equipo, el traspaso es el de
 * siempre: lo toma una persona.
 */
export function agenteSigueACargo(reason: string | null | undefined, enHorarioDelEquipo: boolean): boolean {
  return reason === "error" && !enHorarioDelEquipo;
}
