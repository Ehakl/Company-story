import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { parseDate, parseFilingsInput } from '../src/parser.js';
import { toINR, formatIndianCurrency } from '../src/normalizer.js';
import { analyzeDataQuality } from '../src/quality.js';
import { buildCompanyStory } from '../src/story.js';

const rawJson = JSON.parse(
  fs.readFileSync(path.resolve('data/filings.json'), 'utf8')
);

test('Date parsing handles ISO, DMY, and rejects invalid calendar dates', () => {
  assert.equal(parseDate('2019-10-29').iso, '2019-10-29');
  assert.equal(parseDate('29/10/2019').iso, '2019-10-29');
  assert.equal(parseDate('2020-02-31').valid, false);
  assert.equal(parseDate('').valid, false);
});

test('Unit normalization converts rupees, lakhs, crores and rejects unknown units', () => {
  assert.equal(toINR(1840000, 'rupees').inr, 1840000);
  assert.equal(toINR(96.4, 'lakhs').inr, 9640000);
  assert.equal(toINR(6.38, 'crores').inr, 63800000);
  assert.equal(toINR(10, 'dollars').valid, false);
  assert.equal(formatIndianCurrency(63800000), '₹6.38 Cr');
  assert.equal(formatIndianCurrency(-310000), '-₹3.10 L');
});

test('Financial reconciliation against supplied filings.json', () => {
  const parsed = parseFilingsInput(rawJson);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.company, 'Tarangini Packaging Private Limited');

  const quality = analyzeDataQuality(parsed);
  const story = buildCompanyStory(parsed, quality);

  // Deduplicated count: 19 raw - 1 duplicate (S1081) = 18 canonical filings
  assert.equal(story.totalFilings, 18);

  // Reconcile every financial year in chartSeries (8 reported + 1 missing 2020-21 = 9)
  assert.equal(story.chartSeries.length, 9);

  const byFy = Object.fromEntries(story.chartSeries.map((s) => [s.fy, s]));

  // 2016-17: rupees, negative profit
  assert.equal(byFy['2016-17'].revenueInr, 1840000);
  assert.equal(byFy['2016-17'].profitInr, -310000);

  // 2017-18: lakhs
  assert.equal(byFy['2017-18'].revenueInr, 9640000);
  assert.equal(byFy['2017-18'].profitInr, 410000);

  // 2018-19: deduplicated S1081
  assert.equal(byFy['2018-19'].revenueInr, 21470000);
  assert.equal(byFy['2018-19'].profitInr, 1820000);

  // 2019-20: negative profit
  assert.equal(byFy['2019-20'].revenueInr, 19830000);
  assert.equal(byFy['2019-20'].profitInr, -2260000);

  // 2020-21: missing year gap
  assert.equal(byFy['2020-21'].missing, true);
  assert.equal(byFy['2020-21'].revenueInr, null);

  // 2021-22: revised S1171 supersedes S1166, no YoY across 2020-21 gap
  assert.equal(byFy['2021-22'].filingId, 'S1171');
  assert.equal(byFy['2021-22'].wasRevised, true);
  assert.equal(byFy['2021-22'].revenueInr, 41290000);
  assert.equal(byFy['2021-22'].profitInr, 2980000);
  assert.equal(byFy['2021-22'].yoyRevPct, null);

  // 2022-23: crores
  assert.equal(byFy['2022-23'].revenueInr, 63800000);
  assert.equal(byFy['2022-23'].profitInr, 5400000);

  // 2023-24: preserved as reported (8.91 lakhs) and flagged
  assert.equal(byFy['2023-24'].revenueInr, 891000);
  assert.equal(byFy['2023-24'].profitInr, 77000);
  assert.equal(byFy['2023-24'].hasAnomaly, true);

  // 2024-25: latest year
  assert.equal(byFy['2024-25'].revenueInr, 112460000);
  assert.equal(byFy['2024-25'].profitInr, 10230000);
});

test('Tarangini Packaging dataset detects all expected data-quality issues', () => {
  const parsed = parseFilingsInput(rawJson);
  const quality = analyzeDataQuality(parsed);
  const ids = quality.findings.map((f) => f.id);

  assert.ok(ids.includes('duplicate-S1081'));
  assert.ok(ids.includes('revised-2021-22'));
  assert.ok(ids.includes('missing-years'));
  assert.ok(ids.includes('mixed-units'));
  assert.ok(ids.includes('anomaly-S1239'));
  assert.ok(ids.includes('loan-date-conflict-S1102-S1190'));
});

test('Empty, malformed, and large (500+ filings) inputs are handled cleanly', () => {
  assert.equal(parseFilingsInput('').ok, false);
  assert.equal(parseFilingsInput('{bad json').ok, false);
  assert.equal(parseFilingsInput([]).ok, false);
  assert.equal(parseFilingsInput({ company: 'X' }).ok, false);

  const empty = parseFilingsInput({ company: 'Empty Co', filings: [] });
  assert.equal(empty.ok, true);
  assert.equal(empty.records.length, 0);

  // Large input: 500 filings
  const largeFilings = Array.from({ length: 500 }, (_, i) => ({
    id: `L${1000 + i}`,
    form: 'Annual return',
    filed: '2024-01-15',
    financial_year: '2023-24',
    shareholders: 3,
  }));
  const largeParsed = parseFilingsInput({ company: 'Large Corp '.repeat(10), filings: largeFilings });
  assert.equal(largeParsed.ok, true);
  assert.equal(largeParsed.records.length, 500);
  const largeQuality = analyzeDataQuality(largeParsed);
  const largeStory = buildCompanyStory(largeParsed, largeQuality);
  assert.equal(largeStory.totalFilings, 500);
});
