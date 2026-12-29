import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { apiError, parseBody } from "@/lib/api";
import { requireBotKey, resolveInstanceOrg } from "@/server/bot/auth";
import { publish } from "@/server/events/bus";
import { agenteSigueACargo, toHandoffReason } from "@/server/bot/handoff";
import { anotarParaElRegreso, cierreDelEquipo } from "@/server/agenda/cierre";
import { enHorarioDelEquipo } from "@/server/dispatch/encolar";

export const dynamic = "force-dynamic";

const NOTA_CIERRE: Record<string, string> = {
  cliente: "Pidió hablar con una persona durante el descanso del equipo.",
  modelo: "El agente dejó este chat para una persona durante el descanso del equipo.",
  error: "El agente tuvo un problema en este chat durante el descanso del equipo: revisa si quedó algo sin contestar.",
  ventana: "Quedó un mensaje sin entregar durante el descanso del equipo.",
};

const bodySchema = z.object({
  conversationId: z.string().min(1),
  /**
   * Texto libre a propósito: el catálogo se aplica después, con fallback
   * (ver `server/bot/handoff`). Un motivo raro no puede costar el handoff.
   */
  reason: z.string().optional(),
});

/**
 * Handoff pedido por el cerebro externo: pausa la IA y deja la conversación
 * para un humano. Idempotente — solo escribe en la transición, así que
 * reintentar no pisa la hora ni el motivo original.
 *
 * Es la misma pausa que el toggle de la bandeja, y publica el mismo evento,
 * así que la app lo ve en vivo sin refrescar.
 */
export async function POST(req: Request) {
  const denied = requireBotKey(req);
  if (denied) return denied;

  const organizationId = await resolveInstanceOrg();
  if (!organizationId) {
    return apiError(409, "no_org", "La instancia aún no tiene organización");
  }

  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const rows = await db
    .select({
      id: schema.conversation.id,
      handoffAt: schema.conversation.handoffAt,
    })
    .from(schema.conversation)
    .where(
      and(
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.id, body.data.conversationId)
      )
    )
    .limit(1);
  const conv = rows[0];
  if (!conv) return apiError(404, "not_found", "Conversación no encontrada");

  const reason = toHandoffReason(body.data.reason);
  // 101 — En un cierre no hay equipo por varios días: el agente sigue a cargo y
  // el chat queda anotado para el regreso. La hostilidad sí lo retira.
  const cierre = conv.handoffAt || reason === "hostilidad" ? null : await cierreDelEquipo(organizationId).catch(() => null);
  if (cierre) {
    await anotarParaElRegreso(organizationId, conv.id, NOTA_CIERRE[reason] ?? NOTA_CIERRE.modelo!, cierre);
    return Response.json({ ok: true, agenteSigue: true });
  }
  // 100 — Fuera de horario no hay persona que lo tome: el agente sigue a cargo.
  if (!conv.handoffAt && agenteSigueACargo(reason, await enHorarioDelEquipo(organizationId))) {
    console.warn(`[handoff] ${conv.id}: traspaso por error fuera de horario — el agente sigue a cargo`);
    return Response.json({ ok: true, agenteSigue: true });
  }

  if (!conv.handoffAt) {
    await db
      .update(schema.conversation)
      .set({
        aiEnabled: false,
        handoffAt: new Date(),
        handoffReason: reason,
        updatedAt: new Date(),
      })
      .where(eq(schema.conversation.id, conv.id));
    publish(organizationId, {
      type: "conversation.updated",
      data: { conversation: { id: conv.id } },
    });
  }
  return Response.json({ ok: true });
}
