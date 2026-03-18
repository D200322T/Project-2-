'use client';
import { useEffect, useState } from 'react';
import { ReactNode } from 'react';
import Link from 'next/link';
import {
  ResearchReport,
  IncomeStatement,
  RawLineItem,
} from '@/lib/types';

interface Props {
  params: { ticker: string };
}

// ── Number formatting (accounting style) ────────────────────────────────────

function addCommas(str: string): string {
  const [int, dec] = str.split('.');
  const formatted = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec !== undefined ? `${formatted}.${dec}` : formatted;
}

/** Format a value in millions (default) or billions with commas + accounting parentheses for negatives */
function fmt(
  val: number | undefined | null,
  scale: 'M' | 'B' | 'raw' = 'M',
  decimals = 1
): string {
  if (val === undefined || val === null) return '—';
  const neg = val < 0;
  if (scale === 'raw') {
    const s = Math.abs(val).toFixed(decimals);
    return neg ? `(${s})` : s;
  }
  const divisor = scale === 'B' ? 1_000_000_000 : 1_000_000;
  const abs = Math.abs(val) / divisor;
  let s: string;
  if (abs >= 10_000) s = abs.toFixed(0);
  else if (abs >= 1_000) s = abs.toFixed(0);
  else if (abs >= 100) s = abs.toFixed(0);
  else if (abs >= 10) s = abs.toFixed(1);
  else s = abs.toFixed(decimals);
  s = addCommas(s);
  return neg ? `(${s})` : s;
}

/** Format a percentage with accounting parentheses for negatives */
function fmtPct(
  val: number | undefined | null,
  denom: number | undefined | null
): string {
  if (val == null || denom == null || denom === 0) return '—';
  const pct = (val / denom) * 100;
  const neg = pct < 0;
  const s = Math.abs(pct).toFixed(1) + '%';
  return neg ? `(${s})` : s;
}

/** Smart format for KPI cards: auto-scale to T/B/M */
function smartFmt(val: number | undefined | null): string {
  if (val === undefined || val === null) return '—';
  const neg = val < 0;
  const abs = Math.abs(val);
  let s: string;
  if (abs >= 1e12) s = `$${addCommas((abs / 1e12).toFixed(2))}T`;
  else if (abs >= 1e9) s = `$${addCommas((abs / 1e9).toFixed(1))}B`;
  else s = `$${addCommas((abs / 1e6).toFixed(0))}M`;
  return neg ? `(${s})` : s;
}

function calcPctChange(
  curr: number | undefined | null,
  prev: number | undefined | null
): number | null {
  if (curr == null || prev == null || prev === 0) return null;
  return ((curr - prev) / Math.abs(prev)) * 100;
}

// ── Page component ───────────────────────────────────────────────────────────

