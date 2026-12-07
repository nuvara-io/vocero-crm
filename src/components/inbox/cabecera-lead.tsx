"use client";

import { useEffect, useState } from "react";
import { CalendarClock, Bot, UserCheck, UserX, ListTodo } from "lucide-react";
import type { ConversationDto } from "@/lib/types";
import { textoAuto } from "@/lib/bandeja-hoy";
import { PASO_LABEL, estaVencido } from "@/lib/seguimiento-demo";
import { nombreCorto } from "@/lib/equipo";
import { cn } from "@/lib/utils";
import { addDaysISO, dayIsoInTz } from "@/lib/time/slots";

type Envio = { cuando: string; accion: string; estado: string; plantilla: { nombre: string } | null };

/**
 * 093 — Debajo del nombre, lo que hay que saber del lead sin abrir el panel:
 * en qué etapa va, quién lo lleva y qué sigue (la demo, marcarla, lo que
 * quedó por hacer o lo próximo que mandará el seguimiento automático).
 */
export function CabeceraLead({
  conversation,
  timezone,
  onCambio,
}: {
  conversation: ConversationDto;
  timezone: string | null;
  onCambio: () => void;
}) {
  const tz = timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const ahora = new Date();
  const hoy = dayIsoInTz(ahora, tz);
  const manana = addDaysISO(hoy, 1);
  const [auto, setAuto] = useState<NonNullable<ConversationDto["auto"]> | null>(null);
  const [marcando, setMarcando] = useState(false);

  useEffect(() => {
    let vivo = true;
    setAuto(null);
    void fetch(`/api/envios?dias=14&conversationId=${encodeURIComponent(conversation.id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { envios?: Envio[] } | null) => {
        if (!vivo || !d?.envios) return;
        const e = [...d.envios]
          .filter((x) => x.estado === "pendiente")
          .sort((a, b) => Date.parse(a.cuando) - Date.parse(b.cuando))[0];
        setAuto(e ? { plantilla: e.plantilla?.nombre ?? "", cuando: e.cuando, accion: e.accion } : null);
      })
      .catch(() => null);
    return () => {
      vivo = false;
    };
  }, [conversation.id, conversation.lastMessageAt]);

  async function marcar(status: "realizada" | "no_show") {
    const id = conversation.agenda?.pasada?.bookingId;
    if (!id) return;
    setMarcando(true);
    await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "status", status }),
    }).catch(() => null);
    setMarcando(false);
    onCambio();
  }

  const proxima = conversation.agenda?.proxima ?? null;
  const pasada = conversation.agenda?.pasada ?? null;
  const porHacer = conversation.agenda?.porHacer ?? null;
  const ddmm = (dia: string) => `${dia.slice(8)}/${dia.slice(5, 7)}`;

  let siguiente: { icono: typeof CalendarClock; texto: string; tono: "urgente" | "normal" | "auto" } | null = null;
  if (proxima) {
    const cuando = proxima.dia === hoy ? "hoy" : proxima.dia === manana ? "mañana" : `el ${ddmm(proxima.dia)}`;
    siguiente = { icono: CalendarClock, texto: `Demo ${cuando} ${proxima.hora}`, tono: proxima.dia === hoy ? "urgente" : "normal" };
  } else if (pasada) {
    siguiente = { icono: CalendarClock, texto: `Demo del ${ddmm(pasada.dia)} ${pasada.hora} sin marcar`, tono: "urgente" };
  } else if (porHacer) {
    const vencido = estaVencido(porHacer.fecha, hoy);
    siguiente = {
      icono: ListTodo,
      texto: `${PASO_LABEL[porHacer.paso]}${porHacer.fecha ? ` · ${ddmm(porHacer.fecha)}` : ""}${vencido ? " · vencido" : ""}`,
      tono: vencido ? "urgente" : "normal",
    };
  } else if (auto) {
    siguiente = { icono: Bot, texto: textoAuto(auto, hoy, tz), tono: "auto" };
  }

  return (
    <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-[11.5px]">
      {conversation.stageName && (
        <span className="shrink-0 rounded-full border border-border-strong bg-chip px-2 py-px font-semibold text-text-2">
          {conversation.stageName}
        </span>
      )}
      <span className="shrink-0 text-text-3">
        {conversation.assignee ? `Lo lleva ${nombreCorto(conversation.assignee.name)}` : "Sin responsable"}
      </span>
      {siguiente && (
        <span
          className={cn(
            "flex min-w-0 items-center gap-1 rounded-full px-2 py-px font-medium",
            siguiente.tono === "urgente" && "bg-danger-tint text-danger-text",
            siguiente.tono === "normal" && "bg-brand-tint text-brand-text",
            siguiente.tono === "auto" && "bg-subtle text-text-2"
          )}
        >
          <siguiente.icono className="h-3 w-3 shrink-0" strokeWidth={2} />
          <span className="truncate">{siguiente.texto}</span>
        </span>
      )}
      {pasada && !proxima && (
        <>
          <button
            type="button"
            disabled={marcando}
            onClick={() => void marcar("realizada")}
            className="flex items-center gap-1 rounded-full border border-success-soft bg-success-tint px-2 py-px font-semibold text-success-text hover:brightness-95"
          >
            <UserCheck className="h-3 w-3" strokeWidth={2} /> Asistió
          </button>
          <button
            type="button"
            disabled={marcando}
            onClick={() => void marcar("no_show")}
            className="flex items-center gap-1 rounded-full border border-danger-soft bg-danger-tint px-2 py-px font-semibold text-danger-text hover:brightness-95"
          >
            <UserX className="h-3 w-3" strokeWidth={2} /> No asistió
          </button>
        </>
      )}
    </div>
  );
}
