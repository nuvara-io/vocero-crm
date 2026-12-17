"use client";

import { useState } from "react";
import type { ActividadBlockDto } from "@/lib/analytics";
import { formatMoneyCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { formatSegundos } from "./bot-section";
import { Section, Subhead } from "./section";
import { RateCard, StatCard } from "./stat-card";
import { TimeBars } from "./time-bars";

const entero = (n: number) => n.toLocaleString("es-CO");

/**
 * 099 — Qué pasa en el CRM: el volumen de mensajes, a qué hora escriben los
 * clientes, cuánto tarda el equipo en contestar y cómo va cada responsable.
 */
export function ActividadSection({
  data,
  loading,
  error,
  currency,
}: {
  data: ActividadBlockDto | null;
  loading: boolean;
  error: string | null;
  currency: string;
}) {
  return (
    <Section
      id="actividad"
      title="Actividad del equipo"
      hint="Mensajes que entran y salen, cuándo escriben los clientes y cuánto se tarda cada responsable en contestar."
      loading={loading}
      error={error}
      hasData={!!data}
      empty={!!data?.empty}
      emptyText="No hubo mensajes en este periodo."
    >
      {data && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
            <StatCard label="Mensajes recibidos" value={entero(data.recibidos)} />
            <StatCard
              label="Enviados por el equipo"
              value={entero(data.enviadosEquipo)}
              hint={`más ${entero(data.enviadosAgente)} del agente y ${entero(data.plantillas)} plantillas`}
            />
            <StatCard
              label="Tiempo de respuesta"
              value={data.medianaEquipoSeg === null ? "—" : formatSegundos(data.medianaEquipoSeg)}
              hint="mediana del equipo, cuando el cliente escribe"
            />
            <RateCard label="Contestados en menos de 1 h" rate={data.enUnaHora} unit="respuestas del equipo" />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <TimeBars
              title="Mensajes recibidos"
              points={data.series.map((p) => ({ bucket: p.bucket, value: p.recibidos }))}
              format={entero}
              unit="mensajes"
            />
            <TimeBars
              title="Enviados por el equipo"
              points={data.series.map((p) => ({ bucket: p.bucket, value: p.enviados }))}
              format={entero}
              unit="mensajes"
            />
          </div>

          <div>
            <Subhead>A qué hora escriben los clientes</Subhead>
            <PorHora valores={data.porHora} />
          </div>

          <div>
            <Subhead>Por responsable</Subhead>
            {data.turnos > 0 && (
              <p className="mb-2 text-xs text-text-3">
                {entero(data.turnos)} veces escribió un cliente
                {data.sinRespuesta > 0 ? ` · ${entero(data.sinRespuesta)} siguen sin respuesta` : ""}
              </p>
            )}
            <TablaPersonas personas={data.personas} currency={currency} />
          </div>
        </div>
      )}
    </Section>
  );
}

function PorHora({ valores }: { valores: number[] }) {
  const [activo, setActivo] = useState<number | null>(null);
  const max = Math.max(0, ...valores);
  if (max === 0) return <p className="py-2 text-sm text-text-3">Sin mensajes de clientes en el periodo.</p>;
  const pico = valores.indexOf(max);
  return (
    <figure>
      <div className="flex h-28 items-end gap-[3px]" role="img" aria-label={`Más mensajes a las ${pico}:00`}>
        {valores.map((v, h) => (
          <div
            key={h}
            className="flex h-full flex-1 flex-col justify-end"
            onMouseEnter={() => setActivo(h)}
            onMouseLeave={() => setActivo(null)}
          >
            <div
              className={cn("rounded-t-[3px] bg-brand transition-opacity", activo !== null && activo !== h && "opacity-50")}
              style={{ height: `${v === 0 ? 0 : Math.max(3, (v / max) * 100)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="relative mt-1 h-4 text-[11px] text-text-3" aria-hidden>
        {[0, 6, 12, 18].map((h) => (
          <span key={h} className="absolute" style={{ left: `${(h / 24) * 100}%` }}>
            {h} h
          </span>
        ))}
      </div>
      <figcaption className="mt-1 text-xs text-text-3">
        {activo !== null
          ? `${activo}:00 – ${activo}:59 · ${entero(valores[activo]!)} mensajes`
          : `La hora con más mensajes es ${pico}:00 (${entero(max)}).`}
      </figcaption>
    </figure>
  );
}

function TablaPersonas({ personas, currency }: { personas: ActividadBlockDto["personas"]; currency: string }) {
  if (personas.length === 0) return <p className="py-2 text-sm text-text-3">Sin movimiento en el periodo.</p>;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-subtle text-left text-xs text-text-3">
          <tr>
            <th className="px-3 py-2 font-medium">Responsable</th>
            <th className="px-3 py-2 text-right font-medium">Escribieron</th>
            <th className="px-3 py-2 text-right font-medium">Contestó el equipo</th>
            <th className="px-3 py-2 text-right font-medium">Contestó el agente</th>
            <th className="px-3 py-2 text-right font-medium">Sin respuesta</th>
            <th className="px-3 py-2 text-right font-medium">Tiempo de respuesta</th>
            <th className="px-3 py-2 text-right font-medium">Demos agendadas</th>
            <th className="px-3 py-2 text-right font-medium">Ventas</th>
          </tr>
        </thead>
        <tbody>
          {personas.map((p) => (
            <tr key={p.userId ?? "sin"} className="border-t">
              <td className={cn("px-3 py-2", p.userId === null && "text-text-3")}>{p.name}</td>
              <td className="px-3 py-2 text-right tabular-nums">{entero(p.turnos)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{entero(p.respondidosEquipo)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{entero(p.respondidosAgente)}</td>
              <td className={cn("px-3 py-2 text-right tabular-nums", p.sinRespuesta > 0 && "text-warning-text")}>
                {entero(p.sinRespuesta)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">
                {p.medianaEquipoSeg === null ? "—" : formatSegundos(p.medianaEquipoSeg)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{entero(p.demos)}</td>
              <td className="px-3 py-2 text-right tabular-nums">
                {p.ventas === 0 ? "0" : `${p.ventas} · ${formatMoneyCents(p.ventasCents, currency) ?? ""}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