export default function ReportPage({ params }: Props) {
  const { ticker } = params;
  const [report, setReport] = useState<ResearchReport | null>(null);
  const [progress, setProgress] = useState<{ step: string; pct: number } | null>(
    { step: 'Initializing research pipeline...', pct: 2 }
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function generate() {
      try {
        const response = await fetch('/api/research', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ticker }),
        });
        if (!response.ok) {
          const err = (await response.json()) as { error?: string };
          setError(err.error || 'Failed to generate report');
          return;
        }
        const reader = response.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let currentEvent = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';
          for (const line of lines) {
            if (line.startsWith('event: ')) {
              currentEvent = line.slice(7).trim();
            } else if (line.startsWith('data: ')) {
              const raw = line.slice(6);
              try {
                const parsed = JSON.parse(raw);
                if (currentEvent === 'progress') setProgress(parsed);
                else if (currentEvent === 'error') setError((parsed as { message: string }).message || 'Unknown error');
                else if (currentEvent === 'complete') { setReport(parsed); setProgress(null); }
              } catch (parseErr) {
                if (currentEvent === 'complete') {
                  setError('Failed to parse report response. The response may have been truncated.');
                }
              }
              currentEvent = '';
            }
          }
        }
        // Stream ended — if report was never set, something went wrong
        if (!cancelled) {
          setReport((prev) => {
            if (!prev) setError('Report generation timed out or failed. Please try again.');
            return prev;
          });
        }
      } catch (err: unknown) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Network error');
      }
    }
    generate();
    return () => { cancelled = true; };
  }, [ticker]);

  // ── Loading ──────────────────────────────────────────────────────────────
  if (!report && !error) {
    return (
      <div className="min-h-screen flex flex-col" style={{ backgroundColor: '#000' }}>
        <nav className="px-10 py-6" style={{ borderBottom: '1px solid #1c1c1c' }}>
          <span className="text-xs font-semibold tracking-[0.3em] uppercase" style={{ color: '#e8a85f' }}>
            DJT Advisors
          </span>
        </nav>
        <div className="flex-1 flex flex-col items-center justify-center px-6">
          <div className="w-full max-w-xs text-center">
            <p className="text-xs font-medium tracking-[0.4em] uppercase mb-6" style={{ color: '#3d3530' }}>
              Generating Report
            </p>
            <div className="text-6xl font-semibold tracking-[0.15em] mb-16" style={{ color: '#fff7dd' }}>
              {ticker}
            </div>
            {progress && (
              <div className="space-y-4">
                <div className="h-px w-full overflow-hidden" style={{ backgroundColor: '#1c1c1c' }}>
                  <div className="h-full transition-all duration-700" style={{ width: `${progress.pct}%`, backgroundColor: '#e8a85f' }} />
                </div>
                <p className="text-xs tracking-wide" style={{ color: '#3d3530' }}>{progress.step}</p>
              </div>
            )}
            <p className="text-xs mt-12" style={{ color: '#1c1c1c' }}>This may take 1–3 minutes.</p>
          </div>
        </div>
      </div>
    );
  }

  // ── Error ────────────────────────────────────────────────────────────────
  if (error) {
    const isCredits = error === 'CREDITS_EXHAUSTED';
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#000' }}>
        <div className="text-center max-w-sm px-8 py-12" style={{ border: `1px solid ${isCredits ? '#92400e' : '#1c1c1c'}` }}>
          <div className="text-xs font-semibold uppercase tracking-[0.3em] mb-4" style={{ color: isCredits ? '#e8a85f' : '#fca5a5' }}>
            {isCredits ? 'API Credits Exhausted' : 'Error'}
          </div>
          <p className="text-sm mb-2 leading-relaxed" style={{ color: '#af9888' }}>
            {isCredits
              ? 'Your Anthropic API credit balance has reached $0. Reports cannot be generated until credits are added.'
              : error}
          </p>
          {isCredits && (
            <p className="text-xs mb-8 leading-relaxed" style={{ color: '#3d3530' }}>
              No charges were made for this request.
            </p>
          )}
          {!isCredits && <div className="mb-8" />}
          <div className="flex items-center justify-center gap-6">
            <Link href="/" className="text-xs font-semibold tracking-[0.2em] uppercase" style={{ color: '#3d3530' }}>← Back</Link>
            {isCredits && (
              <a
                href="https://console.anthropic.com/settings/billing"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold tracking-[0.2em] uppercase"
                style={{ color: '#e8a85f' }}
              >
                Add Credits →
              </a>
            )}
          </div>
        </div>
      </div>
    );
  }

  return <ReportView report={report!} />;
}

// ── Report View ──────────────────────────────────────────────────────────────

