/**
 * 090 — El correo que el cliente escribió en el chat, para invitarlo al evento
 * de la demo. Recibe los textos del más reciente al más viejo y devuelve el
 * primer correo válido (el último que dio).
 */
const CORREO = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

export function ultimoCorreo(textosRecientesPrimero: readonly (string | null | undefined)[]): string | null {
  for (const t of textosRecientesPrimero) {
    if (!t) continue;
    const hallados = t.match(CORREO);
    if (hallados?.length) return hallados[hallados.length - 1]!.toLowerCase();
  }
  return null;
}
