/**
 * 093 — Un mensaje que cierra y no pide respuesta: «ok», «gracias», «listo»,
 * un 👍. Con eso de último, el chat no va a «Contestar ahora».
 *
 * Conservadora a propósito: solo frases cortas que son SOLO cortesía. «Gracias,
 * ¿y cuánto cuesta?» sí pide respuesta y no entra.
 */
const PALABRAS = new Set([
  "ok", "oka", "okay", "okey", "okis", "vale", "listo", "lista", "perfecto", "perfecta", "excelente",
  "genial", "bueno", "buena", "dale", "entendido", "entiendo", "claro", "gracias", "graciass", "mil",
  "muchas", "muchisimas", "muy", "amable", "igualmente", "tambien", "a", "ti", "usted", "ustedes",
  "bien", "si", "sí", "super", "súper", "chevere", "chévere", "de", "acuerdo", "nada", "con", "gusto",
  "buenas", "buenos", "tardes", "noches", "dias", "días", "hola", "feliz", "dia", "día", "bendiciones",
  "saludos", "quedo", "atenta", "atento", "pendiente", "jaja", "jajaja", "jeje", "ah", "oh", "ya",
]);

export function esCortesia(texto: string | null | undefined): boolean {
  if (!texto) return false;
  const limpio = texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}‍️]/gu, " ")
    .replace(/[.,;:!¡¿?…()"'*~-]/g, " ")
    .trim();
  if (!limpio) return /\p{Extended_Pictographic}/u.test(texto); // solo emojis (👍🙏)
  if (limpio.length > 40 || texto.includes("?")) return false;
  const palabras = limpio.split(/\s+/);
  return palabras.length <= 6 && palabras.every((p) => PALABRAS.has(p));
}

/**
 * 097 — Lo último fue un audio o un video sin texto: alguien tiene que oírlo o
 * verlo y contestar. Marcarlo «no requiere respuesta» no lo saca de «Te toca».
 */
export function esAudioOVideo(preview: string | null | undefined): boolean {
  const t = (preview ?? "").trim().toLowerCase();
  return t === "audio" || t === "voice" || t === "video";
}

/** 093/097 — Ya se marcó como atendido lo último que escribió (salvo audio o video). */
export function marcadoAtendido(c: {
  attendedAt?: string | null;
  lastInboundAt?: string | null;
  preview?: string | null;
}): boolean {
  if (esAudioOVideo(c.preview)) return false;
  return Boolean(c.attendedAt && c.lastInboundAt && Date.parse(c.lastInboundAt) <= Date.parse(c.attendedAt));
}
