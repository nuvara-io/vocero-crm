import { addDaysISO } from "@/lib/time/slots";
import { relojEn, type HorarioAgente } from "@/lib/horario-agente";

/**
 * 101 — Modo cierre: los días que la agenda tiene cerrados (vacaciones,
 * festivos) el equipo no atiende y el agente trabaja solo. Se enciende y se
 * apaga por la fecha, sin que nadie toque nada.
 *
 * Puro: se prueba sin base ni reloj.
 */

/** Tope de búsqueda: ningún cierre dura más que esto. */
const TOPE_DIAS = 120;

/**
 * El día que queda a `n` días de `hoy` sin contar los cerrados: con la agenda
 * abierta 2 días y un cierre en medio, se ofrecen los 2 días siguientes al
 * cierre, no una agenda vacía.
 */
export function sumarDiasAbiertos(hoyISO: string, n: number, cerrados: ReadonlySet<string>): string {
  let dia = hoyISO;
  let faltan = n;
  for (let i = 0; faltan > 0 && i < TOPE_DIAS + n; i++) {
    dia = addDaysISO(dia, 1);
    if (!cerrados.has(dia)) faltan--;
  }
  return dia;
}

/**
 * Si el equipo está en un cierre, la fecha (AAAA-MM-DD) en que vuelve; si no,
 * null. Cuenta también la noche anterior: cuando ya terminó la jornada y
 * mañana está cerrado, nadie contesta hasta después del cierre.
 */
export function fechaDeRegreso(
  horario: HorarioAgente,
  ahora: Date,
  timezone: string,
  cerrados: ReadonlySet<string>
): string | null {
  const r = relojEn(ahora, timezone);
  const vispera =
    horario.enabled && r.hora >= horario.hasta && cerrados.has(addDaysISO(r.fecha, 1));
  if (!cerrados.has(r.fecha) && !vispera) return null;
  let dia = r.fecha;
  for (let i = 0; i < TOPE_DIAS; i++) {
    dia = addDaysISO(dia, 1);
    const semana = new Date(`${dia}T00:00:00Z`).getUTCDay();
    if (!cerrados.has(dia) && horario.dias.includes(semana)) return dia;
  }
  return null;
}

/** "lunes 4 de enero", para decírselo al cliente. */
export function diaEnPalabras(iso: string): string {
  return new Intl.DateTimeFormat("es-CO", {
    timeZone: "UTC",
    weekday: "long",
    day: "numeric",
    month: "long",
  })
    .format(new Date(`${iso}T00:00:00Z`))
    .replace(",", "");
}

/** Lo que se le antepone a las instrucciones del agente mientras dura el cierre. */
export function avisoDeCierre(regreso: string): string {
  const dia = diaEnPalabras(regreso);
  return [
    `EQUIPO EN DESCANSO (manda sobre todo lo que sigue): el equipo vuelve el ${dia}. Tú sí atiendes todos estos días.`,
    `- Demostraciones, sesiones y llamadas: solo desde el ${dia}. Donde estas instrucciones digan «hoy», «mañana» o «siguiente día hábil», cuenta desde el ${dia}, también para el paquete de 1.000 facturas. Ofrece los horarios que da la agenda, siempre con día y fecha.`,
    `- Donde digan que una persona escribe «en horario hábil», di «desde el ${dia}». No prometas que alguien del equipo hará algo antes: aplicar un descuento, recibir un pago, confirmar una sesión o dar soporte.`,
    `- Si pide una persona o hay que escalar: dile que el equipo le escribe por este chat desde el ${dia}, usa handoff para dejarlo anotado y ofrécele ayudarle tú o agendar. Después sigue contestando lo que pregunte, sin repetir el aviso ni volver a usar handoff por lo mismo.`,
    `- Menciona el descanso solo cuando haga falta: al ofrecer horarios, si piden una persona o si algo depende del equipo.`,
  ].join("\n");
}

/** Respuesta fija a un audio durante el cierre: el agente no lo oye. */
export function respuestaAudioEnCierre(regreso: string): string {
  return `¡Hola! Por aquí no puedo oír audios. ¿Me lo escribes y te ayudo de una vez? El equipo vuelve el ${diaEnPalabras(regreso)} y también lo va a escuchar.`;
}
