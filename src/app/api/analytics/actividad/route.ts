import { apiError, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import { actividadBlock } from "@/server/analytics/actividad";
import { PeriodError, periodFromRequest } from "@/server/analytics/period";

export const dynamic = "force-dynamic";

/** 099 — Actividad del equipo: mensajes, horas, tiempos de respuesta y por persona. */
export const GET = withAuth(async (session, req: Request) => {
  try {
    const period = await periodFromRequest(session.organizationId, new URL(req.url));
    const bloque = await actividadBlock(session.organizationId, period);
    // Quien administra ve a todo el equipo; un miembro, solo su fila.
    if (!canConfigure(session.role)) {
      bloque.personas = bloque.personas.filter((p) => p.userId === session.userId);
    }
    return Response.json(bloque);
  } catch (err) {
    if (err instanceof PeriodError) {
      return apiError(422, "invalid_period", err.message);
    }
    throw err;
  }
});
