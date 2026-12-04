export function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function normalizeHeader(value: string): string {
  return stripAccents(value.replace(/^\uFEFF/, ''))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeChaveSiga(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/\s+/g, '').toUpperCase();
}

export function extractNumeroNE(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/(\d{4})\s*NE\s*(\d+)/i);
  if (!match) return null;
  return `${match[1]}NE${match[2]}`.toUpperCase();
}

export function extractNumeroNL(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/(\d{4})\s*NL\s*(\d+)/i);
  if (!match) return null;
  return `${match[1]}NL${match[2]}`.toUpperCase();
}

export function parseBRNumber(value: string | number | null | undefined): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (!value) return null;

  let text = value.trim();
  if (!text) return null;

  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negative = true;
    text = text.slice(1, -1).trim();
  }

  text = text.replace(/R\$/gi, '').replace(/\s+/g, '');
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }

  if (!text) return null;

  let normalized = text;
  if (text.includes(',')) {
    // Formato brasileiro: 1.234,56 ou 1234,56
    if (!/^\d{1,3}(\.\d{3})*,\d+$|^\d+,\d+$/.test(text)) {
      return null;
    }
    normalized = text.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(text)) {
    // Formato milhar sem decimais: 1.234
    normalized = text.replace(/\./g, '');
  } else if (!/^\d+(\.\d+)?$/.test(text)) {
    return null;
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  return negative ? -parsed : parsed;
}

export function parseBRDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.trim();
  if (!text) return null;

  // Remove parte de horário se existir (DD/MM/YYYY HH:mm:ss ou ISO T...)
  const datePart = text.split(/[T\s]/)[0];

  let year: number;
  let month: number;
  let day: number;

  const brMatch = datePart.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  const isoMatch = datePart.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);

  if (brMatch) {
    day = Number(brMatch[1]);
    month = Number(brMatch[2]);
    year = Number(brMatch[3]);
  } else if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else {
    return null;
  }

  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function extractCNPJ(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 14) return digits;
  const match = value.match(/(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/);
  if (match) {
    const clean = match[1].replace(/\D/g, '');
    if (clean.length === 14) return clean;
  }
  return null;
}

export function formatYearFromISO(isoDate: string): string {
  return isoDate.slice(0, 4);
}

export function formatCompetenciaMesAno(isoDate: string): string {
  const [year, month] = isoDate.split('-');
  return `${month}/${year}`;
}