function ReportView({ report }: { report: ResearchReport }) {
  const { companyInfo, columnHeaders, incomeStatements, balanceSheets, cashFlows } = report;
  const qStartIdx = columnHeaders.findIndex((h) => /^Q\d/.test(h));
  const annualCount = qStartIdx === -1 ? columnHeaders.length : qStartIdx;

  // KPI card data
  const lastIdx = annualCount - 1;
  const prevIdx = annualCount - 2;
  const lastIS = lastIdx >= 0 ? incomeStatements[lastIdx] : null;
  const prevIS = prevIdx >= 0 ? incomeStatements[prevIdx] : null;
  const lastCF = lastIdx >= 0 ? cashFlows[lastIdx] : null;
  const prevCF = prevIdx >= 0 ? cashFlows[prevIdx] : null;
  const lastPeriodLabel = lastIdx >= 0 ? columnHeaders[lastIdx] : '';

  const revDelta = calcPctChange(lastIS?.revenue, prevIS?.revenue);
  const niDelta = calcPctChange(lastIS?.netIncome, prevIS?.netIncome);
  const fcfDelta = calcPctChange(lastCF?.freeCashFlow, prevCF?.freeCashFlow);
  const lastGM = lastIS?.grossProfit != null && lastIS?.revenue ? (lastIS.grossProfit / lastIS.revenue) * 100 : null;
  const prevGM = prevIS?.grossProfit != null && prevIS?.revenue ? (prevIS.grossProfit / prevIS.revenue) * 100 : null;
  const gmDelta = lastGM !== null && prevGM !== null ? lastGM - prevGM : null;

  return (
    <div style={{ backgroundColor: '#000', minHeight: '100vh' }}>

      {/* ── Nav ─────────────────────────────────────────────────────── */}
      <nav
        className="no-print sticky top-0 z-50 flex items-center justify-between px-10 py-5"
        style={{ backgroundColor: 'rgba(0,0,0,0.92)', borderBottom: '1px solid #1c1c1c', backdropFilter: 'blur(16px)' }}
      >
        <Link href="/" className="text-xs font-semibold tracking-[0.3em] uppercase" style={{ color: '#e8a85f' }}>
          DJT Advisors
        </Link>
        <div className="flex items-center gap-2 text-xs tracking-widest">
          <span className="font-semibold" style={{ color: '#fff7dd' }}>{companyInfo.ticker}</span>
          <span style={{ color: '#1c1c1c' }}>·</span>
          <span style={{ color: '#af9888' }}>{companyInfo.name}</span>
        </div>
        <button
          onClick={() => window.print()}
          className="text-xs font-semibold tracking-[0.15em] uppercase px-5 py-2 transition-colors"
          style={{ backgroundColor: '#e8a85f', color: '#000', borderRadius: 2 }}
          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#fff7dd')}
          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#e8a85f')}
        >
          Print
        </button>
      </nav>

      <div className="max-w-[1440px] mx-auto px-10 py-14 space-y-14 report-page">

        {/* ── Report Header ─────────────────────────────────────────── */}
        <div className="pb-12" style={{ borderBottom: '1px solid #1c1c1c' }}>
          <div className="flex items-start justify-between mb-8">
            <div>
              <p className="text-xs font-medium tracking-[0.4em] uppercase mb-4" style={{ color: '#3d3530' }}>
                {companyInfo.exchange} · {companyInfo.sicDescription}
              </p>
              <h1 className="font-semibold leading-none tracking-tight" style={{ color: '#fff7dd', fontSize: 'clamp(2.5rem, 5vw, 4.5rem)' }}>
                {companyInfo.name}
              </h1>
            </div>
            <div className="text-right mt-2 flex-shrink-0 ml-10">
              <div
                className="inline-block text-xs font-semibold tracking-[0.25em] uppercase px-4 py-2 mb-3"
                style={
                  report.rating === 'OUTPERFORM'
                    ? { color: '#6ee7b7', border: '1px solid rgba(110,231,183,0.2)', backgroundColor: 'rgba(110,231,183,0.05)' }
                    : report.rating === 'UNDERPERFORM'
                    ? { color: '#fca5a5', border: '1px solid rgba(252,165,165,0.2)', backgroundColor: 'rgba(252,165,165,0.05)' }
                    : { color: '#af9888', border: '1px solid #252525', backgroundColor: '#0e0e0e' }
                }
              >
                {report.rating || 'INITIATION'}
              </div>
              <p className="text-xs" style={{ color: '#3d3530' }}>
                {report.analystName} · {new Date(report.generatedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
              </p>
              <p className="text-xs mt-1" style={{ color: '#252525' }}>dylantorbati@gmail.com</p>
            </div>
          </div>
          <p className="text-base font-light leading-relaxed max-w-3xl" style={{ color: '#af9888' }}>
            {report.companyDescription}
          </p>
          <p className="text-xs mt-4 italic" style={{ color: '#252525' }}>
            Prepared for qualified institutional clients only. DO NOT FORWARD. Source: SEC EDGAR, Company Filings.
          </p>
        </div>

        {/* ── KPI Cards ─────────────────────────────────────────────── */}
        <div className="grid grid-cols-4 gap-px" style={{ backgroundColor: '#1c1c1c' }}>
          <KpiCard label="Revenue" value={smartFmt(lastIS?.revenue)}
            delta={revDelta !== null ? `${revDelta >= 0 ? '+' : ''}${revDelta.toFixed(1)}%` : undefined}
            positive={revDelta !== null ? revDelta >= 0 : undefined} period={lastPeriodLabel} />
          <KpiCard label="Gross Margin" value={lastGM !== null ? `${lastGM.toFixed(1)}%` : '—'}
            delta={gmDelta !== null ? `${gmDelta >= 0 ? '+' : ''}${gmDelta.toFixed(1)}pp` : undefined}
            positive={gmDelta !== null ? gmDelta >= 0 : undefined} period={lastPeriodLabel} />
          <KpiCard label="Net Income" value={smartFmt(lastIS?.netIncome)}
            delta={niDelta !== null ? `${niDelta >= 0 ? '+' : ''}${niDelta.toFixed(1)}%` : undefined}
            positive={niDelta !== null ? niDelta >= 0 : undefined} period={lastPeriodLabel} />
          <KpiCard label="Free Cash Flow" value={smartFmt(lastCF?.freeCashFlow)}
            delta={fcfDelta !== null ? `${fcfDelta >= 0 ? '+' : ''}${fcfDelta.toFixed(1)}%` : undefined}
            positive={fcfDelta !== null ? fcfDelta >= 0 : undefined} period={lastPeriodLabel} />
        </div>

        {/* ── Investment Thesis ──────────────────────────────────────── */}
        <Section label="Investment Thesis">
          <div className="whitespace-pre-line text-base font-light leading-relaxed" style={{ color: '#af9888' }}>
            {report.investmentThesis}
          </div>
        </Section>

        {/* ── Bull / Bear Case ──────────────────────────────────────── */}
        <div className="grid grid-cols-2 gap-px" style={{ backgroundColor: '#1c1c1c' }}>
          <div className="px-8 py-8" style={{ backgroundColor: '#000' }}>
            <p className="text-[10px] font-semibold tracking-[0.4em] uppercase mb-5" style={{ color: '#6ee7b7' }}>
              Bull Case
            </p>
            <div className="whitespace-pre-line text-sm font-light leading-relaxed" style={{ color: '#af9888' }}>
              {report.bullCase}
            </div>
          </div>
          <div className="px-8 py-8" style={{ backgroundColor: '#000' }}>
            <p className="text-[10px] font-semibold tracking-[0.4em] uppercase mb-5" style={{ color: '#fca5a5' }}>
              Bear Case
            </p>
            <div className="whitespace-pre-line text-sm font-light leading-relaxed" style={{ color: '#af9888' }}>
              {report.bearCase}
            </div>
          </div>
        </div>

        {/* ── Body ──────────────────────────────────────────────────── */}
        <div className="space-y-12">
          <Section label="Business Overview">{report.businessOverview}</Section>
          <Section label="Management & Capital Allocation">{report.managementAndCapitalAllocation}</Section>
          <Section label="Products & Services">{report.productServiceDetails}</Section>
          <Section label="Barriers to Entry">{report.barrierToEntry}</Section>
          <Section label="Competitive Landscape">{report.competitiveLandscape}</Section>
          <Section label="Pricing & Contracts">{report.pricingAndContracts}</Section>
          <Section label="Customer Analysis">{report.customerAnalysis}</Section>
          <Section label="Key KPIs & Operating Metrics">
            <div className="whitespace-pre-line">{report.kpisAndOperatingMetrics}</div>
          </Section>
          <Section label="Financial Analysis">{report.financialAnalysis}</Section>
          <Section label="CapEx & Free Cash Flow">{report.capexAndFCF}</Section>
          <Section label="Seasonality">{report.seasonality}</Section>
          <Section label="Corporate Activity & Context">{report.corporateActivity}</Section>
          <Section label="Capital Structure & Liquidity">{report.capitalStructure}</Section>
          <Section label="FX & Macro Sensitivities">{report.foreignExchangeAndMacro}</Section>
          <Section label="Regulatory & ESG">{report.regulatoryAndESG}</Section>
          <Section label="Key Risks">
            <div className="whitespace-pre-line">{report.keyRisks}</div>
          </Section>
          {report.adjustedMetricsNote && (
            <Section label="Adjusted Metrics & Non-GAAP">{report.adjustedMetricsNote}</Section>
          )}
          <Section label="Outlook">{report.outlook}</Section>
        </div>

        {/* ── Financial Statements ──────────────────────────────────── */}
        <div className="pt-14 space-y-12 page-break" style={{ borderTop: '1px solid #1c1c1c' }}>
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-semibold tracking-[0.4em] uppercase" style={{ color: '#e8a85f' }}>
              Historical Financial Statements
            </p>
            <p className="text-xs" style={{ color: '#3d3530' }}>Figures in $M unless noted · SEC EDGAR</p>
          </div>

          {/* Income Statement */}
          <RawFinancialTable
            title="Income Statement"
            headers={columnHeaders}
            qStartIdx={annualCount}
            rawItems={report.rawIncomeStatement}
            incomeStatements={incomeStatements}
          />

          {/* Balance Sheet */}
          <RawFinancialTable
            title="Balance Sheet"
            headers={columnHeaders}
            qStartIdx={annualCount}
            rawItems={report.rawBalanceSheet}
          />

          {/* Cash Flow */}
          <RawFinancialTable
            title="Cash Flow Statement"
            headers={columnHeaders}
            qStartIdx={annualCount}
            rawItems={report.rawCashFlow}
            incomeStatements={incomeStatements}
          />
        </div>
      </div>

      {/* ── Footer ──────────────────────────────────────────────────────── */}
      <footer
        className="no-print flex items-center justify-between px-10 py-6"
        style={{ borderTop: '1px solid #1c1c1c' }}
      >
        <span className="text-xs" style={{ color: '#252525' }}>
          DJT Advisors, L.P. · For qualified institutional clients only. DO NOT FORWARD.
        </span>
        <span className="text-xs" style={{ color: '#252525' }}>
          © {new Date().getFullYear()} DJT Advisors, L.P.
        </span>
      </footer>
    </div>
  );
}

// ── Sub-components ───────────────────────────────────────────────────────────

function KpiCard({ label, value, delta, positive, period }: {
  label: string; value: string; delta?: string; positive?: boolean; period: string;
}) {
  return (
    <div className="px-8 py-8" style={{ backgroundColor: '#000' }}>
      <p className="text-[10px] font-semibold tracking-[0.35em] uppercase mb-4" style={{ color: '#3d3530' }}>{label}</p>
      <p className="text-4xl font-semibold tracking-tight mb-3" style={{ color: '#fff7dd' }}>{value}</p>
      <div className="flex items-center justify-between">
        {delta ? (
          <span className="text-xs font-medium" style={{ color: positive ? '#6ee7b7' : '#fca5a5' }}>
            {positive ? '↑' : '↓'} {delta} YoY
          </span>
        ) : <span />}
        <span className="text-xs" style={{ color: '#252525' }}>{period}</span>
      </div>
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[10px] font-semibold tracking-[0.4em] uppercase mb-5" style={{ color: '#e8a85f' }}>
        {label}
      </p>
      <div className="text-sm font-light leading-relaxed" style={{ color: '#af9888' }}>
        {children}
      </div>
    </div>
  );
}

function RawFinancialTable({ title, headers, rawItems, qStartIdx, incomeStatements }: {
  title: string;
  headers: string[];
  rawItems: RawLineItem[];
  qStartIdx: number;
  incomeStatements?: IncomeStatement[];
}) {
  // Inject Gross Margin and EBIT Margin rows after Gross Profit and Operating Income
  const rows: Array<RawLineItem & { isMargin?: boolean; marginOf?: string }> = [];
  for (const item of rawItems) {
    rows.push(item);
    if (item.label === 'Gross Profit' && incomeStatements) {
      const revenueItem = rawItems.find((r) => r.label === 'Revenue');
      if (revenueItem) {
        rows.push({
          concept: '__gross_margin',
          label: 'Gross Margin',
          vals: item.vals.map((v, i) => {
            const rev = revenueItem.vals[i];
            return v != null && rev != null && rev !== 0 ? (v / rev) * 100 : undefined;
          }),
          isMargin: true,
        });
      }
    }
    if (item.label === 'Operating Income' && incomeStatements) {
      const revenueItem = rawItems.find((r) => r.label === 'Revenue');
      if (revenueItem) {
        rows.push({
          concept: '__ebit_margin',
          label: 'EBIT Margin',
          vals: item.vals.map((v, i) => {
            const rev = revenueItem.vals[i];
            return v != null && rev != null && rev !== 0 ? (v / rev) * 100 : undefined;
          }),
          isMargin: true,
        });
      }
    }
    if (item.label === 'Net Income' && incomeStatements) {
      const revenueItem = rawItems.find((r) => r.label === 'Revenue');
      if (revenueItem) {
        rows.push({
          concept: '__net_margin',
          label: 'Net Margin',
          vals: item.vals.map((v, i) => {
            const rev = revenueItem.vals[i];
            return v != null && rev != null && rev !== 0 ? (v / rev) * 100 : undefined;
          }),
          isMargin: true,
        });
      }
    }
    if (item.label === 'Operating Cash Flow' && incomeStatements) {
      const revenueItem = rawItems.find((r) => r.label === 'Revenue');
      const capexItem = rawItems.find((r) => r.label === 'Capital Expenditures');
      if (capexItem) {
        rows.push({
          concept: '__fcf',
          label: 'Free Cash Flow',
          vals: item.vals.map((v, i) => {
            const capex = capexItem.vals[i];
            return v != null && capex != null ? v - Math.abs(capex) : undefined;
          }),
          bold: true,
        });
        if (revenueItem) {
          rows.push({
            concept: '__fcf_margin',
            label: 'FCF Margin',
            vals: item.vals.map((v, i) => {
              const capex = capexItem.vals[i];
              const rev = revenueItem.vals[i];
              if (v == null || capex == null || rev == null || rev === 0) return undefined;
              return ((v - Math.abs(capex)) / rev) * 100;
            }),
            isMargin: true,
          });
        }
      }
    }
  }

  return (
    <div>
      <p className="text-[10px] font-semibold tracking-[0.35em] uppercase mb-4" style={{ color: '#3d3530' }}>
        {title}
      </p>
      <div className="overflow-x-auto">
        <table className="financial-table">
          <thead>
            <tr>
              <th className="text-left">Line Item</th>
              {headers.map((h, i) => (
                <th key={i} className={i === qStartIdx ? 'quarterly-separator' : ''}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, ri) => {
              const isMargin = !!(row as { isMargin?: boolean }).isMargin;
              return (
                <tr key={ri} className={row.bold ? 'subtotal' : ''}>
                  <td
                    className={`text-left ${row.bold ? 'font-bold' : ''}`}
                    style={{
                      paddingLeft: isMargin ? 24 : (row.indent || 0) * 16 + 8,
                      color: isMargin ? '#3d3530' : undefined,
                      fontStyle: isMargin ? 'italic' : undefined,
                    }}
                  >
                    {row.label}
                  </td>
                  {row.vals.map((val, vi) => {
                    let display: string;
                    if (isMargin) {
                      display = val != null ? (val < 0 ? `(${Math.abs(val).toFixed(1)}%)` : `${val.toFixed(1)}%`) : '—';
                    } else {
                      display = fmt(val, row.scale === 'raw' ? 'raw' : 'M', row.scale === 'raw' ? 2 : 1);
                    }
                    const isNeg = !isMargin && display !== '—' && display.startsWith('(');
                    return (
                      <td
                        key={vi}
                        className={[
                          vi < qStartIdx ? 'annual-col' : '',
                          vi === qStartIdx ? 'quarterly-separator' : '',
                          row.bold ? 'font-bold' : '',
                        ].filter(Boolean).join(' ')}
                        style={{
                          color: isMargin ? '#3d3530' : isNeg ? '#fca5a5' : undefined,
                          fontStyle: isMargin ? 'italic' : undefined,
                        }}
                      >
                        {display}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
