"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { AlarmClock, CalendarClock, Check, CheckCheck, CheckSquare, ChevronDown, ChevronRight, Clock3, Hand, Inbox, ListTodo, Ban, SlidersHorizontal, Search, Sparkles, UserCheck, UserX, X } from "lucide-react";
import type { ConversationDto } from "@/lib/types";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { matchesQuery } from "@/lib/search";
import { cn } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { SelectNativo } from "@/components/ui/select-nativo";
import { EtiquetaPauta } from "@/components/anuncio-origen";
import { PAUTA_CUALQUIERA, PAUTA_SIN, PAUTA_TODAS, nombreDelFiltro, pasaPauta, pautasDe } from "@/lib/anuncios";
import { EmptyState } from "@/components/ui/empty-state";
import { emptyInboxDescription, formatTime, previewText } from "./helpers";
import { EVENTO_BORRADOR, leerBorrador } from "@/lib/borradores";
import { atajoBandeja, esCampoDeTexto, sirveEscribiendo, vecina } from "@/lib/atajos";
import { hayDialogoAbierto } from "@/components/atajos-globales";
import {
  DIAS_SEGUIMIENTO,
  diasDesde,
  enVista,
  estadoDeChat,
  etiquetaVence,
  ordenDeGrupo,
  pideSeguimiento,
  porVencer,
  VISTAS_BANDEJA,
  type VistaBandeja,
} from "@/lib/filtros-bandeja";
import { nombreCorto, useEquipo } from "@/lib/equipo";
import { LoteBar } from "./lote-bar";
import { EstadoChip } from "./estado-chip";
import { MOTIVO_PERFIL_LABEL, type MotivoPerfil } from "@/lib/perfil";
import { GRUPOS_HOY, detalleHoy, grupoHoy, textoAuto, type GrupoHoy } from "@/lib/bandeja-hoy";
import { addDaysISO, dayIsoInTz, zonedWallClockToUtc } from "@/lib/time/slots";
import { SECCIONES, avisoEmbudo, clasificar, espera, opcionesPosponer, ordenTeToca, razon, type PestanaTrabajo } from "@/lib/te-toca";
import { esAudioOVideo } from "@/lib/cortesia";
import { PASOS, PASO_TEXTO, type Paso } from "@/lib/siguiente-paso";
import { timeInTz } from "@/lib/time/slots";
import { useSession } from "@/lib/auth/client";

/**
 * Foco por teclado de chips y selector: el anillo de `ui/button`, acento
 * sólido separado del control (el elegido ya ES del color del acento y un
 * anillo pegado se fundiría con él). El suave de los campos
 * (`ring-brand-soft`) queda a ~1.3:1 del fondo: aquí no hay borde que cambie
 * de color para compensarlo, y se veía menos que el del navegador.
 */
const FOCO_SEPARADO =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function InboxEmptyState({
  onSeeded,
  channels,
}: {
  onSeeded: () => void;
  channels: readonly Channel[];
}) {
  const [seeding, setSeeding] = useState(false);
  const [failed, setFailed] = useState(false);

  async function seed() {
    setSeeding(true);
    const res = await fetch("/api/seed/demo", { method: "POST" }).catch(
      () => null
    );
    setSeeding(false);
    if (res?.ok) onSeeded();
    else setFailed(true);
  }

  return (
    <EmptyState
      icon={Inbox}
      className="h-full"
      title="Sin conversaciones todavía"
      description={emptyInboxDescription(channels.map((ch) => CHANNEL_LABEL[ch]))}
      action={
        !failed && (
          <Button
            size="sm"
            variant="outline"
            disabled={seeding}
            onClick={() => void seed()}
          >
            <Sparkles className="h-4 w-4" strokeWidth={1.7} />
            {seeding ? "Cargando demo…" : "Cargar datos de demostración"}
          </Button>
        )
      }
    />
  );
}

