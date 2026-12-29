import { and, eq, gte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { diaEnPalabras, fechaDeRegreso, respuestaAudioEnCierre } from "@/lib/cierre";
import { diasCerrados } from "@/lib/festivos";
import { relojEn } from "@/lib/horario-agente";
import { addDaysISO, zonedWallClockToUtc } from "@/lib/time/slots";
import { getSettings } from "@/server/agenda/settings";
import { ajustesCrm } from "@/server/crm-ajustes";
import { publish } from "@/server/events/bus";
import { sendText } from "@/server/inbox/send";

/** 101 — El cierre en curso: qué día vuelve el equipo y desde qué instante. */
export type Cierre = { regreso: string; desde: Date };

export async function cierreDelEquipo(organizationId: string, ahora = new Date()): Promise<Cierre | null> {
  const [{ horarioAgente }, agenda] = await Promise.all([ajustesCrm(organizationId), getSettings(organizationId)]);
  const hoy = relojEn(ahora, agenda.timezone).fecha;
  const cerrados = diasCerrados(hoy, addDaysISO(hoy, 120), {
    pais: agenda.holidayCountry,
    cerradas: agenda.closedDates,
  });
  const regreso = fechaDeRegreso(horarioAgente, ahora, agenda.timezone, cerrados);
  if (!regreso) return null;
  const desde = zonedWallClockToUtc(regreso, horarioAgente.desde, agenda.timezone);
  return desde ? { regreso, desde } : null;
}

/**
 * Deja el chat anotado para el regreso sin apagar el agente: una nota interna
 * y el siguiente paso «Escribirle» ese día, que lo trae a «Te toca».
 */
export async function anotarParaElRegreso(
  organizationId: string,
  conversationId: string,
  texto: string,
  cierre: Cierre
): Promise<void> {
  const db = getDb();
  const deEsta = and(
    eq(schema.conversationNote.organizationId, organizationId),
    eq(schema.conversationNote.conversationId, conversationId),
    eq(schema.conversationNote.texto, texto),
    gte(schema.conversationNote.createdAt, new Date(Date.now() - 24 * 3_600_000))
  );
  const [ya] = await db.select({ id: schema.conversationNote.id }).from(schema.conversationNote).where(deEsta).limit(1);
  if (!ya) {
    await db.insert(schema.conversationNote).values({
      id: newId("conversationNote"),
      organizationId,
      conversationId,
      authorUserId: null,
      texto,
    });
  }
  await db
    .update(schema.conversation)
    .set({ snoozedUntil: cierre.desde, nextStep: "escribir", updatedAt: new Date() })
    .where(and(eq(schema.conversation.organizationId, organizationId), eq(schema.conversation.id, conversationId)));
  publish(organizationId, { type: "conversation.updated", data: { conversation: { id: conversationId } } });
}

const REPETIR_AUDIO_MS = 10 * 60_000;

/**
 * Un audio durante el cierre: el agente pide que lo escriban y el chat queda
 * anotado para que el equipo lo oiga al volver. Devuelve false si no le toca
 * al agente (chat con una persona, agente apagado) o si no se pudo enviar: el
 * audio sigue entonces el camino de siempre.
 */
export async function contestarAudioEnCierre(
  organizationId: string,
  conversationId: string,
  cierre: Cierre
): Promise<boolean> {
  const db = getDb();
  const [conv] = await db
    .select({
      aiEnabled: schema.conversation.aiEnabled,
      handoffAt: schema.conversation.handoffAt,
      isTest: schema.conversation.isTest,
      agente: schema.agentProfile.enabled,
    })
    .from(schema.conversation)
    .leftJoin(schema.agentProfile, eq(schema.agentProfile.organizationId, schema.conversation.organizationId))
    .where(and(eq(schema.conversation.organizationId, organizationId), eq(schema.conversation.id, conversationId)))
    .limit(1);
  if (!conv || !conv.aiEnabled || conv.handoffAt || conv.isTest || !conv.agente) return false;

  const text = respuestaAudioEnCierre(cierre.regreso);
  // Varios audios seguidos se contestan una sola vez.
  const [reciente] = await db
    .select({ id: schema.message.id })
    .from(schema.message)
    .where(
      and(
        eq(schema.message.organizationId, organizationId),
        eq(schema.message.conversationId, conversationId),
        eq(schema.message.direction, "out"),
        eq(schema.message.text, text),
        gte(schema.message.createdAt, new Date(Date.now() - REPETIR_AUDIO_MS))
      )
    )
    .limit(1);
  try {
    if (!reciente) await sendText({ conversationId, organizationId, text, aiGenerated: true });
  } catch (err) {
    console.warn("[cierre] no se pudo contestar el audio:", err instanceof Error ? err.message : err);
    return false;
  }
  await anotarParaElRegreso(
    organizationId,
    conversationId,
    `Mandó un audio durante el descanso. Escúchalo desde el ${diaEnPalabras(cierre.regreso)}.`,
    cierre
  ).catch((err) => console.warn("[cierre] no se pudo anotar el audio:", err));
  return true;
}
