import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { pauseConversations } from "@/server/contacts-import";

/**
 * 092 — Bloquear a un contacto: spam, groserías, gente que no es cliente y
 * sigue escribiendo.
 *
 * Bloqueado:
 * - el agente no le contesta (pausa del contacto y de sus conversaciones);
 * - no recibe plantillas automáticas: entra a la lista de supresión con el
 *   motivo «bloqueado», que ya respetan seguimiento, envíos y prospección;
 * - sus envíos programados pendientes se cancelan;
 * - sale de la Bandeja (archivado) y, si escribe, el mensaje se guarda pero
 *   no lo devuelve a la Bandeja (ver la ingesta).
 *
 * Desbloquear deshace todo eso, salvo una baja que él mismo pidió.
 */
export const MOTIVO_BLOQUEO = "bloqueado";

export async function bloquearContacto(
  organizationId: string,
  contactId: string,
  bloquear: boolean
): Promise<typeof schema.contact.$inferSelect | null> {
  const db = getDb();
  const [actual] = await db
    .select()
    .from(schema.contact)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
    .limit(1);
  if (!actual) return null;

  const ahora = new Date();
  const set: Partial<typeof schema.contact.$inferInsert> = { updatedAt: ahora };
  if (bloquear) {
    set.blockedAt = actual.blockedAt ?? ahora;
    set.aiPaused = true;
    set.archivedAt = actual.archivedAt ?? ahora;
    if (!actual.doNotContactAt) {
      set.doNotContactAt = ahora;
      set.doNotContactReason = MOTIVO_BLOQUEO;
    }
  } else {
    set.blockedAt = null;
    set.aiPaused = false;
    set.archivedAt = null;
    if (actual.doNotContactReason === MOTIVO_BLOQUEO) {
      set.doNotContactAt = null;
      set.doNotContactReason = null;
    }
  }

  const [actualizado] = await db
    .update(schema.contact)
    .set(set)
    .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, contactId)))
    .returning();

  await pauseConversations(organizationId, [contactId], bloquear);

  if (bloquear) {
    const conversaciones = await db
      .select({ id: schema.conversation.id })
      .from(schema.conversation)
      .where(
        and(
          eq(schema.conversation.organizationId, organizationId),
          eq(schema.conversation.contactId, contactId)
        )
      );
    const ids = conversaciones.map((c) => c.id);
    if (ids.length > 0) {
      await db
        .update(schema.conversation)
        .set({ unreadCount: 0, updatedAt: ahora })
        .where(
          and(
            eq(schema.conversation.organizationId, organizationId),
            inArray(schema.conversation.id, ids)
          )
        );
      await db
        .update(schema.scheduledSend)
        .set({ status: "cancelado", error: "Contacto bloqueado", updatedAt: ahora })
        .where(
          and(
            eq(schema.scheduledSend.organizationId, organizationId),
            inArray(schema.scheduledSend.conversationId, ids),
            eq(schema.scheduledSend.status, "pendiente")
          )
        );
    }
  }

  return actualizado ?? null;
}
