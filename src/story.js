import { formatIndianCurrency, formatPercent } from './normalizer.js';

/**
 * Generates a plain-English company story, YoY metrics, and year-by-year timeline.
 * Only computes YoY when comparable consecutive years exist and baseline > 0.
 */
export function buildCompanyStory(parsed, quality) {
  const { company, note } = parsed;
  const { deduplicated, canonicalAccounts, missingYears, findings } = quality;

  // Build chronological timeline of all deduplicated filings
  const timeline = [...deduplicated].sort((a, b) => {
    const ta = a._date.valid ? a._date.timestamp : Number.MAX_SAFE_INTEGER;
    const tb = b._date.valid ? b._date.timestamp : Number.MAX_SAFE_INTEGER;
    if (ta !== tb) return ta - tb;
    return a._index - b._index;
  });

  const latestAccount = canonicalAccounts.length > 0
    ? canonicalAccounts[canonicalAccounts.length - 1]
    : null;

  const previousAccount = canonicalAccounts.length > 1
    ? canonicalAccounts[canonicalAccounts.length - 2]
    : null;

  // Compute YoY only if consecutive years and positive baseline
  let latestRevYoY = null;
  if (
    latestAccount &&
    previousAccount &&
    previousAccount._fy.startYear + 1 === latestAccount._fy.startYear &&
    previousAccount._revInr > 0
  ) {
    latestRevYoY = ((latestAccount._revInr - previousAccount._revInr) / previousAccount._revInr) * 100;
  }

  const latestMargin =
    latestAccount && latestAccount._revInr > 0
      ? (latestAccount._profInr / latestAccount._revInr) * 100
      : null;

  // Build per-year chart series including missing-year gaps
  const chartSeries = [];
  for (let i = 0; i < canonicalAccounts.length; i++) {
    const curr = canonicalAccounts[i];
    if (i > 0) {
      const prevYear = canonicalAccounts[i - 1]._fy.startYear;
      for (let y = prevYear + 1; y < curr._fy.startYear; y++) {
        chartSeries.push({
          fy: `${y}-${String(y + 1).slice(-2)}`,
          missing: true,
          revenueInr: null,
          profitInr: null,
          yoyRevPct: null,
          filingId: null,
          note: 'No Accounts filed for this financial year.',
        });
      }
    }

    const prev = i > 0 ? canonicalAccounts[i - 1] : null;
    const isConsecutive = prev && prev._fy.startYear + 1 === curr._fy.startYear;
    const yoyRevPct =
      isConsecutive && prev._revInr > 0
        ? ((curr._revInr - prev._revInr) / prev._revInr) * 100
        : null;

    const hasAnomaly = findings.some((f) => f.id === `anomaly-${curr.id}`);
    const prevHasAnomaly = prev ? findings.some((f) => f.id === `anomaly-${prev.id}`) : false;
    const yoyFlagged = yoyRevPct !== null && (hasAnomaly || prevHasAnomaly);

    chartSeries.push({
      fy: curr._fy.label,
      missing: false,
      revenueInr: curr._revInr,
      profitInr: curr._profInr,
      marginPct: curr._revInr > 0 ? (curr._profInr / curr._revInr) * 100 : null,
      yoyRevPct,
      yoyFlagged,
      filingId: curr.id,
      filedDate: curr._date.iso || curr.filed,
      wasRevised: curr._wasRevised,
      hasAnomaly,
      unit: curr._unitCanonical,
    });
  }

  // Generate plain-English 60-second summary
  const summaryParagraphs = generateNarrative(company, deduplicated, canonicalAccounts, missingYears, findings);

  const latestSeriesItem = chartSeries.length > 0 ? chartSeries[chartSeries.length - 1] : null;
  const latestYoYFlagged = latestSeriesItem ? Boolean(latestSeriesItem.yoyFlagged) : false;

  return {
    company,
    note,
    latestAccount,
    latestMargin,
    latestRevYoY,
    latestYoYFlagged,
    chartSeries,
    timeline,
    summaryParagraphs,
    totalFilings: deduplicated.length,
    totalIssues: findings.length,
  };
}

function generateNarrative(company, filings, accounts, missingYears, findings) {
  if (filings.length === 0) {
    return ['No filings were found for this company.'];
  }

  const incorp = filings.find((f) => f.form.toLowerCase() === 'incorporation');
  const firstAcc = accounts[0];
  const lastAcc = accounts[accounts.length - 1];

  const parts = [];

  if (incorp) {
    const dirs = Array.isArray(incorp.directors) && incorp.directors.length > 0
      ? ` by ${incorp.directors.join(' and ')}`
      : '';
    const cap = typeof incorp.capital_inr === 'number'
      ? ` with ${formatIndianCurrency(incorp.capital_inr, { compact: false })} in initial capital`
      : '';
    parts.push(`${company} was incorporated on ${incorp._date.iso || incorp.filed}${dirs}${cap}.`);
  } else {
    parts.push(`${company} has ${filings.length} recorded MCA filings.`);
  }

  if (firstAcc && lastAcc && firstAcc.id !== lastAcc.id) {
    const profitState = lastAcc._profInr >= 0
      ? `a net profit of ${formatIndianCurrency(lastAcc._profInr)}`
      : `a net loss of ${formatIndianCurrency(Math.abs(lastAcc._profInr))}`;
    parts.push(
      `Reported revenue grew from ${formatIndianCurrency(firstAcc._revInr)} in FY ${firstAcc._fy.label} to ${formatIndianCurrency(lastAcc._revInr)} in FY ${lastAcc._fy.label}, with ${profitState} in the latest year.`
    );
  } else if (lastAcc) {
    parts.push(
      `The latest available accounts (FY ${lastAcc._fy.label}) report revenue of ${formatIndianCurrency(lastAcc._revInr)} and profit of ${formatIndianCurrency(lastAcc._profInr)}.`
    );
  }

  const highIssues = findings.filter((f) => f.severity === 'high').length;
  if (missingYears.length > 0 || highIssues > 0) {
    parts.push(
      `Our automated audit flagged ${findings.length} data-quality ${findings.length === 1 ? 'note' : 'notes'} (${highIssues} high-priority), including ${missingYears.length > 0 ? `missing accounts for FY ${missingYears.join(', ')} and ` : ''}anomalies preserved as filed for transparency.`
    );
  }

  return parts;
}
