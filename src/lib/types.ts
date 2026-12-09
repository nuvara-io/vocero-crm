import type { AgendaDeChat } from "@/lib/bandeja-hoy";
/** DTOs que viajan por la API interna (lado cliente). */

import type { Channel } from "@/lib/channels";

export type ConversationDto = {
  id: string;
  /** 014: canal de la conversacion, para el distintivo de la bandeja. */
  channel: Channel;
  contact: { id: string; name: string; phone: string | null; blockedAt?: string | null };
  stageName: string | null;
  aiEnabled: boolean;
  handoffAt: string | null;
  handoffReason: string | null;
  lastInboundAt: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  windowOpen: boolean;
  windowRemainingMs: number;
  /**
   * 024 — La ventana humana del canal (Instagram y Messenger:
   * hasta 7 días con la etiqueta de agente humano). `null` en un canal que no
   * la tiene. `open` = la ventana normal ya cerró pero una persona todavía
   * puede contestar; `remainingMs` es lo que le queda.
   */
  humanWindow: { open: boolean; remainingMs: number } | null;
  /**
   * 028 — Lo que el compositor puede ofrecer en este canal: adjuntos, y
   * ubicación o contacto. El servidor rechaza lo demás igual.
   */
  composer: { media: boolean; structured: boolean; quoteReply: boolean };
  preview: string | null;
  /** 018: el anuncio que abrió la conversación, para la marca de la lista. */
  anuncio: {
    headline: string | null;
    sourceId: string | null;
    /** `post` si fue una publicación y no un anuncio. */
    sourceType: string | null;
  } | null;
  /** 088 — De dónde vino cuando no hubo anuncio (null si llegó por uno). */
  origen?: import("@/lib/anuncios").OrigenSinAnuncio | null;
  /** 067 — El contacto se archivó: la bandeja lo esconde salvo en «Archivadas». */
  archivedAt: string | null;
  /** 067 — Tipo de la etapa: `won`/`lost` ya no piden seguimiento. */
  stageKind: "open" | "won" | "lost" | null;
  /** 067 — El lead, para moverlo o asignarlo desde la lista. */
  leadId: string | null;
  /** 067 — Quién del equipo lleva el lead (demostración o cierre). */
  assignee: { id: string; name: string } | null;
  /** 067 — Quién habló último: `out` = esperamos respuesta del cliente. */
  lastDirection: "in" | "out" | null;
  /** 078 — Filtro de perfil: `sospecha` = la IA cree que no es cliente. */
  perfil: { estado: "sospecha" | "fuera" | "ok" | null; motivo: string | null } | null;
  /** 083 — Próxima demo y lo que quedó por hacer, para la vista «Hoy». */
  agenda?: AgendaDeChat | null;
  /** 093 — Una persona marcó que lo último que entró no pide respuesta. */
  attendedAt?: string | null;
  /** 095 — Pospuesta hasta esta fecha. */
  snoozedUntil?: string | null;
  /** 095 — Qué hay que hacer cuando vuelva. */
  nextStep?: import("@/lib/siguiente-paso").Paso | null;
  /** 093 — Vino de una lista de prospección (no de un anuncio ni del sitio). */
  prospecto?: boolean;
  /** 093 — Lo próximo que mandará el seguimiento automático (lo pone la Bandeja). */
  auto?: { plantilla: string; cuando: string; accion: string } | null;
};

/** 018 — De qué anuncio llegó un contacto, como lo ve la bandeja. */
export type AnuncioDto = {
  sourceId: string | null;
  sourceType: string | null;
  /** Solo https. */
  sourceUrl: string | null;
  headline: string | null;
  body: string | null;
  mediaType: string | null;
  /** Imagen del creativo, servida por `/api/media/{id}`. */
  imageAssetId: string | null;
  /** Si Meta mandó identificador de clic. El valor no sale del servidor. */
  hasCtwaClid: boolean;
  capturedAt: string;
};

/** 008 — Adjunto de un mensaje, para previsualización en el hilo. */
export type MessageMediaDto = {
  assetId: string;
  kind:
    | "image"
    | "video"
    | "audio"
    | "document"
    | "sticker"
    | "location"
    | "contacts";
  mimeType: string | null;
  fileName: string | null;
  fileSize: number | null;
  caption: string | null;
  fetchStatus: "available" | "pending" | "failed";
  /** location {latitude, longitude, name?, address?} / contacts (subset). */
  payload: unknown;
};

