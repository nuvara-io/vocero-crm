import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { confirmadoresDe, guardarConfirmadores, guardarIvaBps, ivaBpsDe } from "@/server/comisiones/ajustes";
import { comisionesDisabledResponse, comisionesEnabled } from "@/server/comisiones/flag";

export const dynamic = "force-dynamic";

/** 069 — El IVA incluido en los pagos (la comisión va sobre el neto). */
export const GET = withAuth(async (session) => {
  if (!comisionesEnabled()) return comisionesDisabledResponse();
  const [ivaBps, confirmadores] = await Promise.all([
    ivaBpsDe(session.organizationId),
    canConfigure(session.role) ? confirmadoresDe(session.organizationId) : Promise.resolve([]),
  ]);
  return Response.json({ ivaBps, confirmadores });
});

const bodySchema = z
  .object({
    ivaBps: z.number().int().min(0).max(5_000).optional(),
    /** 099 — userId de quienes confirman ventas manuales sin ser admin. */
    confirmadores: z.array(z.string().min(1)).max(50).optional(),
  })
  .refine((b) => b.ivaBps !== undefined || b.confirmadores !== undefined, { message: "Nada que guardar" });

export const PUT = withAuth(async (session, req: Request) => {
  if (!comisionesEnabled()) return comisionesDisabledResponse();
  if (!canConfigure(session.role)) return apiError(403, "forbidden", "Solo quien administra cambia estos ajustes");
  const body = await parseBody(req, bodySchema);
  if (!body.ok) return body.response;
  const org = session.organizationId;
  if (body.data.confirmadores !== undefined) {
    const miembros = await getDb()
      .select({ userId: schema.member.userId })
      .from(schema.member)
      .where(scoped(schema.member.organizationId, org));
    const delEquipo = new Set(miembros.map((m) => m.userId));
    if (body.data.confirmadores.some((u) => !delEquipo.has(u))) {
      return apiError(422, "no_member", "Esa persona no es del equipo");
    }
    await guardarConfirmadores(org, session.userId, body.data.confirmadores);
  }
  if (body.data.ivaBps !== undefined) await guardarIvaBps(org, session.userId, body.data.ivaBps);
  return Response.json({ ok: true });
});
