import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";

/**
 * 093 — Quien le escribe a mano a un lead sin responsable queda de
 * responsable. Así «Sin responsable» deja de ser casi toda la Bandeja sin que
 * nadie tenga que asignar a mano. Nunca le quita el lead a otro.
 *
 * Nunca lanza: el mensaje ya salió, esto es contexto.
 */
export async function asignarSiNoTiene(
  organizationId: string,
  conversationId: string,
  userId: string | null | undefined
): Promise<void> {
  if (!userId) return;
  try {
    await getDb()
      .update(schema.lead)
      .set({ assignedUserId: userId, updatedAt: new Date() })
      .where(
        and(
          eq(schema.lead.organizationId, organizationId),
          isNull(schema.lead.assignedUserId),
          sql`${schema.lead.contactId} = (
            select c.contact_id from conversation c
            where c.id = ${conversationId} and c.organization_id = ${organizationId}
          )`
        )
      );
  } catch (err) {
    console.warn("[autoasignar] no se asignó el lead:", err instanceof Error ? err.message : err);
  }
}