export type MessageDto = {
  id: string;
  conversationId: string;
  direction: "in" | "out";
  type: string;
  text: string | null;
  status: "pending" | "sent" | "delivered" | "read" | "failed";
  /** Motivo del fallo en lenguaje llano cuando status = "failed". */
  error: string | null;
  aiGenerated: boolean;
  /** 008 — Origen del saliente (en entrantes viene 'operator' y se ignora). */
  origin: "ai" | "operator" | "manual" | "template";
  media: MessageMediaDto | null;
  /** 039 — Tiene id en la plataforma: se le puede responder citando. */
  quotable: boolean;
  /** 039 — El mensaje que cita, o null si no cita ninguno. */
  replyTo: QuotedMessageDto | null;
  createdAt: string;
};

/**
 * 039 — Lo que se enseña de un mensaje citado. Con `id: null` el original no
 * está en el CRM (anterior a la instalación o de un tipo que no se guarda).
 */
export type QuotedMessageDto = {
  id: string | null;
  direction: "in" | "out" | null;
  type: string | null;
  text: string | null;
  mediaKind: string | null;
};

export type TemplateDto = {
  id: string;
  name: string;
  language: string;
  category: string;
  body: string;
  status: "draft" | "pending" | "approved" | "rejected";
  rejectionReason: string | null;
  /** 071 — Oculta en el redactor; en Meta sigue igual. */
  hidden?: boolean;
};

export type StageDto = {
  id: string;
  name: string;
  position: number;
  kind: "open" | "won" | "lost";
  /** 071 — El cerebro no mueve aquí a nadie sin cita agendada. */
  requiresBooking?: boolean;
};

/** Un dato de la ficha. Escalar a propósito: ver `server/bot/ficha`. */
export type FichaValue = string | number | boolean;

/**
 * Ficha de calificación del lead. Claves libres: cada negocio califica
 * distinto, así que las define quien pregunta —el agente o el dueño— y el CRM
 * no las cablea.
 */
export type FichaDto = Record<string, FichaValue>;

export type ContactDto = {
  id: string;
  name: string;
  /** null en contactos que llegaron solo con BSUID (003). */
  phone: string | null;
  notes: string | null;
  /** Etapa del embudo del lead asociado; null si el contacto no tiene lead. */
  stageName: string | null;
  archivedAt: string | null;
  /** De dónde salió el prospecto, capturada o deducida. */
  source?: SourceDto;
  /** Prioridad del lead asociado; null si nadie la fijó. */
  priority?: PriorityValue | null;
  /** Lo que se sabe del lead. `{}` mientras nadie haya calificado. */
  ficha?: FichaDto;
  /** 027 — El agente no le responde a esta persona: la atiende el dueño. */
  aiPaused?: boolean;
  /** 092 — Bloqueado: ni agente, ni plantillas automáticas, ni Bandeja. */
  blockedAt?: string | null;
};

/* ============================================================
 * Bitácora de etapas
 * ============================================================ */

/** Por qué se perdió un trato. Lista corta a propósito: una taxonomía larga
 *  se responde "otro" y deja de informar. */
export type LossReason =
  | "precio"
  | "no_es_perfil"
  | "sin_presupuesto"
  | "eligio_otro"
  | "nunca_contesto"
  // 072 — prospección
  | "permiso_no"
  | "baja"
  | "otro";

export const LOSS_REASON_LABEL: Record<LossReason, string> = {
  precio: "Le pareció caro",
  no_es_perfil: "No era el perfil",
  sin_presupuesto: "Sin presupuesto ahora",
  eligio_otro: "Se fue con otro",
  nunca_contesto: "Nunca contestó",
  permiso_no: "No dio permiso",
  baja: "Pidió la baja",
  otro: "Otro",
};

/** Quién provocó un movimiento de etapa. */
export type StageChangeSource = "dueno" | "bot" | "sistema" | "migracion";

/* ============================================================
 * Fuente del prospecto
 * ============================================================ */

export type SourceValue =
  | "anuncio"
  | "organico"
  | "referido"
  | "conocido"
  | "otro";

export type SourceDto = {
  /** "desconocida" cuando nadie la capturó y no se pudo deducir. */
  value: SourceValue | "desconocida" | "web" | "meta";
  /** `deducida` = la infirió el sistema; `capturada` = la puso el dueño. */
  source: "capturada" | "deducida";
};

/* ============================================================
 * Prioridad del lead
 * ============================================================ */

/** La fija el dueño; NULL = nadie la ha decidido (no es "media"). */
export type PriorityValue = "alta" | "media" | "baja";
