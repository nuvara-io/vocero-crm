import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import {
  bucketsDelPeriodo,
  mediana,
  rate,
  resumirTurnos,
  type ActividadBlockDto,
  type PersonaActividadDto,
  type TurnoDto,
} from "@/lib/analytics";
import type { ResolvedPeriod } from "./period";

/**
 * 099 — Qué pasa en el CRM: cuántos mensajes entran y salen, a qué hora
 * escriben los clientes, cuánto tarda el equipo en contestar y cómo va cada
 * responsable. Sin el Laboratorio (`is_test`).
 *
 * El mensaje no guarda quién lo mandó: «por persona» es por el RESPONSABLE del
 * lead (`lead.assigned_user_id`), que es a quien le toca contestar.
 */
export async function actividadBlock(organizationId: string, period: ResolvedPeriod): Promise<ActividadBlockDto> {
  const { start, end, timezone: tz } = period;
  const porMes = period.dto.granularity === "month";
  const formato = porMes ? "YYYY-MM" : "YYYY-MM-DD";
  const db = getDb();
  // postgres-js no serializa Date en SQL crudo: van como texto UTC, igual que
  // se guardan las columnas `timestamp` sin zona.
  const utc = (d: Date) => sql`${d.toISOString().replace("T", " ").replace("Z", "")}::timestamp`;
  const desde = utc(start);
  const hasta = utc(end);

  const [serie, horas, turnos, demos, ventas, miembros] = await Promise.all([
    db.execute<{ bucket: string; direction: string; origin: string; n: number }>(sql`
      select to_char(m."created_at" at time zone 'UTC' at time zone ${tz}, ${formato}) as bucket,
             m."direction", m."origin", count(*)::int as n
      from "message" m
      join "conversation" c on c."id" = m."conversation_id" and c."is_test" = false
      where m."organization_id" = ${organizationId} and m."created_at" >= ${desde} and m."created_at" < ${hasta}
      group by 1, 2, 3`),
    db.execute<{ hora: number; n: number }>(sql`
      select extract(hour from m."created_at" at time zone 'UTC' at time zone ${tz})::int as hora, count(*)::int as n
      from "message" m
      join "conversation" c on c."id" = m."conversation_id" and c."is_test" = false
      where m."organization_id" = ${organizationId} and m."direction" = 'in'
        and m."created_at" >= ${desde} and m."created_at" < ${hasta}
      group by 1`),
    // Un turno = el primer entrante después de un saliente (o el primero de la
    // conversación). Se mide el primer saliente que no es plantilla.
    db.execute<{ user_id: string | null; seg: number | null; origin: string | null }>(sql`
      select l."assigned_user_id" as user_id,
             extract(epoch from (r."created_at" - m."created_at"))::int as seg,
             r."origin"
      from "message" m
      join "conversation" c on c."id" = m."conversation_id" and c."is_test" = false
      left join lateral (
        select p."direction" from "message" p
        where p."organization_id" = m."organization_id" and p."conversation_id" = m."conversation_id"
          and p."created_at" < m."created_at"
        order by p."created_at" desc limit 1
      ) prev on true
      left join lateral (
        select o."created_at", o."origin" from "message" o
        where o."organization_id" = m."organization_id" and o."conversation_id" = m."conversation_id"
          and o."direction" = 'out' and o."origin" <> 'template' and o."created_at" > m."created_at"
        order by o."created_at" asc limit 1
      ) r on true
      left join lateral (
        select ld."assigned_user_id" from "lead" ld
        where ld."organization_id" = c."organization_id" and ld."contact_id" = c."contact_id"
        order by ld."created_at" desc limit 1
      ) l on true
      where m."organization_id" = ${organizationId} and m."direction" = 'in'
        and m."created_at" >= ${desde} and m."created_at" < ${hasta}
        and (prev."direction" is null or prev."direction" = 'out')`),
    db.execute<{ user_id: string | null; n: number }>(sql`
      select l."assigned_user_id" as user_id, count(*)::int as n
      from "booking" b
      left join "lead" l on l."id" = b."lead_id"
      where b."organization_id" = ${organizationId} and b."kind" = 'session'
        and b."created_at" >= ${desde} and b."created_at" < ${hasta}
      group by 1`),
    db.execute<{ user_id: string | null; n: number; cents: number }>(sql`
      select s."attributed_user_id" as user_id, count(*)::int as n, coalesce(sum(s."amount_cents"), 0)::bigint as cents
      from "sale" s
      where s."organization_id" = ${organizationId} and s."status" = 'confirmada' and s."voided_at" is null
        and s."paid_at" >= ${desde} and s."paid_at" < ${hasta}
      group by 1`),
    db.execute<{ user_id: string; name: string }>(sql`
      select mb."user_id", u."name" from "member" mb join "user" u on u."id" = mb."user_id"
      where mb."organization_id" = ${organizationId}`),
  ]);

  let recibidos = 0;
  let enviadosEquipo = 0;
  let enviadosAgente = 0;
  let plantillas = 0;
  const porCubeta = new Map<string, { recibidos: number; enviados: number }>();
  for (const r of serie) {
    const b = porCubeta.get(r.bucket) ?? { recibidos: 0, enviados: 0 };
    if (r.direction === "in") {
      recibidos += r.n;
      b.recibidos += r.n;
    } else if (r.origin === "ai") enviadosAgente += r.n;
    else if (r.origin === "template") plantillas += r.n;
    else {
      enviadosEquipo += r.n;
      b.enviados += r.n;
    }
    porCubeta.set(r.bucket, b);
  }

  const porHora = Array.from({ length: 24 }, () => 0);
  for (const h of horas) if (h.hora >= 0 && h.hora < 24) porHora[h.hora] = h.n;

  const lista: TurnoDto[] = turnos.map((t) => ({
    userId: t.user_id,
    respuestaSeg: t.seg,
    quien: t.origin === null ? null : t.origin === "ai" ? "agente" : "equipo",
  }));
  const { total, porPersona } = resumirTurnos(lista);

  const nombres = new Map(miembros.map((m) => [m.user_id, m.name]));
  const demosDe = new Map(demos.map((d) => [d.user_id, d.n]));
  const ventasDe = new Map(ventas.map((v) => [v.user_id, { n: v.n, cents: Number(v.cents) }]));
  const ids = new Set<string | null>([...porPersona.keys(), ...demosDe.keys(), ...ventasDe.keys()]);
  const personas: PersonaActividadDto[] = [...ids]
    .filter((id) => id === null || nombres.has(id))
    .map((id) => {
      const t = porPersona.get(id);
      return {
        userId: id,
        name: id === null ? "Sin responsable" : (nombres.get(id) ?? "—"),
        turnos: t?.turnos ?? 0,
        respondidosEquipo: t?.equipo ?? 0,
        respondidosAgente: t?.agente ?? 0,
        sinRespuesta: t?.sin ?? 0,
        medianaEquipoSeg: t ? mediana(t.tiempos) : null,
        demos: demosDe.get(id) ?? 0,
        ventas: ventasDe.get(id)?.n ?? 0,
        ventasCents: ventasDe.get(id)?.cents ?? 0,
      };
    })
    // Sin responsable al final; el resto, por quien más clientes atendió.
    .sort((a, b) => Number(a.userId === null) - Number(b.userId === null) || b.turnos - a.turnos);

  return {
    period: period.dto,
    recibidos,
    enviadosEquipo,
    enviadosAgente,
    plantillas,
    turnos: total.turnos,
    sinRespuesta: total.sin,
    medianaEquipoSeg: mediana(total.tiempos),
    enUnaHora: rate(total.tiempos.filter((s) => s <= 3600).length, total.tiempos.length),
    series: bucketsDelPeriodo(period.dto).map((bucket) => ({
      bucket,
      ...(porCubeta.get(bucket) ?? { recibidos: 0, enviados: 0 }),
    })),
    porHora,
    personas,
    empty: recibidos === 0 && enviadosEquipo === 0 && enviadosAgente === 0,
  };
}
