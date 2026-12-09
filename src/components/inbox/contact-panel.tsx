"use client";

import { HANDOFF_LABELS } from "@/lib/eventos-hilo";
import { MOTIVO_PERFIL_LABEL, type MotivoPerfil } from "@/lib/perfil";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Archive,
  BadgeCheck,
  ArchiveRestore,
  Cable,
  Check,
  ChevronRight,
  Inbox,
  Power,
  Trash2,
  UserRound,
  UserX, Hourglass, Ban } from "lucide-react";
import {
  externalAnswerLabel,
  externalAnswering,
  externalDown,
  type BrainStatusDto,
} from "@/lib/brain-status";
import type {
  AnuncioDto,
  ConversationDto,
  FichaDto,
  FichaValue,
  StageDto,
} from "@/lib/types";
import { LOSS_REASON_LABEL, type LossReason } from "@/lib/types";
import { cn, formatPhone } from "@/lib/utils";
import { AnuncioOrigen } from "@/components/anuncio-origen";
import { ContactAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SelectNativo } from "@/components/ui/select-nativo";
import { Textarea } from "@/components/ui/textarea";
import { FichaPanel } from "@/components/ficha-panel";
import { DeleteConversationDialog } from "./delete-conversation-dialog";
import { aplicarLote, nombreCorto, useEquipo } from "@/lib/equipo";
import { esEtapaActivado, esEtapaPorDecidir, estadoDeChat, etapasVisibles } from "@/lib/filtros-bandeja";
import { formatMoneyCents } from "@/lib/money";
import { ActivarDialog } from "./activar-dialog";
import { EstadoChip } from "./estado-chip";


