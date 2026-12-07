/**
 * 094 — ¿El cliente mandó un audio (nota de voz o archivo de audio)? El agente
 * no lo oye: ese mensaje lo contesta una persona.
 */
export function esAudioEntrante(
  type: string,
  media?: { kind?: string | null; mimeType?: string | null } | null
): boolean {
  if (type === "audio" || type === "voice") return true;
  if (media?.kind === "audio") return true;
  return Boolean(media?.mimeType?.toLowerCase().startsWith("audio/"));
}