export function ConversationList({
  conversations: conversationsProp,
  timezone,
  channels,
  selectedId,
  onSelect,
  onSeeded,
  onListaCambiada,
}: {
  conversations: ConversationDto[] | null;
  /** 083 — Zona del negocio; sin ella, la del navegador. */
  timezone?: string | null;
  /** Canales encendidos en esta instancia (ADR-001). */
  channels: readonly Channel[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onSeeded: () => void;
  /** 067 — Tras una acción en lote: la Bandeja recarga su lista. */
  onListaCambiada?: () => void;
}) {
  const [query, setQuery] = useState("");
  // 052 (enmienda) — Pestañas y un botón «Filtrar» con lo demás. 067 suma
  // «Archivadas»: lo archivado no sale en las otras dos.
  // 075 — Vistas por lo que toca hacer (antes «Todas | No leídas | Archivadas»).
  // 083 — «Hoy» es la vista de entrada: lo que toca hacer, por grupos.
  // 095 — «Te toca» es la vista de entrada: lo que pide a una persona, tuyo.
  const [vista, setVista] = useState<VistaBandeja>("te_toca");
  const { data: sesion } = useSession();
  const miId = sesion?.user?.id ?? null;
  // «Te toca» muestra lo mío; quien coordina puede ver lo de todo el equipo.
  const [deTodos, setDeTodos] = useState(false);
  // 095 — «¿Qué sigue?»: el siguiente paso con fecha, en un diálogo aparte
  // (la fila puede irse de la lista apenas se marca la demo).
  const [queSigue, setQueSigue] = useState<{ c: ConversationDto; titulo: string; paso: Paso } | null>(null);
  const [reprogramando, setReprogramando] = useState<string | null>(null);
  const [menuMas, setMenuMas] = useState(false);
  const masRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuMas) return;
    const fuera = (e: MouseEvent) => {
      if (!masRef.current?.contains(e.target as Node)) setMenuMas(false);
    };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [menuMas]);
  const [plegados, setPlegados] = useState<Set<GrupoHoy>>(
    () => new Set(GRUPOS_HOY.filter((g) => g.plegado).map((g) => g.id))
  );
  const [soloNoLeidas, setSoloNoLeidas] = useState(false);
  // 067 — Responsable ("all" | "none" | userId) y días de seguimiento (0 = sin filtro).
  const [responsable, setResponsable] = useState<string>("all");
  const [diasSeguimiento, setDiasSeguimiento] = useState(0);
  const equipo = useEquipo();
  // 067 — Modo selección para las acciones en lote.
  const [seleccionando, setSeleccionando] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const ahora = new Date();
  const [soloPorVencer, setSoloPorVencer] = useState(false);
  // 087 — Filtro por pauta ("all" | "sin" | "cualquiera" | clave del anuncio).
  const [pauta, setPauta] = useState<string>(PAUTA_TODAS);
  const [menuFiltros, setMenuFiltros] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  // El menú se cierra al hacer clic fuera o con Escape.
  useEffect(() => {
    if (!menuFiltros) return;
    const fuera = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuFiltros(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuFiltros(false);
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", escape);
    };
  }, [menuFiltros]);
  const [stage, setStage] = useState<string>("all");
  // 093 — Lo próximo del seguimiento automático (y lo programado), por chat:
  // así se ve qué hace la máquina y qué le toca a una persona.
  const [autos, setAutos] = useState<Map<string, NonNullable<ConversationDto["auto"]>>>(new Map());
  const firmaLista = (conversationsProp ?? []).map((c) => c.id + (c.lastMessageAt ?? "")).join(",");
  useEffect(() => {
    let vivo = true;
    void fetch("/api/envios?dias=14")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { envios?: { conversationId: string; cuando: string; accion: string; estado: string; plantilla: { nombre: string } | null }[] } | null) => {
        if (!vivo || !d?.envios) return;
        const m = new Map<string, NonNullable<ConversationDto["auto"]>>();
        for (const e of [...d.envios].sort((a, b) => Date.parse(a.cuando) - Date.parse(b.cuando))) {
          if (e.estado !== "pendiente" || m.has(e.conversationId)) continue;
          m.set(e.conversationId, { plantilla: e.plantilla?.nombre ?? "", cuando: e.cuando, accion: e.accion });
        }
        setAutos(m);
      })
      .catch(() => null);
    return () => {
      vivo = false;
    };
  }, [firmaLista]);
  // 093 — Acciones de la fila (marcar la demo, «No requiere respuesta»).
  const [accionando, setAccionando] = useState<string | null>(null);
  async function accionFila(id: string, url: string, body: unknown) {
    setAccionando(id);
    await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    setAccionando(null);
    onListaCambiada?.();
  }
  const [inbox, setInbox] = useState<Channel | "all">("all");
  const inputRef = useRef<HTMLInputElement>(null);
  // 055 · D3 — Alt+J / Alt+K recorren la lista en el orden que se ve (con los
  // filtros puestos) y «/» lleva al buscador. Se lee lo visible por ref: el
  // oyente se pone una vez.
  const visibleRef = useRef<string[]>([]);
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const atajo = atajoBandeja(e);
      if (atajo !== "siguiente" && atajo !== "anterior" && atajo !== "buscar") return;
      if (!sirveEscribiendo(atajo) && esCampoDeTexto(e.target)) return;
      if (hayDialogoAbierto()) return;
      e.preventDefault();
      if (atajo === "buscar") {
        inputRef.current?.focus();
        return;
      }
      const id = vecina(visibleRef.current, selectedRef.current, atajo === "siguiente" ? 1 : -1);
      if (id) onSelectRef.current(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // 051 — La lista se repinta cuando un borrador aparece, cambia o se va.
  const [, setBorradores] = useState(0);
  useEffect(() => {
    const avisar = () => setBorradores((v) => v + 1);
    window.addEventListener(EVENTO_BORRADOR, avisar);
    return () => window.removeEventListener(EVENTO_BORRADOR, avisar);
  }, []);

  /**
   * Rescate de lo tecleado ANTES de que hidratara el JS. La caja se pinta en
   * el HTML del servidor, así que se puede escribir en ella mientras carga la
   * página; al montar, React la dejaba vacía y esas pulsaciones se perdían en
   * silencio (el usuario veía la lista entera "sin filtrar"). Por eso el input
   * es NO controlado: el DOM manda y aquí solo adoptamos su valor.
   */
  useEffect(() => {
    const typed = inputRef.current?.value ?? "";
    if (typed) setQuery(typed);
  }, []);

  const loading = conversationsProp === null;
  const conversations = (conversationsProp ?? []).map((c) =>
    autos.has(c.id) ? { ...c, auto: autos.get(c.id) ?? null } : c
  );
  // Solo NOMBRE y TELÉFONO, como cualquier filtro de contactos. Antes también
  // miraba el preview, y como el agente nombra al dueño en sus propios
  // mensajes, buscar ese nombre devolvía media bandeja. Encima era una
  // búsqueda de mensajes a medias: solo el último de cada hilo, no el historial.
  const searched = conversations.filter(
    (c) =>
      matchesQuery(query, {
        text: [c.contact.name],
        phone: c.contact.phone,
      }) && (stage === "all" || c.stageName === stage)
  );
  // La bandeja elegida es el filtro de AFUERA: "Todas" y "No leídas" cuentan
  // dentro de ella, no sobre la suma de los dos canales.
  const inInbox =
    inbox === "all" ? searched : searched.filter((c) => c.channel === inbox);
  const inboxCount = (ch: Channel) =>
    searched.filter((c) => c.channel === ch).length;
  // 018/087 — Las pautas de lo que está en la bandeja, con cuántos chats trae cada una.
  const { pautas, sin: sinPauta, origenes } = pautasDe(inInbox);
  // Con un anuncio u origen puntual elegido, la etiqueta de la fila sobra.
  const pautaPuntual = pauta !== PAUTA_TODAS && pauta !== PAUTA_SIN && pauta !== PAUTA_CUALQUIERA;
  // 052 — A la ventana le quedan 2 h o menos.
  const venciendo = inInbox.filter(porVencer);
  // Lo del menú «Filtrar» se aplica antes de las pestañas: «Todas» y «No
  // leídas» cuentan dentro de lo filtrado.
  const filtrado = inInbox.filter(
    (c) =>
      (!soloPorVencer || porVencer(c)) &&
      pasaPauta(c, pauta) &&
      (responsable === "all" ||
        (responsable === "none" ? c.assignee === null : c.assignee?.id === responsable)) &&
      (diasSeguimiento === 0 || pideSeguimiento(c, diasSeguimiento, ahora))
  );
  const enLaVista = (v: VistaBandeja) =>
    filtrado.filter((c) => enVista(c, v) && (!soloNoLeidas || c.unreadCount > 0));
  // 083 — «Hoy»: cada chat en su grupo; los que no tocan hoy no salen.
  const tz = timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const hoy = dayIsoInTz(ahora, tz);
  const manana = addDaysISO(hoy, 1);
  const grupoDe = new Map<string, GrupoHoy>();
  for (const c of filtrado) {
    const g = grupoHoy(c, hoy, manana, ahora);
    if (g) grupoDe.set(c.id, g);
  }
  const ordenHoy = (c: ConversationDto) => {
    const g = GRUPOS_HOY.findIndex((x) => x.id === grupoDe.get(c.id));
    // Las demos, por hora; lo demás conserva lo más reciente arriba.
    const t = grupoDe.get(c.id) === "demos" ? Date.parse(c.agenda?.proxima?.startUtc ?? "") : 0;
    return g * 1e13 + (Number.isNaN(t) ? 0 : t / 1e3);
  };
  // 095 — Cada chat en su pestaña de trabajo (te toca, sin dueño, pospuesto).
  const verDe = deTodos || !miId ? "todos" : miId;
  const trabajo = new Map<string, NonNullable<ReturnType<typeof clasificar>>>();
  for (const c of filtrado) {
    const k = clasificar(c, verDe, hoy, manana, ahora);
    if (k) trabajo.set(c.id, k);
  }
  const esTrabajo = (v: VistaBandeja): v is PestanaTrabajo =>
    v === "te_toca" || v === "sin_dueno" || v === "pospuestos";
  const enTrabajo = (v: PestanaTrabajo) =>
    enLaVista(v).filter((c) => trabajo.get(c.id)?.pestana === v);
  const ordenTrabajo = (c: ConversationDto) => {
    const k = trabajo.get(c.id)!;
    // Lo pospuesto a mano va primero, por la fecha en que vuelve.
    if (k.grupo === "pospuesto") return (Date.parse(c.snoozedUntil ?? "") || 0) - 1e13;
    if (vista === "pospuestos") return Date.parse(c.lastMessageAt ?? "") || 0;
    return ordenTeToca(c, k.grupo);
  };
  // En «Por etapa» y «Clientes» la lista va agrupada por etapa (orden estable:
  // dentro de cada etapa sigue lo más reciente arriba).
  const agrupar = vista === "etapa" || vista === "demo" || vista === "clientes";
  const enHoy = (v: VistaBandeja) =>
    v === "hoy" ? enLaVista(v).filter((c) => grupoDe.has(c.id)) : enLaVista(v);
  const lista = esTrabajo(vista)
    ? [...enTrabajo(vista)].sort((a, b) => ordenTrabajo(a) - ordenTrabajo(b))
    : vista === "hoy"
      ? [...enHoy("hoy")].sort((a, b) => ordenHoy(a) - ordenHoy(b))
      : vista === "recientes"
        ? [...enLaVista(vista)].sort(
            (a, b) => (Date.parse(b.lastMessageAt ?? "") || 0) - (Date.parse(a.lastMessageAt ?? "") || 0)
          )
      : agrupar
        ? [...enLaVista(vista)].sort((a, b) => ordenDeGrupo(a.stageName) - ordenDeGrupo(b.stageName))
        : enLaVista(vista);
  // Un grupo plegado deja su encabezado y esconde sus filas.
  const visible = vista === "hoy" ? lista.filter((c) => !plegados.has(grupoDe.get(c.id)!)) : lista;
  const seccionesVisibles = esTrabajo(vista)
    ? SECCIONES.filter((sec) => lista.some((c) => trabajo.get(c.id)?.grupo === sec.id))
    : [];
  const encabezados = vista === "hoy" ? GRUPOS_HOY.filter((g) => lista.some((c) => grupoDe.get(c.id) === g.id)) : [];
  visibleRef.current = visible.map((c) => c.id);
  function plegar(g: GrupoHoy) {
    setPlegados((prev) => {
      const next = new Set(prev);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  }
  const pestanas = VISTAS_BANDEJA.map((v) => ({
    id: v.id,
    label: v.label,
    condicional: v.condicional,
    // 096 — En «Recientes» el número son los no leídos, no todo lo abierto.
    count: esTrabajo(v.id)
      ? enTrabajo(v.id).length
      : v.id === "recientes"
        ? enLaVista(v.id).filter((c) => c.unreadCount > 0).length
        : enLaVista(v.id).length,
  }))
    // 078/095 — Las condicionales solo aparecen cuando hay algo (o están elegidas).
    .filter((p) => !p.condicional || p.count > 0 || vista === p.id);
  // 095 — Arriba solo las de trabajo; el resto (Embudo, Clientes…) en «Más».
  // 096 — «Recientes» también va arriba: quién escribió, sin buscar en el embudo.
  const arriba = (v: VistaBandeja) => esTrabajo(v) || v === "recientes";
  const primarias = pestanas.filter((p) => arriba(p.id));
  const secundarias = pestanas.filter((p) => !arriba(p.id));
  const secundariaElegida = secundarias.find((p) => p.id === vista);
  async function posponer(c: ConversationDto, dia: string | null, paso: Paso | null = null) {
    const hasta = dia ? zonedWallClockToUtc(dia, "08:00", tz)?.toISOString() ?? null : null;
    await accionFila(c.id, `/api/conversations/${c.id}`, { posponerHasta: hasta, siguientePaso: dia ? paso : null });
  }
  /** 095 — Marca la demo y, según el resultado, pregunta qué sigue. */
  async function resultadoDemo(c: ConversationDto, resultado: "realizada" | "no_show" | "cancelada") {
    const b = c.agenda?.pasada;
    if (!b) return;
    const body = resultado === "cancelada" ? { action: "cancel" } : { action: "status", status: resultado };
    await accionFila(c.id, `/api/bookings/${b.bookingId}`, body);
    if (resultado === "realizada") setQueSigue({ c, titulo: `La demo con ${c.contact.name} ya pasó. ¿Qué sigue?`, paso: "oferta" });
    if (resultado === "cancelada") setQueSigue({ c, titulo: `Se canceló la demo con ${c.contact.name}. ¿Qué sigue?`, paso: "reagendar" });
  }
  async function reprogramar(c: ConversationDto, dia: string, hora: string) {
    const b = c.agenda?.pasada;
    const inicio = zonedWallClockToUtc(dia, hora, tz);
    if (!b || !inicio) return;
    setReprogramando(null);
    await accionFila(c.id, `/api/bookings/${b.bookingId}`, { action: "reschedule", startUtc: inicio.toISOString() });
  }
  const nombreResponsable =
    responsable === "none"
      ? "Sin responsable"
      : (equipo?.find((m) => m.userId === responsable)?.name ?? "…");
  const nFiltros =
    (stage !== "all" ? 1 : 0) +
    (soloPorVencer ? 1 : 0) +
    (pauta !== PAUTA_TODAS ? 1 : 0) +
    (responsable !== "all" ? 1 : 0) +
    (diasSeguimiento > 0 ? 1 : 0) +
    (soloNoLeidas ? 1 : 0);
  function limpiarFiltros() {
    setStage("all");
    setSoloPorVencer(false);
    setPauta(PAUTA_TODAS);
    setResponsable("all");
    setDiasSeguimiento(0);
    setSoloNoLeidas(false);
  }
  // 067 — Lo seleccionado que sigue a la vista (un filtro puede esconderlo).
  const seleccionVisible = visible.filter((c) => seleccion.has(c.id));
  function alternar(id: string) {
    setSeleccion((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function salirDeSeleccion() {
    setSeleccionando(false);
    setSeleccion(new Set());
  }
  // Con un solo canal encendido no hay bandejas que distinguir: ni marca en
  // los renglones ni filtro. La pantalla queda exactamente como antes de 014.
  const multiChannel = channels.length > 1;

  // Etapas presentes en la bandeja, en el orden en que llegan del pipeline.
  const stages: string[] = [];
  for (const c of conversations) {
    if (c.stageName && !stages.includes(c.stageName)) stages.push(c.stageName);
  }

  function clearQuery() {
    if (inputRef.current) inputRef.current.value = "";
    setQuery("");
    inputRef.current?.focus();
  }

  /**
   * 083 — Una fila en dos renglones: nombre y hora; una sola etiqueta y la
   * vista previa. 087: más la pauta de origen. La etapa y la atención humana viven en el panel
   * del chat: en la lista solo va lo que dice qué hacer.
   */
  function fila(c: ConversationDto) {
    const unread = c.unreadCount > 0;
    const active = selectedId === c.id;
    const grupo = grupoDe.get(c.id) ?? null;
    const detalle =
      vista === "hoy" && grupo
        ? grupo === "automatico" && c.auto
          ? { texto: textoAuto(c.auto, hoy, tz), urgente: false }
          : detalleHoy(c, grupo, hoy, ahora)
        : null;
    // 093 — La etapa va en la fila (salvo que la etiqueta ya la diga).
    // 095 — Agrupada por etapa, el encabezado ya la dice: la fila no la repite.
    const etapaEnFila =
      !agrupar && vista !== "recientes" && c.stageName && !(detalle?.texto ?? "").startsWith(c.stageName) ? c.stageName : null;
    const estado = estadoDeChat(c, ahora);
    const dias = diasDesde(c.lastMessageAt, ahora);
    const borrador = leerBorrador("responder", c.id);
    return (
      <li key={c.id} className="group relative border-b border-border">
        <button
          onClick={() => (seleccionando ? alternar(c.id) : onSelect(c.id))}
          // 055 — Cuál está abierta, para Alt+J/K y los lectores de pantalla.
          aria-current={active ? "true" : undefined}
          aria-pressed={seleccionando ? seleccion.has(c.id) : undefined}
          className={cn(
            "flex w-full items-center gap-2.5 px-4 py-[var(--row-py)] text-left transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            active ? "bg-[var(--bg-active)]" : "hover:bg-row-hover"
          )}
        >
          {seleccionando && (
            <span
              aria-hidden
              className={cn(
                "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border-[1.5px] transition-colors",
                seleccion.has(c.id) ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card"
              )}
            >
              {seleccion.has(c.id) && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
          )}
          <span className="relative shrink-0">
            <ContactAvatar name={c.contact.name} seed={c.contact.id} size="md" />
            {c.windowOpen && (
              <span className="absolute bottom-0 right-0 h-[10px] w-[10px] rounded-full border-2 border-background bg-success" />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5">
                {multiChannel && <ChannelBadge channel={c.channel} />}
                <span className={cn("truncate text-sm", unread ? "font-semibold" : "font-medium")}>
                  {c.contact.name}
                </span>
                {c.assignee && (
                  <span
                    title={`${c.assignee.name} hace el seguimiento`}
                    className="shrink-0 rounded-full bg-brand-tint px-1.5 text-[10.5px] font-semibold text-brand-text"
                  >
                    {nombreCorto(c.assignee.name)}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "shrink-0 font-mono text-[10.5px] tracking-[0.02em]",
                  unread ? "font-semibold text-brand-ink" : "text-text-3"
                )}
              >
                {formatTime(c.lastMessageAt)}
              </span>
            </span>
            <span className="mt-0.5 flex items-center gap-1.5">
              {detalle ? (
                <span
                  className={cn(
                    "min-w-0 max-w-[14rem] shrink truncate rounded-full border px-1.5 py-px text-[10.5px] font-semibold",
                    detalle.urgente
                      ? "border-danger-soft bg-danger-tint text-danger-text"
                      : "border-border-strong bg-chip text-text-2"
                  )}
                >
                  {detalle.texto}
                </span>
              ) : vista !== "hoy" && !agrupar && vista !== "cerrados" && vista !== "recientes" ? (
                <EstadoChip
                  estado={estado}
                  detalle={estado === "recontactar" && dias !== null && dias >= 1 ? `${dias} d` : null}
                  className="shrink-0 px-1.5 py-px text-[10.5px]"
                />
              ) : null}
              {vista === "etapa" &&
                (() => {
                  const av = avisoEmbudo(c, ahora);
                  return av ? (
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-1.5 py-px text-[10.5px] font-semibold",
                        av.tono === "danger"
                          ? "border-danger-soft bg-danger-tint text-danger-text"
                          : "border-warning-soft bg-warning-tint text-warning-text"
                      )}
                    >
                      {av.texto}
                    </span>
                  ) : null;
                })()}
              {/* 093 — La etapa en vez del anuncio (casi todos traen el mismo): el anuncio vive en el panel. */}
              {etapaEnFila && (
                <span className="max-w-[7.5rem] shrink-0 truncate rounded-full bg-subtle px-1.5 py-px text-[10.5px] font-medium text-text-2">
                  {etapaEnFila}
                </span>
              )}
              {vista === "prospeccion" && !pautaPuntual && (
                <EtiquetaPauta anuncio={c.anuncio} origen={c.origen} className="max-w-[8.5rem]" />
              )}
              {porVencer(c) && (
                // 052 — Pasada la ventana, solo con plantilla: se avisa antes.
                <span data-vence title={etiquetaVence(c.windowRemainingMs)} className="shrink-0 text-warning-text">
                  <Clock3 className="h-3.5 w-3.5" strokeWidth={1.8} />
                </span>
              )}
              {c.perfil?.estado === "sospecha" && (
                <span
                  className="shrink-0 rounded-full border border-warning-soft bg-warning-tint px-1.5 py-px text-[10.5px] font-semibold text-warning-text"
                  title={
                    c.perfil.motivo && MOTIVO_PERFIL_LABEL[c.perfil.motivo as MotivoPerfil]
                      ? MOTIVO_PERFIL_LABEL[c.perfil.motivo as MotivoPerfil]
                      : "El filtro cree que no busca un software contable"
                  }
                >
                  ¿Fuera de perfil?
                </span>
              )}
              <span className={cn("min-w-0 flex-1 truncate text-[12.5px]", unread ? "font-medium text-text-2" : "text-text-3")}>
                {borrador ? (
                  <>
                    <span className="font-semibold text-brand-ink">Borrador:</span> {borrador.replace(/\s+/g, " ")}
                  </>
                ) : (
                  previewText(c.preview)
                )}
              </span>
              {unread && (
                <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[10.5px] font-semibold text-brand-fg">
                  {c.unreadCount}
                </span>
              )}
            </span>
          </span>
        </button>
        {/* 093 — Lo que se resuelve sin abrir el chat. */}
        {!seleccionando && vista === "hoy" && grupo === "resultado" && c.agenda?.pasada && (
          <div className="flex flex-wrap items-center gap-1.5 pb-2 pl-[3.6rem] pr-4">
            <span className="text-[11px] text-text-3">¿Asistió?</span>
            <button
              type="button"
              disabled={accionando === c.id}
              onClick={() => void accionFila(c.id, `/api/bookings/${c.agenda!.pasada!.bookingId}`, { action: "status", status: "realizada" })}
              className={cn("flex items-center gap-1 rounded-full border border-success-soft bg-success-tint px-2 py-0.5 text-[11px] font-semibold text-success-text hover:brightness-95", FOCO_SEPARADO)}
            >
              <UserCheck className="h-3 w-3" strokeWidth={2} /> Sí, asistió
            </button>
            <button
              type="button"
              disabled={accionando === c.id}
              onClick={() => void accionFila(c.id, `/api/bookings/${c.agenda!.pasada!.bookingId}`, { action: "status", status: "no_show" })}
              className={cn("flex items-center gap-1 rounded-full border border-danger-soft bg-danger-tint px-2 py-0.5 text-[11px] font-semibold text-danger-text hover:brightness-95", FOCO_SEPARADO)}
            >
              <UserX className="h-3 w-3" strokeWidth={2} /> No asistió
            </button>
          </div>
        )}
      </li>
    );
  }

  /**
   * 095 — La fila de las pestañas de trabajo: el nombre, cuánto espera y UNA
   * línea con lo que hay que hacer (o lo que dijo el cliente). La etapa, el
   * anuncio y el estado del agente viven en el panel del chat.
   */
  function filaTrabajo(c: ConversationDto) {
    const k = trabajo.get(c.id);
    if (!k) return null;
    const unread = c.unreadCount > 0;
    const active = selectedId === c.id;
    const r = razon(c, k.grupo, hoy, ahora, (iso) => dayIsoInTz(new Date(iso), tz), (iso) => timeInTz(iso, tz));
    const esp = k.grupo === "contestar" ? espera(c.lastInboundAt, ahora) : null;
    const borrador = leerBorrador("responder", c.id);
    const verDueno = deTodos && c.assignee;
    const enEspera = k.pestana === "pospuestos";
    return (
      <li key={c.id} className="group relative border-b border-border">
        <button
          onClick={() => (seleccionando ? alternar(c.id) : onSelect(c.id))}
          aria-current={active ? "true" : undefined}
          aria-pressed={seleccionando ? seleccion.has(c.id) : undefined}
          className={cn(
            "flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            active ? "bg-[var(--bg-active)]" : "hover:bg-row-hover"
          )}
        >
          {seleccionando && (
            <span
              aria-hidden
              className={cn(
                "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[6px] border-[1.5px] transition-colors",
                seleccion.has(c.id) ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card"
              )}
            >
              {seleccion.has(c.id) && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
          )}
          <span className="relative shrink-0">
            <ContactAvatar name={c.contact.name} seed={c.contact.id} size="md" />
            {c.windowOpen && (
              <span
                title="Ventana de 24 h abierta: puedes escribir sin plantilla"
                className="absolute bottom-0 right-0 h-[10px] w-[10px] rounded-full border-2 border-background bg-success"
              />
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              {multiChannel && <ChannelBadge channel={c.channel} />}
              <span className={cn("truncate text-[13.5px]", unread ? "font-bold" : "font-semibold", enEspera && "text-text-2")}>
                {c.contact.name}
              </span>
              {verDueno && (
                <span className="shrink-0 text-[11px] text-text-3">· {nombreCorto(c.assignee!.name)}</span>
              )}
              <span className="ml-auto flex shrink-0 items-center gap-1.5">
                {esp ? (
                  <span
                    title="Cuánto lleva esperando respuesta"
                    className={cn(
                      "rounded-full px-1.5 py-px font-mono text-[10.5px] font-semibold",
                      esp.tono === "danger"
                        ? "bg-danger-tint text-danger-text"
                        : esp.tono === "warning"
                          ? "bg-warning-tint text-warning-text"
                          : "bg-subtle text-text-2"
                    )}
                  >
                    {esp.texto}
                  </span>
                ) : (
                  <span className="font-mono text-[10.5px] text-text-3">{formatTime(c.lastMessageAt)}</span>
                )}
              </span>
            </span>
            <span className="mt-0.5 flex items-center gap-1.5">
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-[12.5px]",
                  r.urgente ? "font-medium text-danger-text" : r.cita ? "text-text-2" : "text-text-3"
                )}
              >
                {borrador ? (
                  <>
                    <span className="font-semibold text-brand-ink">Borrador:</span> {borrador.replace(/\s+/g, " ")}
                  </>
                ) : r.cita ? (
                  previewText(r.texto)
                ) : (
                  r.texto
                )}
              </span>
              {porVencer(c) && (
                <span title={etiquetaVence(c.windowRemainingMs)} className="shrink-0 text-warning-text">
                  <Clock3 className="h-3.5 w-3.5" strokeWidth={1.8} />
                </span>
              )}
              {unread && (
                <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-brand px-1.5 text-[10.5px] font-semibold text-brand-fg">
                  {c.unreadCount}
                </span>
              )}
            </span>
          </span>
        </button>
        {!seleccionando && k.grupo === "resultado" && c.agenda?.pasada && (
          <div className="flex flex-wrap items-center gap-1 pb-2.5 pl-[3.85rem] pr-4">
            <BotonFila disabled={accionando === c.id} onClick={() => void resultadoDemo(c, "realizada")} tono="success">
              <UserCheck className="h-3 w-3" strokeWidth={2} /> Asistió
            </BotonFila>
            <BotonFila disabled={accionando === c.id} onClick={() => void resultadoDemo(c, "no_show")} tono="danger"
              title="Pasa a «No asistió», sale el mensaje de reagendar (si está activo) y vuelve mañana para reagendar">
              <UserX className="h-3 w-3" strokeWidth={2} /> No asistió
            </BotonFila>
            <BotonFila disabled={accionando === c.id} aria-expanded={reprogramando === c.id}
              onClick={() => setReprogramando((v) => (v === c.id ? null : c.id))}
              title="Reprogramar: la demo se movió a otro día" aria-label="Reprogramar">
              <CalendarClock className="h-3.5 w-3.5" strokeWidth={2} />
            </BotonFila>
            <BotonFila disabled={accionando === c.id} onClick={() => void resultadoDemo(c, "cancelada")}
              title="Cancelada: no se hizo y no hay nueva fecha" aria-label="Cancelada">
              <Ban className="h-3.5 w-3.5" strokeWidth={2} />
            </BotonFila>
            {k.pestana === "sin_dueno" && miId && c.leadId && (
              <BotonFila
                className="ml-auto"
                title="Quedas de responsable: pasa a tu «Te toca»"
                disabled={accionando === c.id}
                onClick={() => void accionFila(c.id, `/api/pipeline/leads/${c.leadId}`, { assignedUserId: miId })}
                destacado
              >
                <Hand className="h-3 w-3" strokeWidth={2} /> Tomar
              </BotonFila>
            )}
            {reprogramando === c.id && (
              <form
                className="mt-1 flex w-full items-center gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void reprogramar(c, String(f.get("dia")), String(f.get("hora")));
                }}
              >
                <input name="dia" type="date" required defaultValue={manana} min={hoy}
                  className="h-7 rounded-md border border-border-strong bg-card px-2 text-[12px]" aria-label="Nuevo día" />
                <input name="hora" type="time" required defaultValue="09:00"
                  className="h-7 rounded-md border border-border-strong bg-card px-2 text-[12px]" aria-label="Nueva hora" />
                <BotonFila type="submit" destacado>Guardar</BotonFila>
              </form>
            )}
          </div>
        )}
        {!seleccionando && k.grupo !== "resultado" && (
          <div
            className={cn(
              "absolute bottom-2 right-3 flex items-center gap-1 rounded-full bg-[var(--bg-active)] pl-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100",
              active && "opacity-100"
            )}
          >
            {k.grupo === "contestar" && !esAudioOVideo(c.preview) && (
              <BotonFila
                title="Lo último que escribió no pide respuesta: sale de la lista hasta que vuelva a escribir"
                disabled={accionando === c.id}
                onClick={() => void accionFila(c.id, `/api/conversations/${c.id}`, { atendido: true })}
              >
                <CheckCheck className="h-3 w-3" strokeWidth={2} /> No requiere respuesta
              </BotonFila>
            )}
            {k.grupo === "paso" && (
              <BotonFila
                title="Ya lo hiciste: elige qué sigue"
                disabled={accionando === c.id}
                onClick={() => {
                  void posponer(c, null);
                  setQueSigue({ c, titulo: `Hecho. ¿Qué sigue con ${c.contact.name}?`, paso: "escribir" });
                }}
              >
                <Check className="h-3 w-3" strokeWidth={2} /> Hecho
              </BotonFila>
            )}
            {k.grupo === "pospuesto" ? (
              <BotonFila title="Vuelve a «Te toca» ya" disabled={accionando === c.id} onClick={() => void posponer(c, null)}>
                <AlarmClock className="h-3 w-3" strokeWidth={2} /> Traer ya
              </BotonFila>
            ) : (
              <BotonFila
                title="Qué hay que hacer y cuándo: sale de la lista hasta ese día (o hasta que el cliente escriba)"
                disabled={accionando === c.id}
                onClick={() => setQueSigue({ c, titulo: `¿Qué sigue con ${c.contact.name}?`, paso: c.nextStep ?? "escribir" })}
              >
                <ListTodo className="h-3 w-3" strokeWidth={2} /> Siguiente paso
              </BotonFila>
            )}
            {k.pestana === "sin_dueno" && miId && c.leadId && (
              <BotonFila
                title="Quedas de responsable: pasa a tu «Te toca»"
                disabled={accionando === c.id}
                onClick={() => void accionFila(c.id, `/api/pipeline/leads/${c.leadId}`, { assignedUserId: miId })}
                destacado
              >
                <Hand className="h-3 w-3" strokeWidth={2} /> Tomar
              </BotonFila>
            )}
          </div>
        )}
      </li>
    );
  }

  return (
    // 061 · D3 — El buscador en cápsula, aparte y arriba; debajo, la lista en
    // su tarjeta. En el teléfono va igual, sin el marco alrededor.
    <div className="flex h-full flex-col bg-background lg:gap-[var(--hueco)] lg:bg-transparent">
      <div className="px-4 pt-3 lg:p-0">
        <div className="flex items-center gap-2 rounded-full border border-border-strong bg-chip px-3.5 py-[7px] shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft lg:tarjeta lg:rounded-full lg:border-transparent lg:px-4 lg:py-3">
          <Search className="h-4 w-4 shrink-0 text-text-3" strokeWidth={1.7} />
          <input
            ref={inputRef}
            placeholder="Buscar por nombre o teléfono…"
            aria-label="Buscar conversación"
            defaultValue=""
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-[13px] outline-none placeholder:text-text-3"
          />
          {query && (
            <button
              onClick={clearQuery}
              aria-label="Limpiar búsqueda"
              className="shrink-0 rounded-full p-0.5 text-text-3 hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          )}
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col bg-background lg:tarjeta lg:overflow-hidden">
      {/* 095 — Una línea: el título, de quién es la cola y lo secundario como íconos. */}
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <h2 className="text-[17px] font-bold tracking-tight">Bandeja</h2>
        {miId && (vista === "te_toca" || vista === "pospuestos") && (
          <SelectNativo
            tamano="sm"
            value={deTodos ? "todos" : "mias"}
            onChange={(e) => setDeTodos(e.target.value === "todos")}
            aria-label="De quién ver los chats"
            className="w-auto pr-8 font-semibold"
          >
            <option value="mias">Mías</option>
            <option value="todos">Todo el equipo</option>
          </SelectNativo>
        )}
        <div className="ml-auto flex items-center gap-1">
          {multiChannel && (
            <div className="flex items-center gap-1">
              {channels.map((ch) => {
                const on = inbox === ch;
                return (
                  <button
                    key={ch}
                    onClick={() => setInbox(on ? "all" : ch)}
                    aria-pressed={on}
                    title={
                      on
                        ? "Ver todas las bandejas"
                        : `Ver solo ${CHANNEL_LABEL[ch]}`
                    }
                    className={cn(
                      "flex items-center gap-1 rounded-full border py-[3px] pl-[5px] pr-2 text-[11.5px] font-medium transition-colors",
                      FOCO_SEPARADO,
                      on
                        ? "border-brand bg-brand-veil text-foreground"
                        : "text-text-3 hover:bg-accent",
                      inbox !== "all" && !on && "opacity-45"
                    )}
                  >
                    <ChannelBadge
                      channel={ch}
                      className="h-[13px] w-[13px] rounded-[4px]"
                    />
                    {inboxCount(ch)}
                  </button>
                );
              })}
            </div>
          )}
          <div ref={menuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setMenuFiltros((v) => !v)}
              aria-expanded={menuFiltros}
              aria-haspopup="dialog"
              title="Filtrar"
              aria-label={nFiltros > 0 ? `Filtrar (${nFiltros} puestos)` : "Filtrar"}
              className={cn(
                "flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold transition-colors",
                FOCO_SEPARADO,
                nFiltros > 0 ? "bg-brand-tint text-brand-ink" : "text-text-3 hover:bg-subtle hover:text-foreground"
              )}
            >
              <SlidersHorizontal className="h-4 w-4" strokeWidth={1.8} />
              {nFiltros > 0 && nFiltros}
            </button>
            {menuFiltros && (
              <div
                role="dialog"
                aria-label="Filtros de la bandeja"
                className="absolute right-0 top-full z-30 mt-1 w-[min(280px,calc(100vw-2rem))] space-y-3 rounded-xl border border-border-strong bg-popover p-3 text-popover-foreground shadow-xl"
              >
                {stages.length > 0 && (
                  <label className="block space-y-1">
                    <span className="kicker text-text-3">Etapa</span>
                    <SelectNativo
                      value={stage}
                      onChange={(e) => setStage(e.target.value)}
                      aria-label="Filtrar por etapa del embudo"
                    >
                      <option value="all">Toda etapa</option>
                      {stages.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </SelectNativo>
                  </label>
                )}
                <label className="block space-y-1">
                  <span className="kicker text-text-3">Responsable</span>
                  <SelectNativo
                    value={responsable}
                    onChange={(e) => setResponsable(e.target.value)}
                    aria-label="Filtrar por responsable"
                  >
                    <option value="all">Cualquiera</option>
                    <option value="none">Sin responsable</option>
                    {(equipo ?? []).map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </SelectNativo>
                </label>
                <label className="block space-y-1">
                  <span className="kicker text-text-3">Seguimiento pendiente</span>
                  <SelectNativo
                    value={diasSeguimiento}
                    onChange={(e) => setDiasSeguimiento(Number(e.target.value))}
                    aria-label="Filtrar por días sin respuesta"
                  >
                    <option value={0}>Todas</option>
                    {DIAS_SEGUIMIENTO.map((d) => (
                      <option key={d} value={d}>
                        Sin respuesta hace {d} {d === 1 ? "día" : "días"} o más
                      </option>
                    ))}
                  </SelectNativo>
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={soloNoLeidas}
                    onChange={(e) => setSoloNoLeidas(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  <span className="flex-1">Solo no leídas</span>
                </label>
                {/* Como antes: sin ninguna, la casilla no aparece (salvo que esté marcada). */}
                {(venciendo.length > 0 || soloPorVencer) && (
                  <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={soloPorVencer}
                      onChange={(e) => setSoloPorVencer(e.target.checked)}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <span className="flex-1">Por vencer</span>
                    <span className="font-mono text-[11px] text-text-3">{venciendo.length}</span>
                  </label>
                )}
                {(inInbox.length > 0 || pauta !== PAUTA_TODAS) && (
                  <label className="block space-y-1">
                    <span className="kicker text-text-3">Pauta</span>
                    <SelectNativo
                      value={pauta}
                      onChange={(e) => setPauta(e.target.value)}
                      aria-label="Filtrar por pauta"
                    >
                      <option value={PAUTA_TODAS}>Toda pauta</option>
                      <optgroup label="Anuncios">
                        <option value={PAUTA_CUALQUIERA}>De cualquier anuncio ({inInbox.length - sinPauta})</option>
                        {pautas.map((p) => (
                          <option key={p.clave} value={p.clave} title={p.titular}>
                            {p.titular} ({p.n})
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Sin anuncio">
                        <option value={PAUTA_SIN}>Todo sin anuncio ({sinPauta})</option>
                        {origenes.map((o) => (
                          <option key={o.clave} value={o.clave}>
                            {o.nombre} ({o.n})
                          </option>
                        ))}
                      </optgroup>
                    </SelectNativo>
                  </label>
                )}
                {nFiltros > 0 && (
                  <button
                    type="button"
                    onClick={limpiarFiltros}
                    className="block w-full text-right text-[12.5px] font-semibold text-brand-ink hover:underline"
                  >
                    Limpiar filtros
                  </button>
                )}
              </div>
            )}
          </div>
          {conversations.length > 0 && (
            <button
              type="button"
              onClick={() => (seleccionando ? salirDeSeleccion() : setSeleccionando(true))}
              aria-pressed={seleccionando}
              title={seleccionando ? "Cancelar la selección" : "Seleccionar varios chats"}
              aria-label={seleccionando ? "Cancelar la selección" : "Seleccionar varios chats"}
              className={cn(
                "flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold transition-colors",
                FOCO_SEPARADO,
                seleccionando
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-transparent text-text-3 hover:bg-subtle hover:text-foreground"
              )}
            >
              <CheckSquare className="h-4 w-4" strokeWidth={1.8} />
              {seleccionando && "Cancelar"}
            </button>
          )}
        </div>
      </header>

      {/* 052 (enmienda) — «Todas | No leídas» y un solo botón «Filtrar»: la
          etapa, «Por vencer» y «De anuncios» viven en su menú, y lo elegido
          se ve abajo como etiquetas que se quitan con ✕. */}
      <div className="border-b px-4">
        <div className="flex items-end gap-2 pt-1.5">
          <div
            role="tablist"
            aria-label="Qué conversaciones ver"
            className="flex min-w-0 flex-1 items-end gap-1.5"
          >
            {/* 096 — Si no caben, las pestañas se deslizan; «Más» queda fijo. */}
            <div className="flex min-w-0 items-end gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {primarias.map((f) => (
              <button
                key={f.id}
                role="tab"
                aria-selected={vista === f.id}
                onClick={() => setVista(f.id)}
                className={cn(
                  "-mb-px flex items-center gap-1 whitespace-nowrap border-b-2 px-1 pb-2 pt-1 text-[12.5px] font-semibold transition-colors",
                  FOCO_SEPARADO,
                  vista === f.id
                    ? "border-foreground text-foreground"
                    : "border-transparent text-text-3 hover:text-foreground"
                )}
              >
                {f.label}
                {!(f.id === "recientes" && f.count === 0) && (
                <span
                  className={cn(
                    "rounded-full px-1.5 font-mono text-[10.5px] font-semibold",
                    f.id === "te_toca" && f.count > 0
                      ? "bg-brand text-brand-fg"
                      : (f.id === "sin_dueno" || f.id === "recientes") && f.count > 0
                        ? "bg-warning-tint text-warning-text"
                        : "text-text-3"
                  )}
                >
                  {f.count}
                </span>
                )}
              </button>
            ))}
            </div>
            <div ref={masRef} className="relative shrink-0">
              <button
                type="button"
                role="tab"
                aria-selected={Boolean(secundariaElegida)}
                aria-haspopup="menu"
                aria-expanded={menuMas}
                onClick={() => setMenuMas((v) => !v)}
                className={cn(
                  "-mb-px flex items-center gap-0.5 whitespace-nowrap border-b-2 px-1 pb-2 pt-1 text-[12.5px] font-semibold transition-colors",
                  FOCO_SEPARADO,
                  secundariaElegida ? "border-foreground text-foreground" : "border-transparent text-text-3 hover:text-foreground"
                )}
              >
                {secundariaElegida ? secundariaElegida.label : "Más"}
                <ChevronDown className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
              {menuMas && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-30 mt-1 flex w-48 flex-col rounded-lg border border-border-strong bg-popover p-1 shadow-xl"
                >
                  {secundarias.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setVista(f.id);
                        setMenuMas(false);
                      }}
                      className={cn(
                        "flex items-center justify-between rounded-md px-2 py-1.5 text-left text-[12.5px] hover:bg-subtle",
                        vista === f.id && "font-semibold"
                      )}
                    >
                      {f.label}
                      <span className="font-mono text-[10.5px] text-text-3">{f.count}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

        </div>

        {nFiltros > 0 && (
          <div className="flex flex-wrap gap-1.5 pb-2.5">
            {stage !== "all" && (
              <FiltroPuesto texto={`Etapa: ${stage}`} onQuitar={() => setStage("all")} />
            )}
            {soloPorVencer && (
              <FiltroPuesto texto="Por vencer" onQuitar={() => setSoloPorVencer(false)} />
            )}
            {pauta !== PAUTA_TODAS && (
              <FiltroPuesto texto={nombreDelFiltro(pauta, pautas)} onQuitar={() => setPauta(PAUTA_TODAS)} />
            )}
            {responsable !== "all" && (
              <FiltroPuesto
                texto={`Responsable: ${nombreResponsable}`}
                onQuitar={() => setResponsable("all")}
              />
            )}
            {diasSeguimiento > 0 && (
              <FiltroPuesto
                texto={`Sin respuesta ${diasSeguimiento}+ ${diasSeguimiento === 1 ? "día" : "días"}`}
                onQuitar={() => setDiasSeguimiento(0)}
              />
            )}
          </div>
        )}
      </div>

      {seleccionando && visible.length > 0 && (
        <div className="flex items-center gap-2 border-b px-4 py-2 text-[12.5px]">
          <button
            type="button"
            onClick={() =>
              setSeleccion(
                seleccionVisible.length === visible.length
                  ? new Set()
                  : new Set(visible.map((c) => c.id))
              )
            }
            className="font-semibold text-brand-ink hover:underline"
          >
            {seleccionVisible.length === visible.length ? "Quitar selección" : `Seleccionar las ${visible.length}`}
          </button>
          <span className="ml-auto font-mono text-text-3">{seleccionVisible.length} elegidas</span>
        </div>
      )}

      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {loading ? (
          <p className="p-6 text-center text-xs text-text-3">Cargando…</p>
        ) : conversations.length === 0 ? (
          <InboxEmptyState onSeeded={onSeeded} channels={channels} />
        ) : visible.length === 0 && encabezados.length === 0 ? (
          <p className="p-6 text-center text-xs text-text-3">
            {/* 028: un canal en el que nadie ha escrito no es una búsqueda fallida. */}
            {inbox !== "all" &&
            !query &&
            vista === "todas" &&
            nFiltros === 0 &&
            !conversations.some((c) => c.channel === inbox)
              ? `Nadie ha escrito por ${CHANNEL_LABEL[inbox]} todavía.`
              : vista === "hoy" && !query && nFiltros === 0
                ? "Nada pendiente por hoy."
                : vista === "te_toca" && !query && nFiltros === 0
                  ? deTodos
                    ? "Al equipo no le toca nada ahora."
                    : "No te toca nada ahora. Lo que vuelva con fecha o lo que escriban los clientes aparece aquí."
                  : vista === "pospuestos" && !query && nFiltros === 0
                    ? "Nada pospuesto."
                : "Sin resultados para este filtro."}
          </p>
        ) : (
          <ul>
            {esTrabajo(vista)
              ? seccionesVisibles.map((sec) => {
                  const filas = lista.filter((c) => trabajo.get(c.id)?.grupo === sec.id);
                  return (
                    <Fragment key={sec.id}>
                      <li
                        aria-hidden
                        className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-subtle/95 px-4 py-1.5 backdrop-blur"
                      >
                        <span className="kicker text-text-2">{sec.label}</span>
                        <span className="font-mono text-[11px] text-text-3">{filas.length}</span>
                      </li>
                      {filas.map((c) => filaTrabajo(c))}
                    </Fragment>
                  );
                })
              : vista === "hoy"
              ? encabezados.map((g) => {
                  const filas = lista.filter((c) => grupoDe.get(c.id) === g.id);
                  const abierto = !plegados.has(g.id);
                  return (
                    <Fragment key={g.id}>
                      <li className="sticky top-0 z-10 border-b border-border bg-subtle/95 backdrop-blur">
                        <button
                          type="button"
                          onClick={() => plegar(g.id)}
                          aria-expanded={abierto}
                          className={cn("flex w-full items-center gap-1.5 px-4 py-1.5 text-left", FOCO_SEPARADO)}
                        >
                          <ChevronRight
                            aria-hidden
                            className={cn("h-3.5 w-3.5 text-text-3 transition-transform", abierto && "rotate-90")}
                            strokeWidth={2}
                          />
                          <span className="kicker flex-1 text-text-2">{g.label}</span>
                          <span className="font-mono text-[11px] text-text-3">{filas.length}</span>
                        </button>
                      </li>
                      {abierto && filas.map((c) => fila(c))}
                    </Fragment>
                  );
                })
              : visible.map((c, i) => {
                  const grupo = agrupar && (i === 0 || visible[i - 1]!.stageName !== c.stageName);
                  return (
                    <Fragment key={c.id}>
                      {grupo && (
                        <li
                          aria-hidden
                          className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-subtle/95 px-4 py-1.5 backdrop-blur"
                        >
                          <span className="kicker text-text-2">{c.stageName ?? "Sin etapa"}</span>
                          <span className="font-mono text-[11px] text-text-3">
                            {visible.filter((x) => x.stageName === c.stageName).length}
                          </span>
                        </li>
                      )}
                      {fila(c)}
                    </Fragment>
                  );
                })}
          </ul>
        )}
      </div>
      {queSigue && (
        <QueSigue
          titulo={queSigue.titulo}
          pasoInicial={queSigue.paso}
          hoy={hoy}
          onCerrar={() => setQueSigue(null)}
          onElegir={(paso, dia) => {
            const c = queSigue.c;
            setQueSigue(null);
            void posponer(c, dia, paso);
          }}
        />
      )}
      {seleccionando && seleccionVisible.length > 0 && (
        <LoteBar
          conversaciones={seleccionVisible}
          enArchivadas={vista === "cerrados" && seleccionVisible.every((c) => c.archivedAt)}
          equipo={equipo ?? []}
          onHecho={() => {
            salirDeSeleccion();
            onListaCambiada?.();
          }}
          onRefrescar={() => onListaCambiada?.()}
        />
      )}
      </div>
    </div>
  );
}

/** 095 — Un botón de acción de la fila (aparece al pasar el mouse). */
function BotonFila({
  destacado,
  tono,
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { destacado?: boolean; tono?: "success" | "danger" }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold shadow-sm transition-colors",
        destacado
          ? "border-primary bg-primary text-primary-foreground hover:brightness-110"
          : tono === "success"
            ? "border-success-soft bg-success-tint text-success-text hover:brightness-95"
            : tono === "danger"
              ? "border-danger-soft bg-danger-tint text-danger-text hover:brightness-95"
              : "border-border-strong bg-card text-text-2 hover:text-foreground",
        FOCO_SEPARADO,
        className
      )}
    />
  );
}

/** 052 (enmienda) — Un filtro puesto desde «Filtrar», con su ✕ para quitarlo. */
function FiltroPuesto({ texto, onQuitar }: { texto: string; onQuitar: () => void }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-brand-soft bg-brand-tint py-0.5 pl-2.5 pr-1 text-[12px] font-semibold text-brand-text">
      {texto}
      <button
        type="button"
        onClick={onQuitar}
        aria-label={`Quitar filtro ${texto}`}
        className="rounded-full p-0.5 hover:bg-brand-soft"
      >
        <X className="h-3 w-3" strokeWidth={2.2} />
      </button>
    </span>
  );
}

/**
 * 095 — «¿Qué sigue?»: qué hay que hacer con el chat y cuándo. El chat sale de
 * la lista hasta ese día a las 8:00 y vuelve con el paso como motivo; si el
 * cliente escribe antes, vuelve ya. Se puede cerrar sin elegir.
 */
function QueSigue({
  titulo,
  pasoInicial,
  hoy,
  onCerrar,
  onElegir,
}: {
  titulo: string;
  pasoInicial: Paso;
  hoy: string;
  onCerrar: () => void;
  onElegir: (paso: Paso, dia: string) => void;
}) {
  const [paso, setPaso] = useState<Paso>(pasoInicial);
  const [otra, setOtra] = useState("");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onCerrar]);
  return (
    <div
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-4 sm:items-center"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="w-full max-w-sm space-y-4 rounded-2xl border border-border-strong bg-popover p-4 text-popover-foreground shadow-2xl"
      >
        <p className="text-[15px] font-semibold leading-snug">{titulo}</p>
        <div className="space-y-1.5">
          <span className="kicker text-text-3">Qué hacer</span>
          <div className="flex flex-wrap gap-1.5">
            {PASOS.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={paso === p}
                onClick={() => setPaso(p)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-colors",
                  FOCO_SEPARADO,
                  paso === p ? "border-foreground bg-foreground text-background" : "border-border-strong text-text-2 hover:text-foreground"
                )}
              >
                {PASO_TEXTO[p]}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <span className="kicker text-text-3">Cuándo</span>
          <div className="grid grid-cols-2 gap-1.5">
            {opcionesPosponer(hoy).map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => onElegir(paso, o.dia)}
                className={cn(
                  "flex items-center justify-between rounded-lg border border-border-strong bg-card px-2.5 py-2 text-left text-[12.5px] font-semibold hover:border-foreground",
                  FOCO_SEPARADO
                )}
              >
                {o.label}
                <span className="font-mono text-[10.5px] font-normal text-text-3">
                  {o.dia.slice(8)}/{o.dia.slice(5, 7)}
                </span>
              </button>
            ))}
          </div>
          <form
            className="flex items-center gap-1.5 pt-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (otra) onElegir(paso, otra);
            }}
          >
            <input
              type="date"
              value={otra}
              min={hoy}
              onChange={(e) => setOtra(e.target.value)}
              aria-label="Otra fecha"
              className="h-8 flex-1 rounded-lg border border-border-strong bg-card px-2 text-[12.5px]"
            />
            <Button type="submit" size="sm" variant="outline" disabled={!otra}>
              Otra fecha
            </Button>
          </form>
        </div>
        <div className="flex justify-end">
          <Button type="button" size="sm" variant="ghost" onClick={onCerrar}>
            Ahora no
          </Button>
        </div>
      </div>
    </div>
  );
}
