/**
 * Utilidades centralizadas para manejo de fechas calendario (columnas DATE YYYY-MM-DD)
 * en la zona horaria oficial de Argentina / Funes (America/Argentina/Buenos_Aires, UTC-3).
 *
 * Evita cortes anticipados a las 21:00 hs ART (por uso de UTC) y desplazamientos de -1 día
 * al parsear strings YYYY-MM-DD como medianoche UTC en el navegador o servidor.
 */

export const ARGENTINA_TIMEZONE = 'America/Argentina/Buenos_Aires';

const ISO_DATE_PREFIX_REGEX = /^(\d{4})-(\d{2})-(\d{2})/;

/**
 * Extrae la porción YYYY-MM-DD de una fecha ISO o DATE.
 */
export function extractDateOnlyISO(fechaIso?: string | null): string | null {
  if (!fechaIso || typeof fechaIso !== 'string') return null;
  const match = fechaIso.trim().match(ISO_DATE_PREFIX_REGEX);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * Devuelve la fecha calendario actual en Argentina en formato YYYY-MM-DD.
 */
export function getTodayArgentinaISO(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: ARGENTINA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = formatter.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (year && month && day) {
    return `${year}-${month}-${day}`;
  }

  return formatter.format(now);
}

/**
 * Convierte un string YYYY-MM-DD a milisegundos UTC de esa fecha calendario pura.
 */
function parseDateOnlyToUtcMs(dateIso: string): number | null {
  const clean = extractDateOnlyISO(dateIso);
  if (!clean) return null;
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return null;
  return Date.UTC(y, m - 1, d);
}

/**
 * Suma (o resta) días calendario a una fecha YYYY-MM-DD (por defecto, hoy en Argentina).
 */
export function addDaysArgentinaISO(days: number, fromIso?: string | null): string {
  const baseIso = extractDateOnlyISO(fromIso) ?? getTodayArgentinaISO();
  const baseMs = parseDateOnlyToUtcMs(baseIso);
  if (baseMs === null) {
    return getTodayArgentinaISO();
  }

  const target = new Date(baseMs + days * 24 * 60 * 60 * 1000);
  const y = target.getUTCFullYear();
  const m = String(target.getUTCMonth() + 1).padStart(2, '0');
  const d = String(target.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Indica si una fecha límite (DATE YYYY-MM-DD) ya venció respecto al día actual en Argentina.
 * Una oferta cuya fecha_limite es igual a hoy sigue vigente hasta las 23:59 hs ART.
 */
export function isFechaLimiteVencida(
  fechaLimite?: string | null,
  todayIso?: string
): boolean {
  const cleanLimit = extractDateOnlyISO(fechaLimite);
  if (!cleanLimit) return false;
  const hoy = extractDateOnlyISO(todayIso) ?? getTodayArgentinaISO();
  return cleanLimit < hoy;
}

/**
 * Calcula la cantidad entera de días calendario restantes hasta una fecha límite.
 * - 0: vence hoy
 * - > 0: días restantes
 * - < 0: días transcurridos desde el vencimiento
 * - null: sin fecha límite
 */
export function getDiasRestantesFechaLimite(
  fechaLimite?: string | null,
  todayIso?: string
): number | null {
  const cleanLimit = extractDateOnlyISO(fechaLimite);
  if (!cleanLimit) return null;

  const hoy = extractDateOnlyISO(todayIso) ?? getTodayArgentinaISO();
  const limitMs = parseDateOnlyToUtcMs(cleanLimit);
  const hoyMs = parseDateOnlyToUtcMs(hoy);
  if (limitMs === null || hoyMs === null) return null;

  return Math.round((limitMs - hoyMs) / (24 * 60 * 60 * 1000));
}

/**
 * Formatea una fecha calendario (YYYY-MM-DD) en español de Argentina sin corrimiento de -1 día.
 */
export function formatDateOnlyAR(
  fechaIso?: string | null,
  options?: Intl.DateTimeFormatOptions
): string {
  const clean = extractDateOnlyISO(fechaIso);
  if (!clean) return '';

  const [y, m, d] = clean.split('-').map(Number);
  // Usar mediodía UTC garantiza la misma fecha calendario en cualquier zona horaria (incluida ART)
  const safeDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return safeDate.toLocaleDateString('es-AR', {
    timeZone: ARGENTINA_TIMEZONE,
    ...options,
  });
}
