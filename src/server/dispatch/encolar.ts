import { and, eq, isNotNull } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { encolarDespacho } from "@/server/dispatch/outbox";
import { iniciarWorker, programarTanda } from "@/server/dispatch/worker";
import { diasCerrados } from "@/lib/festivos";
import { atiendeElEquipo, relojEn } from "@/lib/horario-agente";
import { getSettings } from "@/server/agenda/settings";
import { ajustesCrm } from "@/server/crm-ajustes";
import { agenteSigueACargo } from "@/server/bot/handoff";

/**
 * 021 — El enganche de la ingesta: un mensaje entrante real ya está en la
 * bandeja y hay un cerebro configurado, así que su turno se ENCOLA.
 *
 * 036 — Desde que el CRM no trae agente, este es el único camino por el que
 * alguien contesta, y el interruptor de la pantalla Agente
 * (`agent_profile.enabled`) decide si se toma: apagado, la conversación
 * queda en la bandeja para una persona.
 *
 * Nunca lanza. Corre al final de la ingesta, dentro del `after()` del webhook:
 * una excepción aquí no puede costarle a ese payload los mensajes que vengan
 * detrás. Lo que no se encoló sigue en la bandeja.
 */
export async function despacharAlCerebro(
  conversationId: string,
  organizationId: string,
  messageId: string
): Promise<void> {
  try {
    const [conv] = await getDb()
      .select({
        aiEnabled: schema.conversation.aiEnabled,
        handoffAt: schema.conversation.handoffAt,
        handoffReason: schema.conversation.handoffReason,
        isTest: schema.conversation.isTest,
      })
      .from(schema.conversation)
      .where(
        and(
          eq(schema.conversation.id, conversationId),
          eq(schema.conversation.organizationId, organizationId)
        )
      )
      .limit(1);
    if (!conv) return;

    // Pausada por una persona o traspasada por el agente: no se despacha. Es
    // la misma bandera que respeta `/api/bot/messages`, y aquí la respeta
    // cualquier cerebro sin tener que acordarse. El Laboratorio no pasa por la
    // ingesta, pero una conversación de prueba no sale del CRM por ningún
    // camino.
    if (conv.isTest) return;
    // 100 — Un chat que el agente soltó por error vuelve a él cuando el cliente
    // escribe fuera del horario del equipo: no hay persona que lo atienda.
    if (conv.handoffAt && agenteSigueACargo(conv.handoffReason, await enHorarioDelEquipo(organizationId))) {
      await getDb()
        .update(schema.conversation)
        .set({ aiEnabled: true, handoffAt: null, handoffReason: null, updatedAt: new Date() })
        .where(
          and(
            eq(schema.conversation.id, conversationId),
            eq(schema.conversation.organizationId, organizationId),
            eq(schema.conversation.handoffReason, "error")
          )
        );
      conv.aiEnabled = true;
      conv.handoffAt = null;
    }
    if (!conv.aiEnabled || conv.handoffAt) return;

    const [perfil] = await getDb()
      .select({ enabled: schema.agentProfile.enabled })
      .from(schema.agentProfile)
      .where(eq(schema.agentProfile.organizationId, organizationId))
      .limit(1);
    if (!perfil?.enabled) return;

    // 090 — En horario del equipo contesta una persona: el mensaje queda en la
    // bandeja («Por contestar») y el agente no lo toma.
    // 095 — Solo si el chat tiene una persona a cargo. Sin dueño, nadie lo
    // miraba: el agente callaba «porque le toca al equipo» y el equipo no
    // contestaba «porque no es de nadie».
    if ((await enHorarioDelEquipo(organizationId)) && (await tieneDuenoHumano(organizationId, conversationId))) return;

    // 025 — El despacho anota qué entrante lo provoca: es lo que le debe al
    // cerebro, aunque después la conversación tenga una respuesta.
    const { notBefore } = await encolarDespacho({
      organizationId,
      conversationId,
      messageIds: [messageId],
    });
    iniciarWorker();
    // Que despierte justo cuando la ventana venza, no en su siguiente barrido.
    programarTanda(notBefore);
  } catch (err) {
    console.error("[despacho] no se pudo encolar el turno:", err);
  }
}

/** 095 — ¿El lead de esta conversación tiene una persona responsable? */
export async function tieneDuenoHumano(organizationId: string, conversationId: string): Promise<boolean> {
  const filas = await getDb()
    .select({ dueno: schema.lead.assignedUserId })
    .from(schema.lead)
    .innerJoin(schema.conversation, eq(schema.conversation.contactId, schema.lead.contactId))
    .where(
      and(
        eq(schema.lead.organizationId, organizationId),
        eq(schema.conversation.organizationId, organizationId),
        eq(schema.conversation.id, conversationId),
        isNotNull(schema.lead.assignedUserId)
      )
    )
    .limit(1);
  return filas.length > 0;
}

/**
 * 090 — ¿Le toca a una persona contestar ahora? Festivos y fechas cerradas de
 * la agenda cuentan como fuera de horario: ese día contesta el agente.
 */
export async function enHorarioDelEquipo(organizationId: string, ahora = new Date()): Promise<boolean> {
  const { horarioAgente } = await ajustesCrm(organizationId);
  if (!horarioAgente.enabled) return false;
  const agenda = await getSettings(organizationId);
  const hoy = relojEn(ahora, agenda.timezone).fecha;
  const cerrados = diasCerrados(hoy, hoy, { pais: agenda.holidayCountry, cerradas: agenda.closedDates });
  return atiendeElEquipo(horarioAgente, ahora, agenda.timezone, cerrados);
}
