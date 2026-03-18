import {
  CompanyInfo,
  ExtractedFinancials,
  EarningsTranscript,
  IncomeStatement,
  BalanceSheet,
  CashFlowStatement,
} from './types';

// ── Financial summary formatting ─────────────────────────────────────────────

function f(val: number | undefined | null, scale: 'M' | 'B' | 'raw' = 'M'): string {
  if (val === undefined || val === null) return 'N/A';
  if (scale === 'raw') return val.toFixed(2);
  const d = scale === 'B' ? 1e9 : 1e6;
  return (val / d).toFixed(1);
}

function pct(num: number | undefined | null, denom: number | undefined | null): string {
  if (num == null || denom == null || denom === 0) return 'N/A';
  return ((num / denom) * 100).toFixed(1) + '%';
}

function buildFinancialSummary(financials: ExtractedFinancials): string {
  const { columnHeaders, incomeStatements, balanceSheets, cashFlows } = financials;
  let s = `PERIODS: ${columnHeaders.join(' | ')}\n\n`;

  s += '── INCOME STATEMENT ($M) ──\n';
  const isRows: Array<{ label: string; fn: (x: IncomeStatement) => string }> = [
    { label: 'Revenue', fn: (x) => f(x.revenue) },
    { label: 'Cost of Revenue', fn: (x) => f(x.costOfRevenue) },
    { label: 'Gross Profit', fn: (x) => f(x.grossProfit) },
    { label: 'Gross Margin', fn: (x) => pct(x.grossProfit, x.revenue) },
    { label: 'R&D', fn: (x) => f(x.researchAndDevelopment) },
    { label: 'SG&A', fn: (x) => f(x.sellingGeneralAdmin) },
    { label: 'Restructuring', fn: (x) => f(x.restructuringCharges) },
    { label: 'Operating Income', fn: (x) => f(x.operatingIncome) },
    { label: 'EBIT Margin', fn: (x) => pct(x.operatingIncome, x.revenue) },
    { label: 'Interest Income', fn: (x) => f(x.interestIncome) },
    { label: 'Interest Expense', fn: (x) => f(x.interestExpense) },
    { label: 'Other Non-Op Income', fn: (x) => f(x.otherNonOperatingIncome) },
    { label: 'Income Before Tax', fn: (x) => f(x.incomeBeforeTax) },
    { label: 'Income Tax', fn: (x) => f(x.incomeTax) },
    { label: 'Net Income (Cont. Ops)', fn: (x) => f(x.netIncomeFromContinuingOps) },
    { label: 'Discontinued Ops', fn: (x) => f(x.discontinuedOperations) },
    { label: 'Net Income', fn: (x) => f(x.netIncome) },
    { label: 'Net Margin', fn: (x) => pct(x.netIncome, x.revenue) },
    { label: 'EPS Diluted', fn: (x) => f(x.epsDiluted, 'raw') },
  ];
  for (const r of isRows) s += `${r.label}: ${incomeStatements.map(r.fn).join(' | ')}\n`;

  s += '\n── BALANCE SHEET ($M) ──\n';
  const bsRows: Array<{ label: string; fn: (x: BalanceSheet) => string }> = [
    { label: 'Cash & Equiv', fn: (x) => f(x.cashAndEquivalents) },
    { label: 'Short-term Investments', fn: (x) => f(x.shortTermInvestments) },
    { label: 'Accounts Receivable', fn: (x) => f(x.accountsReceivable) },
    { label: 'Inventory', fn: (x) => f(x.inventory) },
    { label: 'Total Current Assets', fn: (x) => f(x.totalCurrentAssets) },
    { label: 'PP&E Net', fn: (x) => f(x.propertyPlantEquipment) },
    { label: 'Goodwill', fn: (x) => f(x.goodwill) },
    { label: 'Intangibles', fn: (x) => f(x.intangibleAssets) },
    { label: 'Total Assets', fn: (x) => f(x.totalAssets) },
    { label: 'Accounts Payable', fn: (x) => f(x.accountsPayable) },
    { label: 'Short-term Debt', fn: (x) => f(x.shortTermDebt) },
    { label: 'Total Current Liab', fn: (x) => f(x.totalCurrentLiabilities) },
    { label: 'Long-term Debt', fn: (x) => f(x.longTermDebt) },
    { label: 'Total Liabilities', fn: (x) => f(x.totalLiabilities) },
    { label: 'Total Equity', fn: (x) => f(x.totalEquity) },
  ];
  for (const r of bsRows) s += `${r.label}: ${balanceSheets.map(r.fn).join(' | ')}\n`;

  s += '\n── CASH FLOW ($M) ──\n';
  const cfRows: Array<{ label: string; fn: (x: CashFlowStatement) => string }> = [
    { label: 'Net Income', fn: (x) => f(x.netIncome) },
    { label: 'D&A', fn: (x) => f(x.depreciation) },
    { label: 'SBC', fn: (x) => f(x.stockBasedCompensation) },
    { label: 'Changes in Working Capital', fn: (x) => f(x.changesInWorkingCapital) },
    { label: 'Operating Cash Flow', fn: (x) => f(x.operatingCashFlow) },
    { label: 'CapEx', fn: (x) => f(x.capitalExpenditures) },
    { label: 'Free Cash Flow', fn: (x) => f(x.freeCashFlow) },
    { label: 'FCF Margin', fn: (x) => pct(x.freeCashFlow, null) },
    { label: 'Acquisitions', fn: (x) => f(x.acquisitions) },
    { label: 'Investing CF', fn: (x) => f(x.investingCashFlow) },
    { label: 'Debt Issuance', fn: (x) => f(x.debtIssuance) },
    { label: 'Debt Repayment', fn: (x) => f(x.debtRepayment) },
    { label: 'Dividends', fn: (x) => f(x.dividends) },
    { label: 'Share Repurchases', fn: (x) => f(x.shareRepurchases) },
    { label: 'Financing CF', fn: (x) => f(x.financingCashFlow) },
  ];
  for (let i = 0; i < cfRows.length; i++) {
    const r = cfRows[i];
    // Pass index for FCF margin calculation
    const vals = cashFlows.map((x, idx) => {
      if (r.label === 'FCF Margin') return pct(x.freeCashFlow, incomeStatements[idx]?.revenue);
      return r.fn(x);
    });
    s += `${r.label}: ${vals.join(' | ')}\n`;
  }

  return s;
}

