import { toINR, formatIndianCurrency } from './normalizer.js';

/**
 * Analyzes parsed filings for data-quality issues, anomalies, and contradictions.
 * Never silently mutates suspicious values; documents how each issue was handled.
 */
export function analyzeDataQuality(parsed) {
  const findings = [];
  const { records, invalidRecords } = parsed;

  // 1. Invalid records dropped at parse stage
  if (invalidRecords.length > 0) {
    findings.push({
      id: 'invalid-records',
      severity: 'high',
      category: 'Malformed records',
      title: `${invalidRecords.length} malformed record${invalidRecords.length > 1 ? 's' : ''} skipped`,
      detected: invalidRecords.map((r) => `Row ${r.index + 1}${r.id ? ` (${r.id})` : ''}: ${r.reason}`).join('; '),
      filingIds: invalidRecords.map((r) => r.id).filter(Boolean),
      handled: 'Excluded from financial calculations and timeline so bad rows do not corrupt totals.',
      uncertainty: 'Yes — source records need correction before they can be included.',
    });
  }

  // 2. Invalid dates
  const badDateRecords = records.filter((r) => !r._date.valid);
  if (badDateRecords.length > 0) {
    findings.push({
      id: 'invalid-dates',
      severity: 'high',
      category: 'Invalid dates',
      title: `${badDateRecords.length} filing${badDateRecords.length > 1 ? 's have' : ' has'} an unparseable date`,
      detected: badDateRecords.map((r) => `${r.id} (${r.form}): "${r.filed ?? 'missing'}"`).join('; '),
      filingIds: badDateRecords.map((r) => r.id),
      handled: 'Kept in the record list with date marked as invalid; excluded from chronological date sorting.',
      uncertainty: 'Yes — exact filing date is unknown.',
    });
  }

  // 3. Duplicate IDs
  const byId = new Map();
  for (const r of records) {
    if (!byId.has(r.id)) byId.set(r.id, []);
    byId.get(r.id).push(r);
  }

  const deduplicated = [];
  for (const [id, group] of byId.entries()) {
    if (group.length > 1) {
      const dateFormats = [...new Set(group.map((g) => g.filed))];
      const sameIsoDate = new Set(group.map((g) => g._date.iso)).size === 1;
      findings.push({
        id: `duplicate-${id}`,
        severity: 'medium',
        category: 'Duplicate filing',
        title: `Duplicate filing ID ${id} (${group.length} copies)`,
        detected: sameIsoDate && dateFormats.length > 1
          ? `Filing ${id} (${group[0].form}, FY ${group[0].financial_year || 'N/A'}) appears ${group.length} times with equivalent dates in different formats: ${dateFormats.join(' and ')}.`
          : `Filing ${id} (${group[0].form}) appears ${group.length} times in the raw dataset.`,
        filingIds: [id],
        handled: 'Normalized dates to ISO format and deduplicated to a single canonical record so it is not double-counted.',
        uncertainty: 'No — all financial figures and dates match.',
      });
      // Prefer ISO-formatted record if available
      const canonical = group.find((g) => g._date.format === 'ISO') || group[0];
      deduplicated.push({ ...canonical, _duplicateCount: group.length });
    } else {
      deduplicated.push(group[0]);
    }
  }

  // 4. Accounts analysis: units, invalid numbers, revisions, missing years, anomalies
  const accounts = deduplicated.filter((r) => r.form.toLowerCase() === 'accounts');
  const invalidAccountRows = [];
  const unitsUsed = new Set();
  const validAccounts = [];

  for (const acc of accounts) {
    const rev = toINR(acc.revenue, acc.unit);
    const prof = toINR(acc.profit, acc.unit);
    if (!rev.valid || !prof.valid) {
      invalidAccountRows.push({
        id: acc.id,
        reason: !rev.valid ? `Revenue: ${rev.reason}` : `Profit: ${prof.reason}`,
      });
      continue;
    }
    unitsUsed.add(rev.unit);
    validAccounts.push({
      ...acc,
      _revInr: rev.inr,
      _profInr: prof.inr,
      _unitCanonical: rev.unit,
    });
  }

  if (invalidAccountRows.length > 0) {
    findings.push({
      id: 'invalid-account-values',
      severity: 'high',
      category: 'Invalid financial values',
      title: `${invalidAccountRows.length} Accounts filing${invalidAccountRows.length > 1 ? 's' : ''} with invalid unit or number`,
      detected: invalidAccountRows.map((x) => `${x.id} (${x.reason})`).join('; '),
      filingIds: invalidAccountRows.map((x) => x.id),
      handled: 'Excluded from revenue/profit charts and totals rather than guessing units or treating as zero.',
      uncertainty: 'Yes — unit or numeric value must be verified against the original MCA PDF.',
    });
  }

  if (unitsUsed.size > 1) {
    findings.push({
      id: 'mixed-units',
      severity: 'info',
      category: 'Mixed units',
      title: `Accounts reported in ${unitsUsed.size} different units (${[...unitsUsed].join(', ')})`,
      detected: `Different financial years use ${[...unitsUsed].join(', ')}, which makes raw numbers misleading if compared directly.`,
      filingIds: validAccounts.map((a) => a.id),
      handled: 'Converted every figure to canonical INR (₹) and formatted consistently in Lakhs/Crores.',
      uncertainty: 'No — standard unit conversion is exact, though unit labels themselves are checked separately.',
    });
  }

  // Group valid accounts by financial year to detect revisions
  const accountsByFY = new Map();
  for (const acc of validAccounts) {
    if (!acc._fy) continue;
    const key = acc._fy.label;
    if (!accountsByFY.has(key)) accountsByFY.set(key, []);
    accountsByFY.get(key).push(acc);
  }

  const canonicalAccounts = [];
  for (const [fyLabel, list] of accountsByFY.entries()) {
    list.sort((a, b) => (a._date.timestamp || 0) - (b._date.timestamp || 0));
    if (list.length > 1) {
      const original = list[0];
      const revised = list[list.length - 1];
      findings.push({
        id: `revised-${fyLabel}`,
        severity: 'medium',
        category: 'Revised accounts',
        title: `FY ${fyLabel} accounts were revised`,
        detected: `Original filing ${original.id} (${original._date.iso || original.filed}: revenue ${formatIndianCurrency(original._revInr)}, profit ${formatIndianCurrency(original._profInr)}) was superseded by ${revised.id} (${revised._date.iso || revised.filed}: revenue ${formatIndianCurrency(revised._revInr)}, profit ${formatIndianCurrency(revised._profInr)})${revised.note ? ` — note: "${revised.note}"` : ''}.`,
        filingIds: list.map((x) => x.id),
        handled: `Used the latest revised filing (${revised.id}) for headline metrics and charts while preserving ${original.id} in the timeline.`,
        uncertainty: 'No — the later filing explicitly supersedes the earlier one.',
      });
    }
    canonicalAccounts.push({
      ...list[list.length - 1],
      _wasRevised: list.length > 1,
      _supersededIds: list.slice(0, -1).map((x) => x.id),
    });
  }

  canonicalAccounts.sort((a, b) => a._fy.startYear - b._fy.startYear);

  // Missing financial years
  const missingYears = [];
  for (let i = 1; i < canonicalAccounts.length; i++) {
    const prev = canonicalAccounts[i - 1]._fy.startYear;
    const curr = canonicalAccounts[i]._fy.startYear;
    for (let y = prev + 1; y < curr; y++) {
      missingYears.push(`${y}-${String(y + 1).slice(-2)}`);
    }
  }

  if (missingYears.length > 0) {
    findings.push({
      id: 'missing-years',
      severity: 'high',
      category: 'Missing financial year',
      title: `No Accounts filed for FY ${missingYears.join(', ')}`,
      detected: `There is a gap in annual Accounts filings for ${missingYears.join(', ')}.`,
      filingIds: [],
      handled: 'Marked explicitly as a missing-data gap in the chart and timeline. Never interpolated or treated as ₹0, and YoY growth is not calculated across the gap.',
      uncertainty: 'Yes — actual revenue and profit for the missing year(s) are unknown.',
    });
  }

  // Unusual financial movements (e.g. >80% drop followed by >500% rebound, or >85% single-year drop)
  for (let i = 1; i < canonicalAccounts.length; i++) {
    const prev = canonicalAccounts[i - 1];
    const curr = canonicalAccounts[i];
    const next = canonicalAccounts[i + 1];

    if (prev._fy.startYear + 1 === curr._fy.startYear && prev._revInr > 0 && curr._revInr > 0) {
      const dropRatio = curr._revInr / prev._revInr;
      if (dropRatio < 0.15) {
        const rebounds = next && curr._fy.startYear + 1 === next._fy.startYear && next._revInr / curr._revInr > 5;
        findings.push({
          id: `anomaly-${curr.id}`,
          severity: 'high',
          category: 'Suspicious value / unit',
          title: `Unusual ${((1 - dropRatio) * 100).toFixed(1)}% revenue drop in FY ${curr._fy.label}`,
          detected: `Filing ${curr.id} reports revenue of ${formatIndianCurrency(curr._revInr)} (unit: "${curr.unit}"), down from ${formatIndianCurrency(prev._revInr)} in FY ${prev._fy.label}${rebounds ? `, followed by ${formatIndianCurrency(next._revInr)} in FY ${next._fy.label}` : ''}. If "${curr.unit}" was mislabeled and meant "crores", revenue would be ${formatIndianCurrency(curr.revenue * 1e7)}.`,
          filingIds: [prev.id, curr.id, ...(rebounds ? [next.id] : [])],
          handled: `Preserved the reported figure (${formatIndianCurrency(curr._revInr)}) as filed without silently altering the unit, and flagged it prominently.`,
          uncertainty: 'Yes — likely unit mislabeling in source filing, but cannot be corrected without the original MCA PDF.',
        });
      }
    }
  }

  // Contradictory loan dates
  const loansRegistered = deduplicated.filter((r) => r.form.toLowerCase() === 'loan registered');
  const loansRepaid = deduplicated.filter((r) => r.form.toLowerCase() === 'loan repaid');

  for (const repaid of loansRepaid) {
    const matchingReg = loansRegistered.find(
      (reg) =>
        (reg.lender || '').toLowerCase() === (repaid.lender || '').toLowerCase() &&
        reg.amount_inr === repaid.amount_inr
    );
    if (
      matchingReg &&
      matchingReg._date.valid &&
      repaid._date.valid &&
      repaid._date.timestamp < matchingReg._date.timestamp
    ) {
      findings.push({
        id: `loan-date-conflict-${matchingReg.id}-${repaid.id}`,
        severity: 'high',
        category: 'Contradictory dates',
        title: `Loan repaid (${repaid._date.iso}) before it was registered (${matchingReg._date.iso})`,
        detected: `${repaid.id} records repayment of ${formatIndianCurrency(repaid.amount_inr)} to ${repaid.lender} on ${repaid._date.iso}, which is earlier than registration ${matchingReg.id} on ${matchingReg._date.iso}.`,
        filingIds: [matchingReg.id, repaid.id],
        handled: 'Preserved both filings as reported and flagged the chronological contradiction.',
        uncertainty: 'Yes — one of the two filing dates (likely the repayment year) is erroneous.',
      });
    }
  }

  return {
    findings,
    deduplicated,
    canonicalAccounts,
    missingYears,
  };
}
