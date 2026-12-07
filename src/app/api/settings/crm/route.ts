import { eq } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { ajustesCrm, guardarAjustesCrm } from "@/server/crm-ajustes";
import { ultimosSeguimientos } from "@/server/seguimiento/runner";

export const dynamic = "force-dynamic";

/** 071 — Reparto de leads nuevos y seguimiento automático. */
export const GET = withAuth(async (session) => {
  if (!canConfigure(session.role)) return apiError(403, "forbidden", "Solo quien administra ve estos ajustes");
  const org = session.organizationId;
  const db = getDb();
  const [ajustes, equipo, plantillas, ultimos] = await Promise.all([
    ajustesCrm(org),
    db
      .select({ userId: schema.member.userId, name: schema.user.name })
      .from(schema.member)
      .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
      .where(scoped(schema.member.organizationId, org)),
    db
      .select({ id: schema.template.id, name: schema.template.name, body: schema.template.body, hidden: schema.template.hidden })
      .from(schema.template)
      .where(scoped(schema.template.organizationId, org, eq(schema.template.status, "approved"))),
    ultimosSeguimientos(org),
  ]);
  return Response.json({
    ajustes,
    equipo,
    plantillas: plantillas.filter((p) => !p.hidden),
    ultimos: ultimos.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() })),
  });
});

const responsableSchema = z.discriminatedUnion("modo", [
  z.object({ modo: z.literal("nadie") }),
  z.object({ modo: z.literal("fijo"), userId: z.string().min(1) }),
  z.object({ modo: z.literal("rotacion"), userIds: z.array(z.string().min(1)).min(1).max(50) }),
]);

const seguimientoSchema = z.object({
  enabled: z.boolean(),
  pasos: z
    .array(z.object({ dias: z.number().int().min(1).max(60), templateId: z.string().min(1) }))
    .max(3),
  archivarDias: z.number().int().min(0).max(120),
  /** 077 — Secuencia por etapa. */
  porEtapa: z
    .array(
      z.object({
        stageId: z.string().min(1),
        pasos: z
          .array(z.object({ dias: z.number().int().min(1).max(60), templateId: z.string().min(1) }))
          .max(3),
        finalDias: z.number().int().min(0).max(120),
        final: z.enum(["archivar", "perdido", "nada"]),
      })
    )
    .max(30)
    .optional(),
  incluirAtendidos: z.boolean().optional(),
});

const putSchema = z.object({
  responsable: responsableSchema.optional(),
  seguimiento: seguimientoSchema.optional(),
  /** 072 */
  prospeccion: seguimientoSchema.optional(),
  /** 073 — valor por defecto al entrar a Demo agendada (centavos); null = sin valor. */
  valorDemoCents: z.number().int().min(0).max(1_000_000_000_00).nullable().optional(),
  /** 080 — enlace de registro personal por lead. */
  registro: z
    .object({ url: z.string().url().max(300).nullable(), codigo: z.string().max(60).nullable() })
    .optional(),
  /** 078 — filtro de leads fuera de perfil. */
  filtroPerfil: z.object({ modo: z.enum(["apagado", "marcar", "automatico"]) }).optional(),
  /** 077 — recordatorio automático antes de la demo. */
  recordatorio: z
    .object({
      enabled: z.boolean(),
      minutos: z.number().int().min(5).max(240),
      plantilla: z.string().min(1).nullable(),
    })
    .optional(),
  /** 090 — horario del equipo: el agente calla mientras atiende una persona. */
  horarioAgente: z
    .object({
      enabled: z.boolean(),
      dias: z.array(z.number().int().min(0).max(6)).max(7),
      desde: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      hasta: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    })
    .refine((h) => h.desde < h.hasta, { message: "La hora de inicio va antes que la de fin" })
    .optional(),
  /** 091 — el agente pide el correo antes de reservar. */
  exigirCorreoAlAgendar: z.boolean().optional(),
  /** 094 — no marcar leído los mensajes del cliente (sin visto). */
  ocultarVisto: z.boolean().optional(),
  /** 073 — recuperación de quien no asistió a la demo. */
  noAsistio: z
    .object({
      enabled: z.boolean(),
      minutos: z.number().int().min(1).max(240),
      plantilla1: z.string().min(1).nullable(),
      dias2: z.number().int().min(1).max(14),
      plantilla2: z.string().min(1).nullable(),
    })
    .optional(),
});

export const PUT = withAuth(async (session, req: Request) => {
  if (!canConfigure(session.role)) return apiError(403, "forbidden", "Solo quien administra cambia estos ajustes");
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  const ajustes = await guardarAjustesCrm(session.organizationId, body.data);
  return Response.json({ ok: true, ajustes });
});