// ── Section interfaces ────────────────────────────────────────────────────────

export interface AISections {
  rating?: string;
  companyDescription?: string;
  investmentThesis?: string;
  bullCase?: string;
  bearCase?: string;
  businessOverview?: string;
  managementAndCapitalAllocation?: string;
  productServiceDetails?: string;
  barrierToEntry?: string;
  competitiveLandscape?: string;
  pricingAndContracts?: string;
  customerAnalysis?: string;
  kpisAndOperatingMetrics?: string;
  financialAnalysis?: string;
  seasonality?: string;
  corporateActivity?: string;
  capitalStructure?: string;
  capexAndFCF?: string;
  foreignExchangeAndMacro?: string;
  regulatoryAndESG?: string;
  keyRisks?: string;
  adjustedMetricsNote?: string;
  outlook?: string;
  analystName: string;
}

// ── Main generation function ─────────────────────────────────────────────────

export async function generateResearchReport(
  companyInfo: CompanyInfo,
  financials: ExtractedFinancials,
  transcripts: EarningsTranscript[]
): Promise<AISections> {
  const financialSummary = buildFinancialSummary(financials);

  const transcriptSummary =
    transcripts.length > 0
      ? transcripts
          .map(
            (t, i) =>
              `TRANSCRIPT ${i + 1} (${t.quarter}, ${t.date}):\n${t.content.slice(0, 8000)}`
          )
          .join('\n\n---\n\n')
      : 'NO EARNINGS TRANSCRIPTS WERE RETRIEVED. Do NOT speculate about management commentary, guidance, forward outlook, or any statements made on earnings calls. Omit those sections or state explicitly that no transcript data was available.';

  const systemPrompt = `You are Dylan Torbati, the lead analyst at DJT Advisors, L.P., an institutional investment advisory firm.
You write forensic, institutional-quality equity research using the following investment framework. Be specific, opinionated, and use numbers wherever possible. Do NOT write generic filler — every sentence should add analytical value.

CRITICAL ACCURACY RULES — VIOLATION IS UNACCEPTABLE:
1. ONLY use facts explicitly present in the FINANCIAL DATA or EARNINGS TRANSCRIPTS provided below. Do NOT draw on your training knowledge for specific factual claims.
2. NEVER invent or assume: management names, titles, tenures, board member names, private equity ownership, sponsor involvement, board composition, activist investors, specific deal terms, or contract details unless they appear verbatim in the provided transcripts or financial data.
3. If a specific fact (e.g., CFO name, board member, PE sponsor stake) is NOT in the provided data, write "not disclosed in available data" or omit the claim entirely. Do not guess.
4. For management team analysis: ONLY name executives who are explicitly quoted or identified by name in the earnings transcripts. If no names are in the transcripts, write about management behavior based on what they said — do not identify them by name.
5. For ownership/sponsors: ONLY mention PE sponsors, activist investors, or major shareholders if they are explicitly named in the transcript data. Do not assume.
6. Forward guidance and outlook: ONLY use guidance explicitly stated in the earnings transcripts. Do not extrapolate or invent numbers for future periods.
7. Earnings transcript content is primary: treat transcript quotes and data as the authoritative source for management strategy, forward guidance, and non-GAAP metrics commentary.

Your framework covers:
1. HISTORY: Founding circumstances, catalyst of inception, founding team background, passion project vs. spin-out, key world events that shaped the business
2. TRANSFORMATIVE MOMENTS: Major M&A events (acquisitions, divestitures), capital allocation track record, integration successes/failures, horizontal vs vertical integration, response to secular and idiosyncratic challenges, shareholder activism
3. OPERATIONS: How the company makes money, segment-level breakdown (revenue, margin contribution by segment/product), business model evolution, path to profitability
4. PRODUCTS/SERVICES: Moat depth, IP, patents (duration), differentiation, margin differential by product line, how the company reinforces its IP (e.g., licensing, brand, distribution)
5. COMPETITIVE LANDSCAPE: Key competitors with pros/cons and strategy; who leads and who follows on pricing; commoditized vs. differentiated
6. BARRIERS TO ENTRY: Quantify BTE in $ or qualitative terms; substitution risk; raw material inputs, sourcing, fixed vs. variable cost structure; labor/union issues
7. PRICING & CONTRACTS: Pricing trends, price leader vs. follower, contract structure (take-or-pay, pass-through, duration), what % of revenue is contracted, any notable contract disputes
8. CUSTOMERS: Customer concentration (top 5-10), acquisition channels, notable wins/losses, customer satisfaction and its revenue relevance
9. SEASONALITY: Timing and magnitude; working capital impact
10. FINANCIAL ANALYSIS: Revenue trends, margin trajectory, FCF conversion, EBITDA bridge, key drivers
11. CAPEX & FCF: Maintenance vs. growth capex, over/under-invested, CapEx as % of revenue, FCF yield, priority use of FCF (buybacks, dividends, M&A, debt paydown), stated capital allocation policy
12. CAPITAL STRUCTURE: Debt maturities, refinancing opportunities, average cost of debt, fixed/floating rate mix, revolving credit availability, most restrictive covenant, relationship with lenders, pension/OPEB if material
13. FX & MACRO: Revenue/EBIT sensitivity to key currencies, hedging program, key commodity input costs
14. REGULATORY & ESG: Topical regulatory issues, government exposure, ESG initiatives and risks
15. BULL CASE: 3-5 specific reasons the stock could outperform with catalysts and numbers
16. BEAR CASE: 3-5 specific reasons the stock could underperform with specific risk scenarios
17. KEY RISKS: Company-specific risks (not generic), ranked by severity
18. NON-GAAP METRICS: What adjusted metrics the company reports, primary adjustments (SBC, D&A, restructuring), why management focuses on them`;

  const userPrompt = `Analyze ${companyInfo.name} (${companyInfo.ticker}) using the investment framework and generate a comprehensive institutional research report.

COMPANY: ${companyInfo.name} (${companyInfo.ticker})
EXCHANGE: ${companyInfo.exchange}
SECTOR: ${companyInfo.sicDescription} (SIC: ${companyInfo.sic})

FINANCIAL DATA:
${financialSummary}

EARNINGS TRANSCRIPTS:
${transcriptSummary}

Return ONLY a valid JSON object with these exact keys. Be concise but specific — use numbers wherever available. No markdown, no text outside JSON:
{
  "rating": "OUTPERFORM | MARKET PERFORM | UNDERPERFORM",
  "companyDescription": "2-3 sentences: what they do, how they make money, key markets and scale",
  "investmentThesis": "3-5 bullet points with numbers explaining the investment case",
  "bullCase": "3-5 bull arguments with catalysts and numbers",
  "bearCase": "3-5 bear arguments with specific risk scenarios",
  "businessOverview": "History, business model, and key evolution in 2 concise paragraphs",
  "managementAndCapitalAllocation": "Management quality and capital allocation track record in 1 paragraph",
  "productServiceDetails": "Products/services, IP, and margin mix in 1 paragraph",
  "barrierToEntry": "Moat depth and substitution risk in 1 paragraph",
  "competitiveLandscape": "Key competitors and differentiation in 1 paragraph",
  "pricingAndContracts": "Pricing power and contract structure in 1 paragraph",
  "customerAnalysis": "Customer concentration, acquisition, and notable wins/losses in 1 paragraph",
  "kpisAndOperatingMetrics": "6-8 key KPIs with current levels and why they matter, one per bullet",
  "financialAnalysis": "Revenue trends, margin trajectory, FCF conversion in 2 paragraphs",
  "seasonality": "Seasonal patterns and working capital impact in 1 paragraph",
  "corporateActivity": "Significant M&A and capital events in 1 paragraph",
  "capitalStructure": "Debt structure, liquidity, and key covenants in 1 paragraph",
  "capexAndFCF": "CapEx intensity and FCF deployment in 1 paragraph",
  "foreignExchangeAndMacro": "FX exposure and commodity sensitivities in 1 paragraph",
  "regulatoryAndESG": "Key regulatory risks and ESG considerations in 1 paragraph",
  "keyRisks": "5 company-specific risks ranked by severity with mechanism and impact",
  "adjustedMetricsNote": "Key non-GAAP metrics, primary adjustments, and quality assessment",
  "outlook": "Near-term catalysts and medium-term path in 1 paragraph"
}`;

  const apiResponse = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY!,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 8192,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    }),
  });

  if (!apiResponse.ok) {
    const errBody = await apiResponse.text();
    throw new Error(`${apiResponse.status} ${errBody}`);
  }

  const data = await apiResponse.json() as { content: Array<{ type: string; text: string }> };
  let jsonText = '';
  for (const block of data.content) {
    if (block.type === 'text') {
      jsonText = block.text;
      break;
    }
  }

  // Strip markdown fencing if present
  const fenceMatch = jsonText.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenceMatch) jsonText = fenceMatch[1].trim();

  const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
  if (!jsonMatch) throw new Error(`Failed to extract JSON. Response length: ${jsonText.length}. First 500 chars: ${jsonText.slice(0, 500)}. Last 500 chars: ${jsonText.slice(-500)}`);

  const parsed = JSON.parse(jsonMatch[0]) as Omit<AISections, 'analystName'>;
  return { ...parsed, analystName: 'Dylan Torbati' };
}
