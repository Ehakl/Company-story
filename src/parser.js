/**
 * Parsing, structural validation, and date normalization for MCA filings.
 * Never mutates the original input; returns structured records and parse issues.
 */

export function parseDate(rawDate) {
  if (typeof rawDate !== 'string' || !rawDate.trim()) {
    return { valid: false, iso: null, timestamp: null, raw: rawDate, format: 'missing' };
  }
  const trimmed = rawDate.trim();

  // ISO: YYYY-MM-DD
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) {
    const [, y, m, d] = match;
    return validateCalendarDate(Number(y), Number(m), Number(d), trimmed, 'ISO');
  }

  // Indian/UK: DD/MM/YYYY or DD-MM-YYYY
  match = /^(\d{2})[/-](\d{2})[/-](\d{4})$/.exec(trimmed);
  if (match) {
    const [, d, m, y] = match;
    return validateCalendarDate(Number(y), Number(m), Number(d), trimmed, 'DMY');
  }

  return { valid: false, iso: null, timestamp: null, raw: rawDate, format: 'unknown' };
}

function validateCalendarDate(year, month, day, raw, format) {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, iso: null, timestamp: null, raw, format };
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { valid: false, iso: null, timestamp: null, raw, format };
  }
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { valid: true, iso, timestamp: date.getTime(), raw, format };
}

export function parseFinancialYear(fy) {
  if (fy === null || fy === undefined) return null;
  if (typeof fy !== 'string') return null;
  const match = /^(\d{4})-(\d{2,4})$/.exec(fy.trim());
  if (!match) return null;
  const startYear = Number(match[1]);
  const endPart = match[2].length === 2 ? Number(String(startYear).slice(0, 2) + match[2]) : Number(match[2]);
  if (endPart !== startYear + 1) return null;
  return {
    label: `${startYear}-${String(endPart).slice(-2)}`,
    startYear,
    endYear: endPart,
  };
}

export function parseFilingsInput(input) {
  let data = input;
  if (typeof input === 'string') {
    if (!input.trim()) {
      return { ok: false, error: 'Input is empty. Please provide a valid JSON object with a "filings" array.' };
    }
    try {
      data = JSON.parse(input);
    } catch (err) {
      return { ok: false, error: `Invalid JSON: ${err.message}` };
    }
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Expected a JSON object containing "company" and "filings".' };
  }

  if (!Array.isArray(data.filings)) {
    return { ok: false, error: 'Missing or invalid "filings" array in JSON.' };
  }

  const company = typeof data.company === 'string' && data.company.trim()
    ? data.company.trim()
    : 'Unnamed Company';

  const note = typeof data.note === 'string' ? data.note.trim() : '';

  const validRecords = [];
  const invalidRecords = [];

  data.filings.forEach((raw, index) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      invalidRecords.push({ index, id: null, reason: 'Record is not a JSON object.' });
      return;
    }

    const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `ROW_${index + 1}`;
    const form = typeof raw.form === 'string' && raw.form.trim() ? raw.form.trim() : null;
    if (!form) {
      invalidRecords.push({ index, id, reason: 'Missing "form" type.' });
      return;
    }

    const parsedDate = parseDate(raw.filed);
    const parsedFY = parseFinancialYear(raw.financial_year);

    validRecords.push({
      ...raw,
      id,
      form,
      _index: index,
      _date: parsedDate,
      _fy: parsedFY,
    });
  });

  return {
    ok: true,
    company,
    note,
    records: validRecords,
    invalidRecords,
    totalRawCount: data.filings.length,
  };
}
