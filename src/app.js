import { parseFilingsInput } from './parser.js';
import { formatIndianCurrency, formatPercent, toINR } from './normalizer.js';
import { analyzeDataQuality } from './quality.js';
import { buildCompanyStory } from './story.js';
import { renderFinancialChart, renderSelectedYearPanel } from './charts.js';

const DEFAULT_DATA_URL = './data/filings.json';

let currentStory = null;
let selectedYearIndex = 0;
let chartMode = 'both';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderApp(story) {
  currentStory = story;
  selectedYearIndex = Math.max(0, story.chartSeries.length - 1);

  const root = document.getElementById('app-root');
  const latest = story.latestAccount;

  const revDisplay = latest ? formatIndianCurrency(latest._revInr) : 'No accounts';
  const profDisplay = latest ? formatIndianCurrency(latest._profInr) : '—';
  const isLoss = latest && latest._profInr < 0;
  const marginDisplay = story.latestMargin !== null ? `${story.latestMargin.toFixed(1)}%` : '—';
  const yoyDisplay = story.latestRevYoY !== null
    ? (story.latestYoYFlagged ? 'Growth needs review' : `${formatPercent(story.latestRevYoY)} YoY`)
    : 'No prior-year comparison';

  root.innerHTML = `
    <section class="hero" aria-labelledby="company-heading">
      <div class="eyebrow">MCA Filing Story · ${story.totalFilings} Canonical Filings</div>
      <h1 id="company-heading" class="company-title">${escapeHtml(story.company)}</h1>
      <div class="story-lead">
        ${story.summaryParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('')}
      </div>
    </section>

    <section class="kpi-grid" aria-label="Latest financial highlights">
      <article class="kpi-card">
        <div class="kpi-label">Latest Revenue</div>
        <div class="kpi-value">${escapeHtml(revDisplay)}</div>
        <div class="kpi-sub">${latest ? `FY ${escapeHtml(latest._fy.label)} · ${escapeHtml(yoyDisplay)}` : 'No Accounts filed'}</div>
      </article>
      <article class="kpi-card">
        <div class="kpi-label">Latest Net Profit</div>
        <div class="kpi-value ${isLoss ? 'is-loss' : ''}">${escapeHtml(profDisplay)}</div>
        <div class="kpi-sub">${latest ? `Filing <button type="button" class="filing-link" data-filing-id="${escapeHtml(latest.id)}">${escapeHtml(latest.id)}</button>` : '—'}</div>
      </article>
      <article class="kpi-card">
        <div class="kpi-label">Net Margin</div>
        <div class="kpi-value">${escapeHtml(marginDisplay)}</div>
        <div class="kpi-sub">${latest ? `Reported in ${escapeHtml(latest._unitCanonical)}` : '—'}</div>
      </article>
      <article class="kpi-card">
        <div class="kpi-label">Data-Quality Notes</div>
        <div class="kpi-value">${story.totalIssues}</div>
        <div class="kpi-sub">Issues detected &amp; documented</div>
      </article>
    </section>

    <section class="section" aria-labelledby="chart-heading">
      <div class="section-header">
        <h2 id="chart-heading" class="section-title">Revenue &amp; Profit by Financial Year</h2>
        <p class="section-sub">Select any year bar to inspect exact figures and filing details.</p>
      </div>
      <div class="chart-card">
        <div class="chart-controls">
          <div class="chart-legend" aria-hidden="true">
            <span class="legend-item"><span class="swatch swatch-rev"></span> Revenue</span>
            <span class="legend-item"><span class="swatch swatch-prof"></span> Profit</span>
            <span class="legend-item"><span class="swatch swatch-loss"></span> Loss</span>
            <span class="legend-item"><span class="swatch swatch-warn"></span> Flagged / Missing</span>
          </div>
          <div class="segmented-group" role="group" aria-label="Chart metric mode">
            <button type="button" class="seg-btn ${chartMode === 'both' ? 'is-active' : ''}" data-mode="both">Both</button>
            <button type="button" class="seg-btn ${chartMode === 'revenue' ? 'is-active' : ''}" data-mode="revenue">Revenue</button>
            <button type="button" class="seg-btn ${chartMode === 'profit' ? 'is-active' : ''}" data-mode="profit">Profit</button>
          </div>
        </div>
        <div id="chart-container"></div>
        <div id="selected-year-panel" class="selected-year-panel" aria-live="polite"></div>
      </div>
    </section>

    <section class="section" aria-labelledby="quality-heading">
      <div class="section-header">
        <h2 id="quality-heading" class="section-title">Data-Quality Intelligence</h2>
        <p class="section-sub">Problems found in the raw filings and how we handled them.</p>
      </div>
      ${renderQualitySection(story)}
    </section>

    <section class="section" aria-labelledby="timeline-heading">
      <div class="section-header">
        <h2 id="timeline-heading" class="section-title">Year-by-Year Company Timeline</h2>
        <p class="section-sub">Every filing in chronological order, including missing-year gaps.</p>
      </div>
      ${renderTimeline(story)}
    </section>

    <section class="section" aria-labelledby="methodology-heading">
      <div class="section-header">
        <h2 id="methodology-heading" class="section-title">Source &amp; Methodology</h2>
      </div>
      <div class="methodology-card">
        <strong>How this story is built:</strong>
        <ul>
          <li>All figures are normalized to Indian Rupees (₹) from <code>rupees</code>, <code>lakhs</code>, and <code>crores</code> without altering suspicious source values.</li>
          <li>Duplicate filing IDs are deduplicated; revised accounts supersede earlier filings for headline metrics while keeping history visible.</li>
          <li>Missing financial years are shown as explicit gaps—never interpolated or treated as ₹0—and YoY growth is only computed across consecutive years with positive baselines.</li>
        </ul>
      </div>
    </section>
  `;

  const chartContainer = document.getElementById('chart-container');
  const selectedPanel = document.getElementById('selected-year-panel');

  const updateSelection = (idx) => {
    selectedYearIndex = idx;
    renderFinancialChart(chartContainer, story.chartSeries, selectedYearIndex, updateSelection, chartMode);
    renderSelectedYearPanel(selectedPanel, story.chartSeries[selectedYearIndex]);
  };

  root.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      chartMode = btn.getAttribute('data-mode');
      root.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('is-active', b === btn));
      updateSelection(selectedYearIndex);
    });
  });

  root.querySelectorAll('[data-jump-fy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fy = btn.getAttribute('data-jump-fy');
      const idx = story.chartSeries.findIndex((s) => s.fy === fy);
      if (idx >= 0) {
        updateSelection(idx);
        document.getElementById('chart-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  updateSelection(selectedYearIndex);
}

function renderQualitySection(story) {
  const list = story._findings || [];
  if (story.totalFilings === 0) {
    return '<p class="section-sub">No filings available to assess.</p>';
  }
  if (list.length === 0) {
    return '<p class="section-sub">No data-quality issues detected in this dataset.</p>';
  }
  return `
    <div class="quality-grid">
      ${list
        .map((f) => {
          const idButtons = f.filingIds.length > 0
            ? f.filingIds.map((id) => `<button type="button" class="filing-link" data-filing-id="${escapeHtml(id)}">${escapeHtml(id)}</button>`).join(' ')
            : 'Gap';
          const fyMatch = /\b(\d{4}-\d{2})\b/.exec(f.title) || /\b(\d{4}-\d{2})\b/.exec(f.detected);
          const jumpBtn = fyMatch && story.chartSeries.some((s) => s.fy === fyMatch[1])
            ? `<button type="button" class="btn-text" data-jump-fy="${escapeHtml(fyMatch[1])}">Show FY ${escapeHtml(fyMatch[1])} in chart →</button>`
            : '';
          return `
        <article class="quality-card">
          <div class="quality-card-top">
            <span class="badge badge-${escapeHtml(f.severity)}">${escapeHtml(f.category)}</span>
            <span class="timeline-date">${idButtons}</span>
          </div>
          <h3>${escapeHtml(f.title)}</h3>
          <p class="quality-detail">${escapeHtml(f.detected)}</p>
          <div class="quality-meta">
            <div><strong>Handled:</strong> ${escapeHtml(f.handled)}</div>
            <div><strong>Uncertainty:</strong> ${escapeHtml(f.uncertainty)}</div>
            ${jumpBtn ? `<div>${jumpBtn}</div>` : ''}
          </div>
        </article>
      `;
        })
        .join('')}
    </div>
  `;
}

function renderTimeline(story) {
  if (story.timeline.length === 0) {
    return '<p class="section-sub">No filings to display.</p>';
  }

  // Group filings by financial year (or calendar year when financial_year is null)
  const groups = new Map();
  for (const f of story.timeline) {
    const key = f._fy ? `FY ${f._fy.label}` : (f._date.valid ? `${f._date.iso.slice(0, 4)} (Corporate Events)` : 'Undated Events');
    const sortKey = f._fy ? f._fy.startYear * 10 + 1 : (f._date.valid ? Number(f._date.iso.slice(0, 4)) * 10 : 99999);
    if (!groups.has(key)) groups.set(key, { key, sortKey, fyStart: f._fy ? f._fy.startYear : null, filings: [] });
    groups.get(key).filings.push(f);
  }

  const sortedGroups = [...groups.values()].sort((a, b) => a.sortKey - b.sortKey);
  const items = [];
  let lastFyStart = null;

  for (const g of sortedGroups) {
    if (g.fyStart !== null && lastFyStart !== null && g.fyStart > lastFyStart + 1) {
      for (let y = lastFyStart + 1; y < g.fyStart; y++) {
        const gapFy = `${y}-${String(y + 1).slice(-2)}`;
        items.push(`
          <li class="timeline-item is-gap">
            <div class="timeline-card">
              <div class="timeline-top">
                <span class="timeline-form">FY ${escapeHtml(gapFy)} <span class="badge badge-medium">Missing Year</span></span>
              </div>
              <p class="timeline-desc">No Accounts or Annual Return filed for FY ${escapeHtml(gapFy)}. Never interpolated or treated as ₹0.</p>
            </div>
          </li>
        `);
      }
    }
    if (g.fyStart !== null) lastFyStart = Math.max(lastFyStart ?? g.fyStart, g.fyStart);

    const summary = summarizeYearGroup(g.filings);
    const detailsHtml = g.filings.map((f) => {
      const dateLabel = f._date.valid ? f._date.iso : `Invalid date (${f.filed || 'missing'})`;
      return `<li><strong>${escapeHtml(f.form)}</strong> (${escapeHtml(f.id)}, ${escapeHtml(dateLabel)}): ${escapeHtml(describeFiling(f))}</li>`;
    }).join('');

    items.push(`
      <li class="timeline-item">
        <div class="timeline-card">
          <div class="timeline-top">
            <span class="timeline-form">${escapeHtml(g.key)}</span>
            <span class="timeline-date">${g.filings.length} filing${g.filings.length > 1 ? 's' : ''}</span>
          </div>
          <p class="timeline-desc">${escapeHtml(summary)}</p>
          <details class="timeline-details">
            <summary>View original filings (${g.filings.length})</summary>
            <ul>${detailsHtml}</ul>
          </details>
        </div>
      </li>
    `);
  }

  return `<ol class="timeline-list">${items.join('')}</ol>`;
}

function summarizeYearGroup(filings) {
  const parts = [];
  const accounts = filings.filter((f) => f.form.toLowerCase() === 'accounts');
  const latestAcc = accounts[accounts.length - 1];
  if (latestAcc) {
    const rev = toINR(latestAcc.revenue, latestAcc.unit);
    const prof = toINR(latestAcc.profit, latestAcc.unit);
    if (rev.valid && prof.valid) {
      const profText = prof.inr >= 0 ? `profit ${formatIndianCurrency(prof.inr)}` : `net loss ${formatIndianCurrency(prof.inr)}`;
      parts.push(`${accounts.length > 1 ? 'Revised accounts: ' : ''}Revenue ${formatIndianCurrency(rev.inr)}, ${profText}.`);
    }
  }
  for (const f of filings) {
    const form = f.form.toLowerCase();
    if (form === 'accounts') continue;
    parts.push(describeFiling(f));
  }
  return parts.join(' ');
}

function describeFiling(f) {
  const form = f.form.toLowerCase();
  if (form === 'incorporation') {
    const dirs = Array.isArray(f.directors) ? f.directors.join(', ') : 'N/A';
    const cap = typeof f.capital_inr === 'number' ? formatIndianCurrency(f.capital_inr, { compact: false }) : 'N/A';
    return `Directors: ${dirs}. Initial capital: ${cap}.`;
  }
  if (form === 'accounts') {
    const rev = typeof f.revenue === 'number' ? `${f.revenue} ${f.unit || ''}` : 'N/A';
    const prof = typeof f.profit === 'number' ? `${f.profit} ${f.unit || ''}` : 'N/A';
    return `Reported revenue: ${rev}; profit: ${prof}.${f.note ? ` Note: ${f.note}.` : ''}`;
  }
  if (form === 'annual return') {
    return `Shareholders: ${f.shareholders ?? 'N/A'}.`;
  }
  if (form === 'share allotment') {
    const raised = typeof f.raised_inr === 'number' ? formatIndianCurrency(f.raised_inr) : 'N/A';
    return `Allotted ${f.shares?.toLocaleString('en-IN') ?? 'N/A'} shares, raising ${raised}.`;
  }
  if (form === 'loan registered' || form === 'loan repaid') {
    const amt = typeof f.amount_inr === 'number' ? formatIndianCurrency(f.amount_inr) : 'N/A';
    return `Lender: ${f.lender || 'N/A'}. Amount: ${amt}.`;
  }
  if (form === 'director left' || form === 'director joined') {
    return `Director: ${f.name || 'N/A'}.`;
  }
  return 'Filing recorded.';
}

function processAndRender(rawInput) {
  const parsed = parseFilingsInput(rawInput);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  const quality = analyzeDataQuality(parsed);
  const story = buildCompanyStory(parsed, quality);
  story._findings = quality.findings;
  renderApp(story);
  return { ok: true };
}

async function loadDefault() {
  try {
    const res = await fetch(DEFAULT_DATA_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const result = processAndRender(data);
    if (!result.ok) {
      document.getElementById('app-root').innerHTML = `<p class="import-error">${escapeHtml(result.error)}</p>`;
    }
  } catch (err) {
    document.getElementById('app-root').innerHTML = `<p class="import-error">Failed to load default filings: ${escapeHtml(err.message)}</p>`;
  }
}

function setupImportUI() {
  const toggleBtn = document.getElementById('toggle-import-btn');
  const closeBtn = document.getElementById('close-import-btn');
  const panel = document.getElementById('import-panel');
  const fileInput = document.getElementById('json-file-input');
  const pasteInput = document.getElementById('json-paste-input');
  const applyBtn = document.getElementById('apply-json-btn');
  const resetBtn = document.getElementById('reset-default-btn');
  const errorBox = document.getElementById('import-error');

  const showError = (msg) => {
    errorBox.textContent = msg;
    errorBox.hidden = false;
  };
  const clearError = () => {
    errorBox.textContent = '';
    errorBox.hidden = true;
  };

  toggleBtn.addEventListener('click', () => {
    const isHidden = panel.hidden;
    panel.hidden = !isHidden;
    toggleBtn.setAttribute('aria-expanded', String(isHidden));
  });

  closeBtn.addEventListener('click', () => {
    panel.hidden = true;
    toggleBtn.setAttribute('aria-expanded', 'false');
  });

  applyBtn.addEventListener('click', () => {
    clearError();
    const res = processAndRender(pasteInput.value);
    if (!res.ok) {
      showError(res.error);
    } else {
      panel.hidden = true;
      toggleBtn.setAttribute('aria-expanded', 'false');
    }
  });

  fileInput.addEventListener('change', async (e) => {
    clearError();
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = processAndRender(text);
      if (!res.ok) {
        showError(res.error);
      } else {
        panel.hidden = true;
        toggleBtn.setAttribute('aria-expanded', 'false');
      }
    } catch (err) {
      showError(`Could not read file: ${err.message}`);
    }
  });

  resetBtn.addEventListener('click', () => {
    clearError();
    pasteInput.value = '';
    loadDefault();
    panel.hidden = true;
    toggleBtn.setAttribute('aria-expanded', 'false');
  });
}

function openEvidenceDrawer(filingId) {
  if (!currentStory) return;
  const filing = currentStory.timeline.find((f) => f.id === filingId);
  if (!filing) return;

  const drawer = document.getElementById('evidence-drawer');
  const backdrop = document.getElementById('drawer-backdrop');
  const title = document.getElementById('drawer-title');
  const body = document.getElementById('drawer-body');

  title.textContent = `${filing.form} (${filing.id})`;

  const rows = [
    ['Filing ID', filing.id],
    ['Form Type', filing.form],
    ['Filed Date (Raw → ISO)', `${filing.filed || '—'} → ${filing._date.valid ? filing._date.iso : 'Invalid'}`],
    ['Financial Year', filing._fy ? `FY ${filing._fy.label}` : 'N/A (Corporate event)'],
    ['Summary', describeFiling(filing)],
  ];

  if (filing.form.toLowerCase() === 'accounts') {
    rows.push(['Original Reported', `Revenue: ${filing.revenue} ${filing.unit || ''} | Profit: ${filing.profit} ${filing.unit || ''}`]);
    const rev = toINR(filing.revenue, filing.unit);
    const prof = toINR(filing.profit, filing.unit);
    if (rev.valid && prof.valid) {
      rows.push(['Normalized INR', `Revenue: ${formatIndianCurrency(rev.inr)} | Profit: ${formatIndianCurrency(prof.inr)}`]);
    }
    if (filing._wasRevised) {
      rows.push(['Revision Status', `Revised filing (supersedes ${filing._supersededIds.join(', ')})`]);
    }
  }

  body.innerHTML = rows
    .map(([k, v]) => `<dl class="drawer-kv"><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></dl>`)
    .join('');

  drawer.hidden = false;
  backdrop.hidden = false;
  document.getElementById('close-drawer-btn')?.focus();
}

function closeEvidenceDrawer() {
  document.getElementById('evidence-drawer').hidden = true;
  document.getElementById('drawer-backdrop').hidden = true;
}

document.addEventListener('click', (e) => {
  const link = e.target.closest('.filing-link');
  if (link) {
    openEvidenceDrawer(link.getAttribute('data-filing-id'));
  }
});

document.getElementById('close-drawer-btn')?.addEventListener('click', closeEvidenceDrawer);
document.getElementById('drawer-backdrop')?.addEventListener('click', closeEvidenceDrawer);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.getElementById('evidence-drawer').hidden) {
    closeEvidenceDrawer();
  }
});

setupImportUI();
loadDefault();
