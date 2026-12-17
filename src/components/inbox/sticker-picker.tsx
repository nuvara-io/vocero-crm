"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Plus, Sticker, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { aSticker } from "@/lib/sticker-navegador";

type StickerDto = { id: string; assetId: string; url: string };

/**
 * 098 — Stickers del equipo: se eligen y salen de una como sticker de
 * WhatsApp. Cualquiera del equipo agrega uno desde una imagen (se convierte
 * a WebP 512×512 en el navegador) o lo guarda desde un chat.
 */
export function StickerPicker({
  disabled,
  onSend,
  onOpen,
}: {
  disabled: boolean;
  onSend: (stickerId: string) => Promise<string | null>;
  onOpen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [stickers, setStickers] = useState<StickerDto[] | null>(null);
  const [editando, setEditando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const visible = open && !disabled;

  async function cargar() {
    const res = await fetch("/api/stickers").catch(() => null);
    if (!res?.ok) {
      setError("No se pudieron cargar los stickers");
      setStickers([]);
      return;
    }
    setStickers(((await res.json()) as { stickers: StickerDto[] }).stickers);
  }

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!visible) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [visible]);

  async function agregar(archivo: File) {
    setError(null);
    setOcupado(true);
    try {
      const blob = await aSticker(archivo);
      const form = new FormData();
      form.set("file", new File([blob], "sticker.webp", { type: "image/webp" }));
      const res = await fetch("/api/stickers", { method: "POST", body: form });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
        setError(j?.error?.message ?? "No se pudo guardar el sticker");
        return;
      }
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo convertir la imagen");
    } finally {
      setOcupado(false);
    }
  }

  async function borrar(s: StickerDto) {
    setOcupado(true);
    await fetch(`/api/stickers/${s.id}`, { method: "DELETE" }).catch(() => null);
    setStickers((prev) => (prev ?? []).filter((x) => x.id !== s.id));
    setOcupado(false);
  }

  async function enviar(s: StickerDto) {
    setError(null);
    setOcupado(true);
    const err = await onSend(s.id);
    setOcupado(false);
    if (err) {
      setError(err);
      return;
    }
    setOpen(false);
  }

  return (
    <div ref={root} className="contents">
      <button
        ref={trigger}
        type="button"
        disabled={disabled}
        aria-label="Stickers"
        title="Enviar un sticker"
        aria-expanded={visible}
        aria-controls={visible ? id : undefined}
        aria-haspopup="dialog"
        className={cn(
          "shrink-0 rounded p-1.5 text-text-3 transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40",
          visible && "bg-brand-tint text-brand-ink"
        )}
        onClick={() => {
          if (!open) {
            setError(null);
            setEditando(false);
            onOpen?.();
            void cargar();
          }
          setOpen(!open);
        }}
      >
        <Sticker className="h-[18px] w-[18px]" strokeWidth={1.7} />
      </button>
      {visible && (
        <div
          id={id}
          role="dialog"
          aria-label="Stickers del equipo"
          className="absolute bottom-full left-2 right-2 z-30 mb-2 flex h-[min(360px,55dvh)] max-w-[360px] flex-col rounded-xl border border-border-strong bg-popover p-3 text-popover-foreground shadow-xl"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold">Stickers del equipo</p>
            <div className="flex items-center gap-1">
              {(stickers?.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setEditando(!editando)}
                  className={cn(
                    "rounded px-2 py-1 text-xs font-medium text-text-2 hover:bg-secondary",
                    editando && "bg-brand-tint text-brand-ink"
                  )}
                >
                  {editando ? "Listo" : "Editar"}
                </button>
              )}
              <button
                type="button"
                aria-label="Cerrar stickers"
                className="rounded p-1 text-text-3 hover:bg-secondary hover:text-foreground"
                onClick={() => {
                  setOpen(false);
                  trigger.current?.focus();
                }}
              >
                <X className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void agregar(f);
            }}
          />
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {stickers === null ? (
              <p role="status" className="py-6 text-center text-sm text-text-3">
                Cargando…
              </p>
            ) : (
              <div className="grid grid-cols-4 gap-1.5">
                {stickers.map((s) => (
                  <div key={s.id} className="relative">
                    <button
                      type="button"
                      disabled={ocupado}
                      aria-label="Enviar este sticker"
                      onClick={() => (editando ? undefined : void enviar(s))}
                      className={cn(
                        "flex aspect-square w-full items-center justify-center rounded-lg p-1 hover:bg-brand-tint focus-visible:bg-brand-tint focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50",
                        editando && "cursor-default hover:bg-transparent"
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.url} alt="" className="h-full w-full object-contain" loading="lazy" />
                    </button>
                    {editando && (
                      <button
                        type="button"
                        aria-label="Quitar este sticker"
                        disabled={ocupado}
                        onClick={() => void borrar(s)}
                        className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-card text-danger-text shadow-sm hover:bg-danger-tint"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
                      </button>
                    )}
                  </div>
                ))}
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => fileRef.current?.click()}
                  title="Agregar un sticker desde una imagen"
                  className="flex aspect-square w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-border-strong text-[11px] text-text-3 hover:border-brand hover:text-brand-ink disabled:opacity-50"
                >
                  <Plus className="h-5 w-5" strokeWidth={1.7} />
                  Agregar
                </button>
              </div>
            )}
            {stickers?.length === 0 && (
              <p className="mt-3 text-center text-xs text-text-3">
                Todavía no hay stickers. Agrega una imagen (PNG con fondo transparente queda mejor) o guarda uno que te mandó un cliente.
              </p>
            )}
          </div>
          {error && (
            <p role="alert" className="mt-2 text-xs text-danger-text">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
