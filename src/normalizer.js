/**
 * Financial unit normalization and Indian currency formatting.
 * Supports rupees, lakhs, and crores consistently.
 */

const UNIT_MULTIPLIERS = {
  rupee: 1,
  rupees: 1,
  inr: 1,
  lakh: 1e5,
  lakhs: 1e5,
  lac: 1e5,
  lacs: 1e5,
  crore: 1e7,
  crores: 1e7,
  cr: 1e7,
};

export function normalizeUnit(unit) {
  if (typeof unit !== 'string' || !unit.trim()) {
    return { valid: false, canonical: null, multiplier: null, raw: unit };
  }
  const key = unit.trim().toLowerCase();
  const multiplier = UNIT_MULTIPLIERS[key];
  if (!multiplier) {
    return { valid: false, canonical: null, multiplier: null, raw: unit };
  }
  const canonical = multiplier === 1 ? 'rupees' : multiplier === 1e5 ? 'lakhs' : 'crores';
  return { valid: true, canonical, multiplier, raw: unit };
}

export function toINR(value, unit) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { valid: false, inr: null, lakhs: null, reason: 'Non-numeric value' };
  }
  const unitInfo = normalizeUnit(unit);
  if (!unitInfo.valid) {
    return { valid: false, inr: null, lakhs: null, reason: `Unknown unit "${unit}"` };
  }
  const inr = Math.round(value * unitInfo.multiplier * 100) / 100;
  return {
    valid: true,
    inr,
    lakhs: inr / 1e5,
    crores: inr / 1e7,
    unit: unitInfo.canonical,
  };
}

/**
 * Formats an INR amount using Indian numbering (lakhs / crores) for readability.
 */
export function formatIndianCurrency(inr, { compact = true, decimals = 2 } = {}) {
  if (typeof inr !== 'number' || !Number.isFinite(inr)) return '—';
  const sign = inr < 0 ? '-' : '';
  const abs = Math.abs(inr);

  if (compact) {
    if (abs >= 1e7) {
      return `${sign}₹${(abs / 1e7).toFixed(decimals)} Cr`;
    }
    if (abs >= 1e5) {
      return `${sign}₹${(abs / 1e5).toFixed(decimals)} L`;
    }
  }

  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

export function formatPercent(value, decimals = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}%`;
}
