/**
 * 095 — El siguiente paso de un chat: qué hay que hacer y cuándo. Mientras
 * no llega la fecha, el chat está pospuesto; ese día vuelve a «Te toca» con
 * el paso como motivo. Si el cliente escribe antes, el paso se descarta.
 */
export const PASOS = ["escribir", "llamar", "oferta", "reagendar", "esperar"] as const;
export type Paso = (typeof PASOS)[number];

export const PASO_TEXTO: Record<Paso, string> = {
  escribir: "Escribirle",
  llamar: "Llamar",
  oferta: "Enviar la oferta",
  reagendar: "Reagendar la demo",
  esperar: "Volver a mirar",
};

export function esPaso(v: unknown): v is Paso {
  return typeof v === "string" && (PASOS as readonly string[]).includes(v);
}