export function ContactPanel({
  conversation,
  refreshKey = 0,
  onPatchConversation,
  onDeleteConversation,
  onClose,
  onListaCambiada,
}: {
  conversation: ConversationDto;
  /** Aumenta con cada evento SSE relevante: dispara un refetch en vivo. */
  refreshKey?: number;
  onPatchConversation: (patch: {
    aiEnabled?: boolean;
    reactivate?: boolean;
  }) => Promise<void>;
  /** 026 — Ausente = quien mira no puede eliminar: no se le ofrece. */
  onDeleteConversation?: (alsoContact: boolean) => Promise<string | null>;
  onClose: () => void;
  /** 067 — Tras asignar o archivar: la Bandeja recarga su lista. */
  onListaCambiada?: () => void;
}) {
  const equipo = useEquipo();
  const [errorLote, setErrorLote] = useState<string | null>(null);
  const [aplicando, setAplicando] = useState(false);

  async function lote(accion: Parameters<typeof aplicarLote>[1]) {
    setAplicando(true);
    setErrorLote(null);
    const err = await aplicarLote([conversation.id], accion);
    setAplicando(false);
    if (err) setErrorLote(err);
    onListaCambiada?.();
  }

  // 092 — Bloquear: ni agente, ni plantillas automáticas, ni Bandeja.
  const [bloqueadoEn, setBloqueadoEn] = useState<string | null>(conversation.contact.blockedAt ?? null);
  useEffect(() => setBloqueadoEn(conversation.contact.blockedAt ?? null), [conversation.contact.blockedAt]);
  async function cambiarBloqueo(bloquear: boolean) {
    if (
      bloquear &&
      !window.confirm(
        `¿Bloquear a ${conversation.contact.name}? El agente no le contesta, no recibe plantillas automáticas y sus mensajes no vuelven a la Bandeja. Puedes desbloquearlo cuando quieras.`
      )
    ) {
      return;
    }
    setAplicando(true);
    setErrorLote(null);
    const res = await fetch(`/api/contacts/${conversation.contact.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ blocked: bloquear }),
    }).catch(() => null);
    setAplicando(false);
    if (!res?.ok) {
      setErrorLote(bloquear ? "No se pudo bloquear. Intenta de nuevo." : "No se pudo desbloquear. Intenta de nuevo.");
      return;
    }
    const data = (await res.json()) as { contact?: { blockedAt?: string | null } };
    setBloqueadoEn(data.contact?.blockedAt ?? null);
    onListaCambiada?.();
  }
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [notes, setNotes] = useState("");
  const [ficha, setFicha] = useState<FichaDto>({});
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [stages, setStages] = useState<StageDto[]>([]);
  const [perdiendo, setPerdiendo] = useState<string | null>(null);
  const [currentStageId, setCurrentStageId] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  // 076 — Monto del trato y diálogo de «Marcar activado».
  const [leadMonto, setLeadMonto] = useState<{ cents: number | null; currency: string }>({
    cents: null,
    currency: "COP",
  });
  const [activando, setActivando] = useState(false);
  // 080 — Enlace de registro personal del lead y aviso de «copiado».
  const [enlace, setEnlace] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [avisoActivado, setAvisoActivado] = useState<string | null>(null);
  // 018: de qué anuncio llegó; null si escribió por su cuenta.
  const [anuncio, setAnuncio] = useState<AnuncioDto | null>(null);
  // Quién responde: el agente conectado (036: el CRM no trae uno), conectado
  // pero apagado, o nadie (bandeja manual). Sin esto, el toggle diría
  // «Respondiendo» cuando no contesta nadie.
  const [brain, setBrain] = useState<BrainStatusDto | null>(null);

  const contactId = conversation.contact.id;

  // Hasta donde se sabe, contesta: el CRM le despacha (agente conectado e
  // interruptor encendido) y, si hay /health, está en línea.
  const externalActive = brain ? externalAnswering(brain) : false;
  // El control es la FUENTE DE VERDAD de la conversación: el agente conectado
  // (por despacho o por /api/bot/*) respeta este flag, así que el toggle opera
  // siempre — `externalActive` solo matiza el texto.
  const aiActive = conversation.aiEnabled && !conversation.handoffAt;

  // Aparte del resto: consultar el /health del cerebro externo puede tardar
  // hasta 2 s, y eso no debe demorar la etapa ni la ficha.
  const loadBrain = useCallback(async () => {
    const b = await fetch("/api/agent/brain-status")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (b) setBrain(b);
  }, []);

  // Carga inicial (incluye notas): se re-ejecuta al cambiar de contacto.
  const refetch = useCallback(async () => {
    void loadBrain();
    const [detail, stagesRes] = await Promise.all([
      fetch(`/api/contacts/${contactId}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/pipeline/stages").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (detail) {
      setNotes(detail.contact?.notes ?? "");
      setFicha(detail.contact?.ficha ?? {});
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
      setLeadMonto({ cents: detail.lead?.amountCents ?? null, currency: detail.lead?.currency ?? "COP" });
      setEnlace(detail.lead?.enlaceRegistro ?? null);
      setAnuncio(detail.anuncio ?? null);
    }
    if (stagesRes) setStages(stagesRes.stages);
    setNotesLoaded(true);
  }, [contactId, loadBrain]);

  // Refetch en vivo (etapa/lead + quién responde) SIN tocar las notas, para
  // no pisar lo que el operador esté escribiendo. Lo dispara el SSE.
  const refreshLive = useCallback(async () => {
    void loadBrain();
    const detail = await fetch(`/api/contacts/${contactId}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (detail) {
      // La ficha SÍ se refresca en vivo: el agente la va llenando mientras la
      // conversación ocurre, y verla aparecer sola es justo para lo que sirve.
      // No pisa una edición a medias — el borrador vive dentro del panel.
      setFicha(detail.contact?.ficha ?? {});
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
      setLeadMonto({ cents: detail.lead?.amountCents ?? null, currency: detail.lead?.currency ?? "COP" });
      setEnlace(detail.lead?.enlaceRegistro ?? null);
      // La imagen del creativo se copia después de que entra el mensaje: este
      // refetch en vivo es lo que la hace aparecer sin recargar.
      setAnuncio(detail.anuncio ?? null);
      setBloqueadoEn(detail.contact?.blockedAt ?? null);
    }
  }, [contactId, loadBrain]);

  useEffect(() => {
    setNotesLoaded(false);
    // Al cambiar de contacto no puede asomarse el anuncio del anterior.
    setAnuncio(null);
    void refetch();
  }, [refetch]);

  useEffect(() => {
    if (!notesLoaded) return; // la carga inicial ya trae el estado fresco
    void refreshLive();
  }, [refreshKey, notesLoaded, refreshLive]);

  async function moveToStage(stageId: string, lossReason?: LossReason) {
    if (!leadId || stageId === currentStageId) return;
    // 095 — Perdido pide el motivo (el servidor no lo deja pasar sin él).
    if (stages.find((s) => s.id === stageId)?.kind === "lost" && !lossReason) {
      setPerdiendo(stageId);
      return;
    }
    setPerdiendo(null);
    // 076 — Activado pide el monto: sin él no hay comisión que calcular.
    if (esEtapaActivado(stages.find((s) => s.id === stageId)?.name ?? null)) {
      setActivando(true);
      return;
    }
    setCurrentStageId(stageId); // optimista
    await fetch(`/api/pipeline/leads/${leadId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ stageId, position: 0, ...(lossReason ? { lossReason } : {}) }),
    }).catch(() => null);
    void refreshLive();
  }

  /** Manda SOLO lo que cambió: el servidor hace merge (ver `server/bot/ficha`). */
  async function saveFicha(patch: Record<string, FichaValue | null>) {
    setFicha((prev) => {
      const next = { ...prev };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null) delete next[k];
        else next[k] = v;
      }
      return next; // optimista: el refetch de abajo confirma
    });
    await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ficha: patch }),
    }).catch(() => null);
    void refreshLive();
  }

  async function saveNotes() {
    setSavingNotes(true);
    await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ notes }),
    }).catch(() => null);
    setSavingNotes(false);
  }


  return (
    <div className="flex h-full flex-col">
      {/* Por debajo de xl el panel flota (bg-popover, ver InboxClient): su
          cabecera va del mismo tono para no dejar una franja más oscura. */}
      <header className="sticky top-0 flex items-center justify-between border-b bg-background px-4 py-3 max-xl:bg-popover">
        <h3 className="kicker text-text-2">Detalles</h3>
        <button
          onClick={onClose}
          aria-label="Ocultar panel"
          className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* Contacto */}
        <section className="border-b p-4">
          <div className="flex items-center gap-3">
            <ContactAvatar
              name={conversation.contact.name}
              seed={conversation.contact.id}
              size="md"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight">
                {conversation.contact.name}
              </p>
              <p className="text-xs text-text-3">
                {formatPhone(conversation.contact.phone)}
              </p>
              <EstadoChip estado={estadoDeChat(conversation, new Date())} className="mt-1.5" />
            </div>
          </div>

          {/* 093 — La etapa, arriba y en un selector: antes era una lista de 15
              pasos a media página. Las de prospección solo salen para prospectos. */}
          {stages.length > 0 && leadId && (
            <label className="mt-3 block">
              <span className="kicker mb-1 block text-text-3">Etapa</span>
              <SelectNativo
                tamano="sm"
                value={currentStageId ?? ""}
                onChange={(e) => void moveToStage(e.target.value)}
                aria-label="Etapa del lead"
              >
                {etapasVisibles(stages, currentStageId, Boolean(conversation.prospecto)).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </SelectNativo>
            </label>
          )}
          {perdiendo && (
            <div className="mt-2 space-y-1.5 rounded-md border border-border-strong bg-subtle p-2.5">
              <p className="text-[12px] font-semibold">¿Por qué se perdió?</p>
              <div className="flex flex-wrap gap-1">
                {(["precio", "sin_presupuesto", "nunca_contesto", "eligio_otro", "no_es_perfil", "otro"] as LossReason[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => void moveToStage(perdiendo, r)}
                    className="rounded-full border border-border-strong bg-card px-2 py-0.5 text-[11.5px] font-semibold text-text-2 hover:text-foreground"
                  >
                    {LOSS_REASON_LABEL[r]}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setPerdiendo(null)} className="text-[11.5px] text-text-3 hover:underline">
                Cancelar
              </button>
            </div>
          )}

          {conversation.handoffAt && (
            <div className="mt-3 rounded-md border border-warning-soft bg-warning-tint p-3">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-warning-text">
                <UserRound className="h-4 w-4" strokeWidth={1.7} /> Atención humana
              </p>
              <p className="mt-1 text-xs text-warning-text opacity-80">
                {HANDOFF_LABELS[conversation.handoffReason ?? ""] ??
                  "La IA está en pausa en esta conversación."}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2 w-full"
                onClick={() => void onPatchConversation({ reactivate: true })}
              >
                Reactivar IA
              </Button>
            </div>
          )}

          <div className="mt-3 rounded-md border bg-subtle px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">IA en esta conversación</p>
                <p className="text-[11px] text-text-3">
                  {conversation.handoffAt
                    ? "En pausa · atención humana"
                    : !conversation.aiEnabled
                      ? "En pausa"
                      : externalActive
                        ? "Respondiendo"
                        : "Activada"}
                </p>
              </div>
              <Switch
                size="sm"
                checked={aiActive}
                label="IA en esta conversación"
                onCheckedChange={() => {
                  void onPatchConversation({
                    aiEnabled: !conversation.aiEnabled,
                  });
                }}
              />
            </div>

            {brain && externalActive ? (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-text-3">
                <Cable className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                {externalAnswerLabel(brain)}
              </p>
            ) : brain && brain.dispatch.active && externalDown(brain) ? (
              <div className="mt-2.5 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-2.5">
                <Cable
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text"
                  strokeWidth={1.7}
                />
                <p className="text-[11px] leading-relaxed text-warning-text">
                  Tu agente no está en línea: nadie contesta en automático hasta
                  que vuelva.
                  <Link
                    href="/agent"
                    className="ml-1 whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                  >
                    Ver en Agente →
                  </Link>
                </p>
              </div>
            ) : brain && brain.dispatch.active ? (
              <div className="mt-2.5 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-2.5">
                <Power
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text"
                  strokeWidth={1.7}
                />
                <p className="text-[11px] leading-relaxed text-warning-text">
                  Tu agente está conectado pero apagado: contestas tú.
                  <Link
                    href="/agent"
                    className="ml-1 whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                  >
                    Encenderlo →
                  </Link>
                </p>
              </div>
            ) : brain ? (
              <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-text-3">
                <Inbox className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                <span>
                  Bandeja manual: sin agente conectado, contestas tú.{" "}
                  <Link
                    href="/agent"
                    className="whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                  >
                    Ver en Agente →
                  </Link>
                </span>
              </p>
            ) : null}
          </div>

        </section>

        {/* Ficha: lo que se SABE del lead. 093: va justo después del contacto, antes de Notas —lo que alguien
            OPINA— porque es lo que se consulta a mitad de una conversación. */}
        <FichaPanel ficha={ficha} onSave={saveFicha} />

        {/* 078 — El filtro cree que no es cliente: decide con un clic. */}
        {conversation.perfil?.estado === "sospecha" && !conversation.archivedAt && (
          <section className="border-b bg-warning-tint p-4">
            <p className="text-[13px] font-semibold text-warning-text">¿Fuera de perfil?</p>
            <p className="mt-0.5 text-[12px] text-text-2">
              {conversation.perfil.motivo && MOTIVO_PERFIL_LABEL[conversation.perfil.motivo as MotivoPerfil]
                ? `${MOTIVO_PERFIL_LABEL[conversation.perfil.motivo as MotivoPerfil]}, según sus primeros mensajes.`
                : "Sus primeros mensajes no parecen de alguien que busque un software contable."}
            </p>
            <div className="mt-2.5 flex gap-2">
              <Button
                size="sm"
                variant="outline"
                className="flex-1 text-danger-text hover:text-danger-text"
                disabled={aplicando}
                onClick={() => void lote({ accion: "no_es_perfil" })}
              >
                <UserX className="h-4 w-4" strokeWidth={1.7} />
                No es perfil
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="flex-1"
                disabled={aplicando}
                onClick={async () => {
                  await fetch(`/api/contacts/${conversation.contact.id}/perfil`, { method: "POST" }).catch(() => null);
                  onListaCambiada?.();
                }}
              >
                <Check className="h-4 w-4" strokeWidth={1.7} />
                Sí es perfil
              </Button>
            </div>
          </section>
        )}

        {/* 067 — Quién lleva este lead (demostración, cierre, seguimiento) y
            archivarlo cuando ya no hay nada que hacer en la Bandeja. */}
        <section className="border-b p-4">
          <p className="kicker mb-2">Responsable</p>
          {conversation.assignee ? (
            <p className="mb-2 flex items-center gap-1.5 text-[13px]">
              <UserRound className="h-3.5 w-3.5 shrink-0 text-brand-text" strokeWidth={1.8} />
              <span>
                <span className="font-semibold">{nombreCorto(conversation.assignee.name)}</span>{" "}
                hace el seguimiento
              </span>
            </p>
          ) : (
            <p className="mb-2 text-[12px] text-text-3">Nadie lo tiene a cargo todavía.</p>
          )}
          {conversation.leadId ? (
            <SelectNativo
              aria-label="Responsable del lead"
              disabled={aplicando || equipo === null}
              value={conversation.assignee?.id ?? ""}
              onChange={(e) => void lote({ accion: "asignar", userId: e.target.value || null })}
            >
              <option value="">Sin responsable</option>
              {(equipo ?? []).map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </SelectNativo>
          ) : (
            <p className="text-[12px] text-text-3">Este contacto aún no tiene lead.</p>
          )}
          <div className="mt-2.5 flex gap-2">
            <Button
              size="sm"
              variant="outline"
              className="flex-1"
              disabled={aplicando}
              onClick={() => void lote({ accion: "archivar", archivado: !conversation.archivedAt })}
            >
              {conversation.archivedAt ? (
                <>
                  <ArchiveRestore className="h-4 w-4" strokeWidth={1.7} />
                  Sacar de archivadas
                </>
              ) : (
                <>
                  <Archive className="h-4 w-4" strokeWidth={1.7} />
                  Archivar
                </>
              )}
            </Button>
            {/* 077 — Préstamos, empleo y demás: Perdido «No era el perfil» y archivado. */}
            {!conversation.archivedAt && conversation.leadId ? (
              <Button
                size="sm"
                variant="outline"
                className="flex-1 text-danger-text hover:text-danger-text"
                disabled={aplicando}
                title="Lo pasa a Perdido con el motivo «No era el perfil» y archiva el chat"
                onClick={() => void lote({ accion: "no_es_perfil" })}
              >
                <UserX className="h-4 w-4" strokeWidth={1.7} />
                No es perfil
              </Button>
            ) : null}
          </div>
          {conversation.archivedAt && !bloqueadoEn && (
            <p className="mt-1.5 text-[11px] text-text-3">
              Archivada: no sale en la Bandeja. Si escribe de nuevo, vuelve sola.
            </p>
          )}
          <Button
            size="sm"
            variant="outline"
            className={cn("mt-2 w-full", !bloqueadoEn && "text-danger-text hover:text-danger-text")}
            disabled={aplicando}
            onClick={() => void cambiarBloqueo(!bloqueadoEn)}
          >
            <Ban className="h-4 w-4" strokeWidth={1.7} />
            {bloqueadoEn ? "Desbloquear" : "Bloquear contacto"}
          </Button>
          {bloqueadoEn && (
            <p className="mt-1.5 text-[11px] text-danger-text">
              Bloqueado: el agente no le contesta, no recibe plantillas automáticas y si escribe no vuelve a la Bandeja.
            </p>
          )}
          {errorLote && <p className="mt-1.5 text-[11px] text-destructive">{errorLote}</p>}
        </section>

        {/* 076 — Activado y monto desde el chat, sin ir al pipeline */}
        {leadId && (
          <section className="border-b p-4">
            <p className="kicker mb-2">Venta</p>
            {esEtapaActivado(stages.find((s) => s.id === currentStageId)?.name ?? null) ? (
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-[13px] font-semibold text-success-text">
                  <BadgeCheck className="h-4 w-4" strokeWidth={1.8} />
                  Activo
                  {leadMonto.cents !== null && (
                    <span className="font-normal text-text-2">
                      · {formatMoneyCents(leadMonto.cents, leadMonto.currency)}
                    </span>
                  )}
                </p>
                <Button size="sm" variant="ghost" onClick={() => setActivando(true)}>
                  Editar monto
                </Button>
              </div>
            ) : (
              <div className="flex gap-2">
                {/* 084 — Ya vio la demo: falta su decisión. Un clic desde el chat. */}
                {(() => {
                  const porDecidir = stages.find((s) => esEtapaPorDecidir(s.name));
                  if (!porDecidir) return null;
                  const ya = porDecidir.id === currentStageId;
                  return (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      disabled={ya}
                      onClick={() => void moveToStage(porDecidir.id)}
                      title="Ya tuvo la demo: hay que recontactarlo para saber si se activa"
                    >
                      <Hourglass className="h-4 w-4" strokeWidth={1.8} />
                      {ya ? "Por decidir" : "Pasar a Por decidir"}
                    </Button>
                  );
                })()}
                <Button size="sm" className="flex-1" onClick={() => setActivando(true)}>
                  <BadgeCheck className="h-4 w-4" strokeWidth={1.8} />
                  Marcar activado
                </Button>
              </div>
            )}
            {avisoActivado && <p className="mt-2 text-xs text-success-text">{avisoActivado}</p>}
            {enlace && (
              <div className="mt-3 space-y-1">
                <p className="text-[11px] text-text-3">
                  Su enlace de registro: si se registra con este, pasa solo a Registrado y luego a Activado con el
                  pago real.
                </p>
                <div className="flex gap-2">
                  <Input value={enlace} readOnly className="h-8 text-[11px]" onFocus={(e) => e.target.select()} />
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(enlace).catch(() => {});
                      setCopiado(true);
                      setTimeout(() => setCopiado(false), 1500);
                    }}
                  >
                    {copiado ? "Copiado" : "Copiar"}
                  </Button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* 093 — De qué anuncio llegó: contexto, abajo; la fila de la Bandeja ya no lo repite. */}
        {anuncio && (
          <section className="border-b p-4">
            <AnuncioOrigen anuncio={anuncio} />
          </section>
        )}

        {/* Notas */}
        <section className={cn("p-4", onDeleteConversation && "border-b")}>
          <p className="kicker mb-2">Notas del contacto</p>
          <Textarea
            rows={5}
            placeholder="Lo fijo del cliente: dirección, cómo prefiere pagar… (lo de esta conversación va en Nota interna)"
            value={notes}
            disabled={!notesLoaded}
            onChange={(e) => setNotes(e.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            disabled={savingNotes || !notesLoaded}
            onClick={() => void saveNotes()}
          >
            {savingNotes ? "Guardando…" : "Guardar notas del contacto"}
          </Button>
        </section>

        {/* 026 — Al fondo y sin color de alarma: está a la mano de quien la
            busca, no en el camino de quien solo vino a leer la ficha. */}
        {onDeleteConversation && (
          <section className="p-4">
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="flex items-center gap-1.5 rounded text-[13px] text-text-3 transition-colors hover:text-danger-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              Eliminar conversación…
            </button>
          </section>
        )}
      </div>

      {activando && leadId && (
        <ActivarDialog
          leadId={leadId}
          nombre={conversation.contact.name}
          currency={leadMonto.currency}
          montoInicialCents={leadMonto.cents}
          onCancel={() => setActivando(false)}
          onSaved={(mensaje) => {
            setActivando(false);
            setAvisoActivado(mensaje);
            void refreshLive();
            onListaCambiada?.();
          }}
        />
      )}

      {confirmingDelete && onDeleteConversation && (
        <DeleteConversationDialog
          contactName={conversation.contact.name}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={onDeleteConversation}
        />
      )}
    </div>
  );
}

