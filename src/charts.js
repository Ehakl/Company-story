import { formatIndianCurrency, formatPercent } from './normalizer.js';

/**
 * Renders an accessible, interactive SVG chart for Revenue & Profit/Loss by financial year.
 */
export function renderFinancialChart(container, chartSeries, selectedIndex, onSelect, mode = 'both') {
  if (!chartSeries || chartSeries.length === 0) {
    container.innerHTML = '<p class="section-sub">No Accounts filings available to chart.</p>';
    return;
  }

  const width = Math.max(580, chartSeries.length * 76 + 80);
  const height = 270;
  const padLeft = 64;
  const padRight = 24;
  const padTop = 28;
  const padBottom = 46;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const values = chartSeries.flatMap((d) => {
    if (d.missing) return [0];
    if (mode === 'revenue') return [d.revenueInr || 0, 0];
    if (mode === 'profit') return [d.profitInr || 0, 0];
    return [d.revenueInr || 0, d.profitInr || 0, 0];
  });
  const maxVal = Math.max(...values, 1);
  const minVal = Math.min(...values, 0);
  const range = maxVal - minVal || 1;

  const yFor = (val) => padTop + ((maxVal - val) / range) * plotH;
  const zeroY = yFor(0);

  const slotW = plotW / chartSeries.length;
  const barW = Math.min(22, Math.max(12, slotW * 0.28));

  const gridLines = [maxVal, maxVal / 2, 0, ...(minVal < 0 ? [minVal] : [])]
    .map((v) => {
      const y = yFor(v);
      return `
        <line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}"
          stroke="${v === 0 ? '#143628' : '#e2ddd2'}" stroke-width="${v === 0 ? 1.2 : 1}"
          stroke-dasharray="${v === 0 ? '' : '3,3'}" />
        <text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#466155">
          ${formatIndianCurrency(v, { compact: true, decimals: 0 })}
        </text>
      `;
    })
    .join('');

  const bars = chartSeries
    .map((d, idx) => {
      const cx = padLeft + idx * slotW + slotW / 2;
      const isSelected = idx === selectedIndex;

      if (d.missing) {
        return `
          <g class="year-bar-group ${isSelected ? 'is-selected' : ''}" data-index="${idx}"
             tabindex="0" role="button" aria-label="FY ${d.fy}: No Accounts filed">
            <rect class="bar-bg" x="${cx - slotW * 0.42}" y="${padTop}" width="${slotW * 0.84}" height="${plotH}" rx="6" fill="transparent" />
            <rect x="${cx - barW}" y="${padTop + 12}" width="${barW * 2}" height="${plotH - 24}"
              fill="none" stroke="#92400e" stroke-dasharray="4,4" rx="4" />
            <text x="${cx}" y="${padTop + plotH / 2}" text-anchor="middle" font-size="10" fill="#92400e" font-weight="600">No data</text>
            <text x="${cx}" y="${height - 16}" text-anchor="middle" font-size="11" fill="#92400e" font-weight="600">${d.fy}</text>
          </g>
        `;
      }

      const revY = yFor(Math.max(0, d.revenueInr));
      const revH = Math.max(2, Math.abs(zeroY - revY));

      const profVal = d.profitInr;
      const profY = profVal >= 0 ? yFor(profVal) : zeroY;
      const profH = Math.max(2, Math.abs(yFor(profVal) - zeroY));
      const profColor = profVal >= 0 ? '#5a9a78' : '#b91c1c';

      const revBar = mode !== 'profit'
        ? `<rect x="${mode === 'revenue' ? cx - barW / 2 : cx - barW - 2}" y="${revY}" width="${barW}" height="${revH}" rx="3" fill="#143628" />`
        : '';
      const profBar = mode !== 'revenue'
        ? `<rect x="${mode === 'profit' ? cx - barW / 2 : cx + 2}" y="${profY}" width="${barW}" height="${profH}" rx="3" fill="${profColor}" />`
        : '';

      return `
        <g class="year-bar-group ${isSelected ? 'is-selected' : ''}" data-index="${idx}"
           tabindex="0" role="button"
           aria-label="FY ${d.fy}: Revenue ${formatIndianCurrency(d.revenueInr)}, Profit ${formatIndianCurrency(d.profitInr)}">
          <rect class="bar-bg" x="${cx - slotW * 0.44}" y="${padTop}" width="${slotW * 0.88}" height="${plotH}" rx="6" fill="transparent" />
          ${revBar}
          ${profBar}
          ${d.hasAnomaly ? `<circle cx="${cx}" cy="${padTop + 8}" r="4" fill="#92400e"><title>Flagged anomaly</title></circle>` : ''}
          <text x="${cx}" y="${height - 14}" text-anchor="middle" font-size="13" fill="#143628" font-weight="${isSelected ? '700' : '600'}">${d.fy}</text>
        </g>
      `;
    })
    .join('');

  container.innerHTML = `
    <div class="chart-scroll">
      <svg class="chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Revenue and profit by financial year">
        ${gridLines}
        ${bars}
      </svg>
    </div>
  `;

  container.querySelectorAll('.year-bar-group').forEach((el) => {
    const idx = Number(el.getAttribute('data-index'));
    el.addEventListener('click', () => onSelect(idx));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onSelect(idx);
      }
    });
  });
}

export function renderSelectedYearPanel(panel, item) {
  if (!item) {
    panel.innerHTML = '';
    return;
  }
  if (item.missing) {
    panel.innerHTML = `
      <div>
        <h3>FY ${item.fy} — Missing Accounts</h3>
        <p class="section-sub">${item.note} Figures are not interpolated or assumed to be zero.</p>
      </div>
      <span class="badge badge-high">Missing Year</span>
    `;
    return;
  }

  const yoyText = item.yoyRevPct !== null
    ? `${formatPercent(item.yoyRevPct)}${item.yoyFlagged ? ' (anomaly-affected)' : ''}`
    : 'N/A (no prior consecutive year)';
  const marginText = item.marginPct !== null ? `${item.marginPct.toFixed(1)}%` : '—';

  panel.innerHTML = `
    <div>
      <h3>FY ${item.fy} ${item.wasRevised ? '<span class="badge badge-medium">Revised</span>' : ''} ${item.hasAnomaly ? '<span class="badge badge-high">Anomaly Flagged</span>' : ''}</h3>
      <p class="section-sub">Filing <button type="button" class="filing-link" data-filing-id="${item.filingId}">${item.filingId}</button> · Filed ${item.filedDate} · Reported in ${item.unit}</p>
    </div>
    <div class="selected-year-stats">
      <div><strong>Revenue:</strong> ${formatIndianCurrency(item.revenueInr)}</div>
      <div><strong>Profit:</strong> ${formatIndianCurrency(item.profitInr)}</div>
      <div><strong>Margin:</strong> ${marginText}</div>
      <div><strong>YoY Rev:</strong> ${yoyText}</div>
    </div>
  `;
}
