import { beforeEach, describe, expect, it, vi } from "vitest";
import { bloquearContacto, MOTIVO_BLOQUEO } from "@/server/contacto-bloqueo";

/** 092 — Bloquear a un contacto: qué se escribe en cada tabla. */

const db = vi.hoisted(() => ({
  selects: [] as unknown[][],
  updates: [] as { tabla: unknown; set: Record<string, unknown> }[],
}));
const pausas = vi.hoisted(() => ({ llamadas: [] as unknown[] }));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  const leer: Record<string, unknown> = {};
  for (const m of ["from", "where", "limit"]) leer[m] = () => leer;
  (leer as { then: unknown }).then = (resolve: (v: unknown) => void) => resolve(db.selects.shift() ?? []);
  const fake = {
    select: () => leer,
    update: (tabla: unknown) => ({
      set: (set: Record<string, unknown>) => {
        db.updates.push({ tabla, set });
        const fin = {
          where: () => fin,
          returning: async () => [{ id: "ct_1", ...set }],
          then: (resolve: (v: unknown) => void) => resolve(undefined),
        };
        return fin;
      },
    }),
  };
  return { ...actual, getDb: () => fake };
});

vi.mock("@/server/contacts-import", () => ({
  pauseConversations: async (...args: unknown[]) => {
    pausas.llamadas.push(args);
  },
}));

const { schema } = await import("@/lib/db");

const contacto = (extra: Record<string, unknown> = {}) => ({
  id: "ct_1",
  blockedAt: null,
  archivedAt: null,
  doNotContactAt: null,
  doNotContactReason: null,
  ...extra,
});

const setDe = (tabla: unknown): Record<string, unknown>[] =>
  db.updates.filter((u) => u.tabla === tabla).map((u) => u.set);

beforeEach(() => {
  db.selects = [];
  db.updates = [];
  pausas.llamadas = [];
});

describe("bloquearContacto", () => {
  it("bloquear: pausa al agente, lo suprime, lo archiva y cancela sus envíos", async () => {
    db.selects = [[contacto()], [{ id: "cv_1" }]];
    const r = await bloquearContacto("org_1", "ct_1", true);

    const c = setDe(schema.contact)[0] ?? {};
    expect(c.blockedAt).toBeInstanceOf(Date);
    expect(c.aiPaused).toBe(true);
    expect(c.archivedAt).toBeInstanceOf(Date);
    expect(c.doNotContactReason).toBe(MOTIVO_BLOQUEO);
    expect(pausas.llamadas).toEqual([["org_1", ["ct_1"], true]]);
    expect(setDe(schema.conversation)[0]).toMatchObject({ unreadCount: 0 });
    expect(setDe(schema.scheduledSend)[0]).toMatchObject({ status: "cancelado" });
    expect(r?.blockedAt).toBeInstanceOf(Date);
  });

  it("bloquear a quien ya pidió la baja no le cambia el motivo", async () => {
    const baja = new Date("2026-11-20T00:00:00Z");
    db.selects = [[contacto({ doNotContactAt: baja, doNotContactReason: "pidio_baja" })], []];
    await bloquearContacto("org_1", "ct_1", true);
    const [c] = setDe(schema.contact);
    expect(c).not.toHaveProperty("doNotContactReason");
    expect(c).not.toHaveProperty("doNotContactAt");
  });

  it("desbloquear: devuelve al agente y quita la supresión del bloqueo", async () => {
    db.selects = [[contacto({ blockedAt: new Date(), doNotContactAt: new Date(), doNotContactReason: MOTIVO_BLOQUEO })]];
    await bloquearContacto("org_1", "ct_1", false);
    const [c] = setDe(schema.contact);
    expect(c).toMatchObject({ blockedAt: null, aiPaused: false, archivedAt: null, doNotContactAt: null });
    expect(pausas.llamadas).toEqual([["org_1", ["ct_1"], false]]);
    expect(setDe(schema.scheduledSend)).toHaveLength(0);
  });

  it("desbloquear no borra una baja que pidió él mismo", async () => {
    db.selects = [[contacto({ blockedAt: new Date(), doNotContactAt: new Date(), doNotContactReason: "pidio_baja" })]];
    await bloquearContacto("org_1", "ct_1", false);
    expect(setDe(schema.contact)[0]).not.toHaveProperty("doNotContactAt");
  });

  it("null si el contacto no es de la organización", async () => {
    db.selects = [[]];
    expect(await bloquearContacto("org_1", "ct_x", true)).toBeNull();
    expect(db.updates).toHaveLength(0);
  });
});
