import {
  CompanyInfo,
  IncomeStatement,
  BalanceSheet,
  CashFlowStatement,
  FinancialPeriod,
  ExtractedFinancials,
  RawLineItem,
} from './types';

const EDGAR_SUBMISSIONS = 'https://data.sec.gov/submissions';
const EDGAR_FACTS = 'https://data.sec.gov/api/xbrl/companyfacts';

const EDGAR_HEADERS = {
  'User-Agent': 'DJT Advisors research@djtadvisors.com',
};

export async function lookupCIK(ticker: string): Promise<string> {
  const res = await fetch('https://www.sec.gov/files/company_tickers.json', {
    headers: EDGAR_HEADERS,
  });
  if (!res.ok) throw new Error('Failed to fetch ticker list from SEC EDGAR');
  const data = (await res.json()) as Record<
    string,
    { cik_str: number; ticker: string; title: string }
  >;
  const match = Object.values(data).find(
    (c) => c.ticker.toLowerCase() === ticker.toLowerCase()
  );
  if (!match) throw new Error(`Ticker ${ticker} not found in SEC EDGAR`);
  return String(match.cik_str).padStart(10, '0');
}

export async function getCompanyInfo(ticker: string): Promise<CompanyInfo> {
  const cik = await lookupCIK(ticker);
  const url = `${EDGAR_SUBMISSIONS}/CIK${cik}.json`;
  const res = await fetch(url, { headers: EDGAR_HEADERS });
  if (!res.ok) throw new Error(`Failed to fetch company info for ${ticker}`);
  const data = (await res.json()) as {
    name: string;
    sic: string;
    sicDescription: string;
    exchanges?: string[];
  };
  return {
    ticker: ticker.toUpperCase(),
    name: data.name,
    cik,
    sic: data.sic,
    sicDescription: data.sicDescription,
    exchange: data.exchanges?.[0] || '',
  };
}

async function getCompanyFacts(cik: string): Promise<Record<string, unknown>> {
  const url = `${EDGAR_FACTS}/CIK${cik}.json`;
  const res = await fetch(url, { headers: EDGAR_HEADERS });
  if (!res.ok) throw new Error('Failed to fetch company facts from EDGAR');
  return (await res.json()) as Record<string, unknown>;
}

interface XbrlDataPoint {
  end: string;
  val: number;
  form: string;
  accn: string;
  filed: string;
  frame?: string;
  start?: string;
}

function extractTimeSeries(
  facts: Record<string, unknown>,
  concept: string,
  namespace: 'us-gaap' | 'dei' = 'us-gaap'
): XbrlDataPoint[] {
  const factsObj = facts?.facts as Record<string, unknown> | undefined;
  const ns = factsObj?.[namespace] as Record<string, unknown> | undefined;
  if (!ns) return [];
  const conceptData = ns[concept] as
    | { units?: Record<string, XbrlDataPoint[]> }
    | undefined;
  if (!conceptData) return [];
  const units = conceptData.units;
  const unitData =
    units?.USD ||
    units?.shares ||
    units?.pure ||
    (Object.values(units || {})[0] as XbrlDataPoint[] | undefined);
  return unitData ?? [];
}

function getPeriodType(form: string): 'annual' | 'quarterly' | null {
  if (form.includes('10-K')) return 'annual';
  if (form.includes('10-Q')) return 'quarterly';
  return null;
}

function getQuarter(date: string): number {
  const month = new Date(date).getUTCMonth() + 1;
  if (month <= 3) return 1;
  if (month <= 6) return 2;
  if (month <= 9) return 3;
  return 4;
}

function buildPeriod(item: XbrlDataPoint, form: string): FinancialPeriod | null {
  const periodType = getPeriodType(form);
  if (!periodType) return null;
  const endDate = item.end;
  const year = new Date(endDate).getUTCFullYear();
  return {
    label:
      periodType === 'annual'
        ? String(year)
        : `Q${getQuarter(endDate)} ${year}`,
    periodType,
    year,
    quarter: periodType === 'quarterly' ? getQuarter(endDate) : undefined,
    endDate,
    filingDate: item.filed,
  };
}

function lookup(
  data: XbrlDataPoint[],
  date: string,
  preferForm?: '10-K' | '10-Q'
): number | undefined {
  const matches = data.filter((d) => d.end === date);
  if (matches.length === 0) return undefined;
  const tenK = matches.find((m) => m.form === '10-K');
  const tenQ = matches.find((m) => m.form === '10-Q');
  const preferred =
    preferForm === '10-K' ? tenK : preferForm === '10-Q' ? tenQ : tenK || tenQ;
  return (preferred || matches[0]).val;
}

// Returns the YTD (year-to-date cumulative) value from a 10-Q for a given end date.
// Used to compute implied Q4 = Annual − Q3_YTD.
function lookupYTD(data: XbrlDataPoint[], endDate: string, months: number): number | undefined {
  const targetDays = months * 30.5;
  const tolerance = 40;
  const matches = data.filter((d) => d.end === endDate && d.start != null);
  const match = matches.find((m) => {
    const days = (new Date(m.end).getTime() - new Date(m.start!).getTime()) / 86400000;
    return Math.abs(days - targetDays) <= tolerance;
  });
  return match?.val;
}

// For flow statement items (IS, CF): pick duration-appropriate entry.
// 10-Q files include both current-quarter (3-month) and YTD entries with the same end date.
// We must pick the 3-month entry for quarterly periods, not the YTD.
function lookupFlow(
  data: XbrlDataPoint[],
  date: string,
  preferForm: '10-K' | '10-Q'
): number | undefined {
  const matches = data.filter((d) => d.end === date);
  if (matches.length === 0) return undefined;

  const formMatches = matches.filter((m) => m.form === preferForm);
  const pool = formMatches.length > 0 ? formMatches : matches;

  const targetDays = preferForm === '10-Q' ? 91 : 365;
  const tolerance = preferForm === '10-Q' ? 20 : 30;

  // Prefer entry whose duration matches the target period length
  const durationMatch = pool.find((m) => {
    if (!m.start) return false;
    const days = (new Date(m.end).getTime() - new Date(m.start).getTime()) / 86400000;
    return Math.abs(days - targetDays) <= tolerance;
  });
  if (durationMatch) return durationMatch.val;

  // Fallback: entry with no start date (point-in-time XBRL) or first match
  return pool[0].val;
}

export async function extractFinancials(cik: string): Promise<ExtractedFinancials> {
  const facts = await getCompanyFacts(cik);
  const get = (concept: string, ns: 'us-gaap' | 'dei' = 'us-gaap') =>
    extractTimeSeries(facts, concept, ns);

  // ── Income Statement ────────────────────────────────────────────────────

  const revenueData = [
    ...get('Revenues'),
    ...get('RevenueFromContractWithCustomerExcludingAssessedTax'),
    ...get('SalesRevenueNet'),
    ...get('RevenueFromContractWithCustomerIncludingAssessedTax'),
    ...get('SalesRevenueGoodsNet'),
  ];

  const netIncomeData = [
    ...get('NetIncomeLoss'),
    ...get('ProfitLoss'),
  ];

  const grossProfitData = get('GrossProfit');

  const cogsData = [
    ...get('CostOfRevenue'),
    ...get('CostOfGoodsSold'),
    ...get('CostOfGoodsAndServicesSold'),
    ...get('CostOfGoodsSoldExcludingDepreciationDepletionAndAmortization'),
  ];

  const rdData = get('ResearchAndDevelopmentExpense');

  const sgaData = [
    ...get('SellingGeneralAndAdministrativeExpense'),
    ...get('GeneralAndAdministrativeExpense'),
    ...get('SellingExpense'),
    ...get('SellingAndMarketingExpense'),
    ...get('NoninterestExpense'),
  ];

  const restructuringData = [
    ...get('RestructuringCharges'),
    ...get('RestructuringAndRelatedCostIncurredCost'),
    ...get('BusinessExitCosts'),
    ...get('RestructuringSettlementAndImpairmentProvisions'),
  ];

  const otherOpExpData = [
    ...get('OtherOperatingIncomeExpenseNet'),
    ...get('OtherCostAndExpenseOperating'),
  ];

  const operatingIncomeData = [
    ...get('OperatingIncomeLoss'),
    ...get('IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic'),
  ];

  // Interest & other below-the-line
  const interestIncomeData = [
    ...get('InvestmentIncomeInterest'),
    ...get('InterestIncomeOther'),
    ...get('InterestAndDividendIncomeOperating'),
    ...get('InterestIncomeOperating'),
  ];

  const interestExpenseData = [
    ...get('InterestExpense'),
    ...get('InterestAndDebtExpense'),
    ...get('InterestExpenseDebt'),
  ];

  const otherNonOpData = [
    ...get('OtherNonoperatingIncomeExpense'),
    ...get('NonoperatingIncomeExpense'),
    ...get('OtherNonoperatingIncome'),
  ];

  const pretaxIncomeData = [
    ...get('IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest'),
    ...get('IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'),
  ];

  const taxData = [
    ...get('IncomeTaxExpenseBenefit'),
    ...get('IncomeTaxExpense'),
  ];

  const continuingOpsData = [
    ...get('IncomeLossFromContinuingOperationsNetOfTax'),
    ...get('IncomeLossFromContinuingOperations'),
  ];

  const discontinuedOpsData = [
    ...get('IncomeLossFromDiscontinuedOperationsNetOfTax'),
    ...get('DiscontinuedOperationIncomeLossFromDiscontinuedOperationBeforeIncomeTax'),
  ];

  const epsData = get('EarningsPerShareBasic');
  const epsDilData = get('EarningsPerShareDiluted');

  const sharesBasicData = [
    ...get('WeightedAverageNumberOfSharesOutstandingBasic'),
    ...get('CommonStockSharesOutstanding', 'dei'),
  ];

  const sharesDilData = get('WeightedAverageNumberOfDilutedSharesOutstanding');

  // ── Balance Sheet ────────────────────────────────────────────────────────

  const cashData = [
    ...get('CashAndCashEquivalentsAtCarryingValue'),
    ...get('CashCashEquivalentsAndShortTermInvestments'),
    ...get('CashAndCashEquivalentsAtCarryingValueIncludingDiscontinuedOperations'),
  ];

  const shortTermInvestData = [
    ...get('ShortTermInvestments'),
    ...get('AvailableForSaleSecuritiesCurrent'),
    ...get('MarketableSecuritiesCurrent'),
  ];

  const arData = [
    ...get('AccountsReceivableNetCurrent'),
    ...get('ReceivablesNetCurrent'),
  ];

  const inventoryData = [
    ...get('InventoryNet'),
    ...get('InventoryGross'),
  ];

  const currentAssetsData = get('AssetsCurrent');
  const ppEData = get('PropertyPlantAndEquipmentNet');
  const goodwillData = get('Goodwill');

  const intangiblesData = [
    ...get('IntangibleAssetsNetExcludingGoodwill'),
    ...get('FiniteLivedIntangibleAssetsNet'),
  ];

  const totalAssetsData = get('Assets');

  const apData = [
    ...get('AccountsPayableCurrent'),
    ...get('AccountsPayable'),
  ];

  const shortTermDebtData = [
    ...get('ShortTermBorrowings'),
    ...get('LongTermDebtCurrent'),
    ...get('DebtCurrent'),
  ];

  const accruedData = [
    ...get('AccruedLiabilitiesCurrent'),
    ...get('OtherLiabilitiesCurrent'),
  ];

  const currentLiabData = get('LiabilitiesCurrent');

  const longTermDebtData = [
    ...get('LongTermDebtNoncurrent'),
    ...get('LongTermDebt'),
    ...get('LongTermNotesPayable'),
  ];

  const totalLiabData = get('Liabilities');

  const equityData = [
    ...get('StockholdersEquity'),
    ...get('StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'),
  ];

  const retainedEarningsData = get('RetainedEarningsAccumulatedDeficit');

  // ── Cash Flow ────────────────────────────────────────────────────────────

  const cfOpData = get('NetCashProvidedByUsedInOperatingActivities');

  const capexData = [
    ...get('PaymentsToAcquirePropertyPlantAndEquipment'),
    ...get('PaymentsForCapitalImprovements'),
    ...get('CapitalExpendituresIncurredButNotYetPaid'),
  ];

  const depData = [
    ...get('DepreciationDepletionAndAmortization'),
    ...get('Depreciation'),
    ...get('DepreciationAndAmortization'),
  ];

  const sbcData = [
    ...get('ShareBasedCompensation'),
    ...get('AllocatedShareBasedCompensationExpense'),
  ];

  const workingCapData = [
    ...get('IncreaseDecreaseInOperatingCapital'),
    ...get('IncreaseDecreaseInOperatingLiabilities'),
  ];

  const cfInvData = get('NetCashProvidedByUsedInInvestingActivities');
  const cfFinData = get('NetCashProvidedByUsedInFinancingActivities');

  const dividendsData = [
    ...get('PaymentsOfDividends'),
    ...get('PaymentsOfDividendsCommonStock'),
  ];

  const repurchaseData = [
    ...get('PaymentsForRepurchaseOfCommonStock'),
    ...get('PaymentsForRepurchaseOfEquity'),
  ];

  const debtIssuanceData = [
    ...get('ProceedsFromIssuanceOfLongTermDebt'),
    ...get('ProceedsFromDebtNetOfIssuanceCosts'),
    ...get('ProceedsFromIssuanceOfDebt'),
    ...get('ProceedsFromLongTermLinesOfCredit'),
  ];

  const debtRepayData = [
    ...get('RepaymentsOfLongTermDebt'),
    ...get('RepaymentsOfDebt'),
    ...get('RepaymentsOfLinesOfCredit'),
  ];

  const acquisitionsData = get('PaymentsToAcquireBusinessesNetOfCashAcquired');

  const netChangeCashData = [
    ...get('CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect'),
    ...get('NetCashProvidedByUsedInContinuingOperations'),
  ];

  // ── Build period lists ───────────────────────────────────────────────────

  const currentYear = new Date().getFullYear();
  const fiveYearsAgo = currentYear - 5;
  const twoYearsAgo = new Date();
  twoYearsAgo.setMonth(twoYearsAgo.getMonth() - 24);

  const anchorData = revenueData.length > 0 ? revenueData : netIncomeData;
  const annualPeriodMap = new Map<number, FinancialPeriod>();
  const quarterlyPeriodMap = new Map<string, FinancialPeriod>();
  const seen = new Set<string>();

  for (const item of anchorData) {
    const key = `${item.form}-${item.end}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const period = buildPeriod(item, item.form || '');
    if (!period) continue;

    if (period.periodType === 'annual' && period.year >= fiveYearsAgo) {
      const existing = annualPeriodMap.get(period.year);
      if (!existing || (period.filingDate || '') > (existing.filingDate || '')) {
        annualPeriodMap.set(period.year, period);
      }
    } else if (
      period.periodType === 'quarterly' &&
      new Date(period.endDate) >= twoYearsAgo
    ) {
      const qKey = `${period.year}-Q${period.quarter}`;
      const existing = quarterlyPeriodMap.get(qKey);
      if (!existing || (period.filingDate || '') > (existing.filingDate || '')) {
        quarterlyPeriodMap.set(qKey, period);
      }
    }
  }

  const uniqueAnnual = Array.from(annualPeriodMap.values()).sort(
    (a, b) => a.year - b.year
  );
  const uniqueQuarterly = Array.from(quarterlyPeriodMap.values()).sort(
    (a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime()
  );

  // ── Inject implied fiscal-Q4 periods ─────────────────────────────────────
  // No company files a 10-Q for their fiscal Q4 — the annual 10-K covers it.
  // Detect this and synthesize a quarterly column for fiscal Q4 so the table
  // shows all four quarters of each fiscal year.
  //
  // Detection: if no quarterly period ends within 60 days BEFORE the fiscal year end,
  // then fiscal Q4 is missing and we need to synthesize it as Annual − Q3_YTD.

  // Map: synthetic period endDate (= annual endDate) → Q3 endDate (for YTD subtraction)
  const impliedQ4Map = new Map<string, string>();

  for (const annual of uniqueAnnual.slice(-5)) {
    const annualMs = new Date(annual.endDate).getTime();

    // A real Q4 10-Q would end within 60 days of the fiscal year end
    const hasRealQ4 = uniqueQuarterly.some((q) => {
      const diff = (annualMs - new Date(q.endDate).getTime()) / 86400000;
      return diff >= 0 && diff <= 60;
    });
    if (hasRealQ4) continue;

    // Find the Q3 10-Q period: ends ~91 days before fiscal year end
    const expectedQ3Ms = annualMs - 91 * 86400000;
    const nearestQ3 = uniqueQuarterly.reduce<FinancialPeriod | null>((best, q) => {
      const diff = Math.abs(new Date(q.endDate).getTime() - expectedQ3Ms);
      if (!best) return q;
      return diff < Math.abs(new Date(best.endDate).getTime() - expectedQ3Ms) ? q : best;
    }, null);

    const q3WithinRange = nearestQ3 &&
      Math.abs(new Date(nearestQ3.endDate).getTime() - expectedQ3Ms) < 55 * 86400000;

    if (q3WithinRange && nearestQ3) {
      // Label the synthetic period by calendar quarter of the fiscal year-end date
      const calQ = getQuarter(annual.endDate);
      const calYear = new Date(annual.endDate).getUTCFullYear();
      const syntheticLabel = `Q${calQ} ${calYear}`;

      if (!uniqueQuarterly.some((q) => q.label === syntheticLabel)) {
        uniqueQuarterly.push({
          label: syntheticLabel,
          periodType: 'quarterly',
          year: calYear,
          quarter: calQ,
          endDate: annual.endDate,
          filingDate: annual.filingDate,
        });
        impliedQ4Map.set(annual.endDate, nearestQ3.endDate);
      }
    }
  }

  // Re-sort and re-select after injecting synthetic Q4s
  uniqueQuarterly.sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime());

  const selectedQuarterly = uniqueQuarterly.slice(-8);
  const columnHeaders: string[] = [
    ...uniqueAnnual.slice(-5).map((p) => p.label),
    ...selectedQuarterly.map((p) => p.label),
  ];
  const allPeriods = [...uniqueAnnual.slice(-5), ...selectedQuarterly];

  // ── Build income statements ──────────────────────────────────────────────

  // Helper: subtract two potentially-undefined values (used for implied Q4)
  const sub = (a: number | undefined, b: number | undefined): number | undefined =>
    a !== undefined && b !== undefined ? a - b : undefined;

  const incomeStatements: IncomeStatement[] = allPeriods.map((period) => {
    const d = period.endDate;
    const form = period.periodType === 'annual' ? '10-K' : '10-Q';

    // Implied Q4: period is quarterly but endDate matches an annual period
    const q3End = impliedQ4Map.get(d);
    if (q3End) {
      // Q4 = Annual (12-month 10-K) − Q3 YTD (9-month from 10-Q)
      const lk = (data: XbrlDataPoint[]) => lookup(data, d, '10-K');
      const ytd = (data: XbrlDataPoint[]) => lookupYTD(data, q3End, 9);
      const rev   = sub(lk(revenueData), ytd(revenueData));
      const cogs  = sub(lk(cogsData), ytd(cogsData));
      const gp    = sub(lk(grossProfitData), ytd(grossProfitData));
      const gpCalc = rev !== undefined && cogs !== undefined ? rev - cogs : gp;
      const intExpRaw = sub(lk(interestExpenseData), ytd(interestExpenseData));
      return {
        period,
        revenue: rev,
        costOfRevenue: cogs,
        grossProfit: gpCalc,
        researchAndDevelopment: sub(lk(rdData), ytd(rdData)),
        sellingGeneralAdmin: sub(lk(sgaData), ytd(sgaData)),
        restructuringCharges: sub(lk(restructuringData), ytd(restructuringData)),
        otherOperatingExpenses: sub(lk(otherOpExpData), ytd(otherOpExpData)),
        operatingIncome: sub(lk(operatingIncomeData), ytd(operatingIncomeData)),
        interestIncome: sub(lk(interestIncomeData), ytd(interestIncomeData)),
        interestExpense: intExpRaw !== undefined ? -Math.abs(intExpRaw) : undefined,
        otherNonOperatingIncome: sub(lk(otherNonOpData), ytd(otherNonOpData)),
        incomeBeforeTax: sub(lk(pretaxIncomeData), ytd(pretaxIncomeData)),
        incomeTax: sub(lk(taxData), ytd(taxData)),
        netIncomeFromContinuingOps: sub(lk(continuingOpsData), ytd(continuingOpsData)),
        discontinuedOperations: sub(lk(discontinuedOpsData), ytd(discontinuedOpsData)),
        netIncome: sub(lk(netIncomeData), ytd(netIncomeData)),
        eps: sub(lk(epsData), ytd(epsData)),
        epsDiluted: sub(lk(epsDilData), ytd(epsDilData)),
        sharesOutstanding: lk(sharesBasicData), // shares = period-end count, not cumulative
        sharesDiluted: lk(sharesDilData),
      };
    }

    const lf = (data: XbrlDataPoint[]) => lookupFlow(data, d, form);
    const rev = lf(revenueData);
    const cogs = lf(cogsData);
    const gp = lf(grossProfitData);
    const gpCalc = rev !== undefined && cogs !== undefined ? rev - cogs : gp;
    const intExp = lf(interestExpenseData);

    return {
      period,
      revenue: rev,
      costOfRevenue: cogs,
      grossProfit: gpCalc,
      researchAndDevelopment: lf(rdData),
      sellingGeneralAdmin: lf(sgaData),
      restructuringCharges: lf(restructuringData),
      otherOperatingExpenses: lf(otherOpExpData),
      operatingIncome: lf(operatingIncomeData),
      interestIncome: lf(interestIncomeData),
      interestExpense: intExp !== undefined ? -Math.abs(intExp) : undefined,
      otherNonOperatingIncome: lf(otherNonOpData),
      incomeBeforeTax: lf(pretaxIncomeData),
      incomeTax: lf(taxData),
      netIncomeFromContinuingOps: lf(continuingOpsData),
      discontinuedOperations: lf(discontinuedOpsData),
      netIncome: lf(netIncomeData),
      eps: lf(epsData),
      epsDiluted: lf(epsDilData),
      sharesOutstanding: lf(sharesBasicData),
      sharesDiluted: lf(sharesDilData),
    };
  });

  // ── Build balance sheets ─────────────────────────────────────────────────

  const balanceSheets: BalanceSheet[] = allPeriods.map((period) => {
    const d = period.endDate;
    // Implied Q4 balance sheet = annual balance sheet (same fiscal year-end date)
    const form = (period.periodType === 'annual' || impliedQ4Map.has(d)) ? '10-K' : '10-Q';
    return {
      period,
      cashAndEquivalents: lookup(cashData, d, form),
      shortTermInvestments: lookup(shortTermInvestData, d, form),
      accountsReceivable: lookup(arData, d, form),
      inventory: lookup(inventoryData, d, form),
      totalCurrentAssets: lookup(currentAssetsData, d, form),
      propertyPlantEquipment: lookup(ppEData, d, form),
      goodwill: lookup(goodwillData, d, form),
      intangibleAssets: lookup(intangiblesData, d, form),
      totalAssets: lookup(totalAssetsData, d, form),
      accountsPayable: lookup(apData, d, form),
      shortTermDebt: lookup(shortTermDebtData, d, form),
      accruedLiabilities: lookup(accruedData, d, form),
      totalCurrentLiabilities: lookup(currentLiabData, d, form),
      longTermDebt: lookup(longTermDebtData, d, form),
      totalLiabilities: lookup(totalLiabData, d, form),
      totalEquity: lookup(equityData, d, form),
      retainedEarnings: lookup(retainedEarningsData, d, form),
    };
  });

  // ── Build cash flows ─────────────────────────────────────────────────────

  const cashFlows: CashFlowStatement[] = allPeriods.map((period) => {
    const d = period.endDate;
    const form = period.periodType === 'annual' ? '10-K' : '10-Q';

    // Implied Q4: subtract Q3 YTD from Annual
    const q3End = impliedQ4Map.get(d);
    if (q3End) {
      const lk = (data: XbrlDataPoint[]) => lookup(data, d, '10-K');
      const ytd = (data: XbrlDataPoint[]) => lookupYTD(data, q3End, 9);
      const ocf    = sub(lk(cfOpData), ytd(cfOpData));
      const capexR = sub(lk(capexData), ytd(capexData));
      const divR   = sub(lk(dividendsData), ytd(dividendsData));
      const repR   = sub(lk(repurchaseData), ytd(repurchaseData));
      const drR    = sub(lk(debtRepayData), ytd(debtRepayData));
      const acqR   = sub(lk(acquisitionsData), ytd(acquisitionsData));
      const wcR    = sub(lk(workingCapData), ytd(workingCapData));
      const fcf    = ocf !== undefined && capexR !== undefined ? ocf - Math.abs(capexR) : undefined;
      return {
        period,
        netIncome: sub(lk(netIncomeData), ytd(netIncomeData)),
        depreciation: sub(lk(depData), ytd(depData)),
        stockBasedCompensation: sub(lk(sbcData), ytd(sbcData)),
        changesInWorkingCapital: wcR !== undefined ? -wcR : undefined,
        operatingCashFlow: ocf,
        capitalExpenditures: capexR !== undefined ? -Math.abs(capexR) : undefined,
        freeCashFlow: fcf,
        acquisitions: acqR !== undefined ? -Math.abs(acqR) : undefined,
        investingCashFlow: sub(lk(cfInvData), ytd(cfInvData)),
        debtIssuance: sub(lk(debtIssuanceData), ytd(debtIssuanceData)),
        debtRepayment: drR !== undefined ? -Math.abs(drR) : undefined,
        dividends: divR !== undefined ? -Math.abs(divR) : undefined,
        shareRepurchases: repR !== undefined ? -Math.abs(repR) : undefined,
        financingCashFlow: sub(lk(cfFinData), ytd(cfFinData)),
        netChangeInCash: sub(lk(netChangeCashData), ytd(netChangeCashData)),
      };
    }

    const lf = (data: XbrlDataPoint[]) => lookupFlow(data, d, form);
    const ocf = lf(cfOpData);
    const capex = lf(capexData);
    const fcf =
      ocf !== undefined && capex !== undefined
        ? ocf - Math.abs(capex)
        : undefined;
    const divs = lf(dividendsData);
    const repurch = lf(repurchaseData);
    const debtRepay = lf(debtRepayData);
    const acq = lf(acquisitionsData);
    const wc = lf(workingCapData);
    return {
      period,
      netIncome: lf(netIncomeData),
      depreciation: lf(depData),
      stockBasedCompensation: lf(sbcData),
      // Working capital: XBRL IncreaseDecreaseInOperatingCapital is positive when
      // working capital increased (cash used), so negate for cash flow sign
      changesInWorkingCapital: wc !== undefined ? -wc : undefined,
      operatingCashFlow: ocf,
      capitalExpenditures: capex !== undefined ? -Math.abs(capex) : undefined,
      freeCashFlow: fcf,
      acquisitions: acq !== undefined ? -Math.abs(acq) : undefined,
      investingCashFlow: lf(cfInvData),
      debtIssuance: lf(debtIssuanceData),
      debtRepayment: debtRepay !== undefined ? -Math.abs(debtRepay) : undefined,
      dividends: divs !== undefined ? -Math.abs(divs) : undefined,
      shareRepurchases: repurch !== undefined ? -Math.abs(repurch) : undefined,
      financingCashFlow: lf(cfFinData),
      netChangeInCash: lf(netChangeCashData),
    };
  });

  // ── Raw line items: every XBRL concept we know about ────────────────────

  interface ConceptDef {
    label: string;
    statement: 'IS' | 'BS' | 'CF';
    order: number;
    bold?: boolean;
    indent?: number;
    scale?: 'M' | 'B' | 'raw';
  }

  const CONCEPT_DEFS: Array<[string, ConceptDef]> = [
    // ── INCOME STATEMENT ─────────────────────────────────────────────────
    ['Revenues',                                                { label: 'Revenue', statement: 'IS', order: 100, bold: true }],
    ['RevenueFromContractWithCustomerExcludingAssessedTax',    { label: 'Revenue', statement: 'IS', order: 100, bold: true }],
    ['SalesRevenueNet',                                        { label: 'Revenue', statement: 'IS', order: 100, bold: true }],
    ['RevenueFromContractWithCustomerIncludingAssessedTax',    { label: 'Revenue', statement: 'IS', order: 100, bold: true }],
    ['SalesRevenueGoodsNet',                                   { label: 'Products Revenue', statement: 'IS', order: 101, indent: 1 }],
    ['SalesRevenueServicesNet',                                { label: 'Services Revenue', statement: 'IS', order: 102, indent: 1 }],
    ['NetSales',                                               { label: 'Net Sales', statement: 'IS', order: 103, indent: 1 }],
    ['CostOfRevenue',                                          { label: 'Cost of Revenue', statement: 'IS', order: 110, indent: 1 }],
    ['CostOfGoodsSold',                                        { label: 'Cost of Goods Sold', statement: 'IS', order: 110, indent: 1 }],
    ['CostOfGoodsAndServicesSold',                             { label: 'Cost of Goods & Services', statement: 'IS', order: 110, indent: 1 }],
    ['CostOfGoodsSoldExcludingDepreciationDepletionAndAmortization', { label: 'COGS (ex-D&A)', statement: 'IS', order: 111, indent: 1 }],
    ['CostOfServices',                                         { label: 'Cost of Services', statement: 'IS', order: 112, indent: 1 }],
    ['GrossProfit',                                            { label: 'Gross Profit', statement: 'IS', order: 120, bold: true }],
    ['ResearchAndDevelopmentExpense',                          { label: 'Research & Development', statement: 'IS', order: 130, indent: 1 }],
    ['SellingGeneralAndAdministrativeExpense',                 { label: 'Selling, General & Admin', statement: 'IS', order: 131, indent: 1 }],
    ['GeneralAndAdministrativeExpense',                        { label: 'General & Administrative', statement: 'IS', order: 132, indent: 1 }],
    ['SellingAndMarketingExpense',                             { label: 'Selling & Marketing', statement: 'IS', order: 133, indent: 1 }],
    ['SellingExpense',                                         { label: 'Selling Expense', statement: 'IS', order: 134, indent: 1 }],
    ['RestructuringCharges',                                   { label: 'Restructuring', statement: 'IS', order: 135, indent: 1 }],
    ['RestructuringAndRelatedCostIncurredCost',                { label: 'Restructuring & Related', statement: 'IS', order: 135, indent: 1 }],
    ['ImpairmentOfLongLivedAssetsHeldForUse',                  { label: 'Asset Impairment', statement: 'IS', order: 136, indent: 1 }],
    ['GoodwillImpairmentLoss',                                 { label: 'Goodwill Impairment', statement: 'IS', order: 137, indent: 1 }],
    ['AmortizationOfIntangibleAssets',                         { label: 'Amortization of Intangibles', statement: 'IS', order: 138, indent: 1 }],
    ['OtherOperatingIncomeExpenseNet',                         { label: 'Other Operating Income (Expense)', statement: 'IS', order: 139, indent: 1 }],
    ['OtherCostAndExpenseOperating',                           { label: 'Other Operating Expense', statement: 'IS', order: 139, indent: 1 }],
    ['OperatingExpenses',                                      { label: 'Total Operating Expenses', statement: 'IS', order: 140, bold: true }],
    ['OperatingIncomeLoss',                                    { label: 'Operating Income', statement: 'IS', order: 150, bold: true }],
    ['InvestmentIncomeInterest',                               { label: 'Interest Income', statement: 'IS', order: 160, indent: 1 }],
    ['InterestIncomeOther',                                    { label: 'Interest Income, Other', statement: 'IS', order: 161, indent: 1 }],
    ['InterestAndDividendIncomeOperating',                     { label: 'Interest & Dividend Income', statement: 'IS', order: 162, indent: 1 }],
    ['InterestIncomeOperating',                                { label: 'Interest Income (Operating)', statement: 'IS', order: 162, indent: 1 }],
    ['InterestExpense',                                        { label: 'Interest Expense', statement: 'IS', order: 163, indent: 1 }],
    ['InterestAndDebtExpense',                                 { label: 'Interest & Debt Expense', statement: 'IS', order: 164, indent: 1 }],
    ['InterestExpenseDebt',                                    { label: 'Interest Expense on Debt', statement: 'IS', order: 164, indent: 1 }],
    ['OtherNonoperatingIncomeExpense',                         { label: 'Other Non-Operating', statement: 'IS', order: 165, indent: 1 }],
    ['NonoperatingIncomeExpense',                              { label: 'Non-Operating Income (Expense)', statement: 'IS', order: 166, indent: 1 }],
    ['OtherNonoperatingIncome',                                { label: 'Other Non-Operating Income', statement: 'IS', order: 167, indent: 1 }],
    ['IncomeLossFromEquityMethodInvestments',                  { label: 'Income from Equity Investments', statement: 'IS', order: 168, indent: 1 }],
    ['GainLossOnInvestments',                                  { label: 'Gain (Loss) on Investments', statement: 'IS', order: 169, indent: 1 }],
    ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', { label: 'Income Before Tax', statement: 'IS', order: 170, bold: true }],
    ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments', { label: 'Income Before Tax', statement: 'IS', order: 170, bold: true }],
    ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic', { label: 'Income Before Tax (Domestic)', statement: 'IS', order: 171, indent: 1 }],
    ['IncomeTaxExpenseBenefit',                                { label: 'Income Tax Expense', statement: 'IS', order: 172, indent: 1 }],
    ['IncomeLossFromContinuingOperationsNetOfTax',             { label: 'Net Income (Cont. Ops)', statement: 'IS', order: 180, bold: true }],
    ['IncomeLossFromContinuingOperations',                     { label: 'Net Income (Cont. Ops)', statement: 'IS', order: 180, bold: true }],
    ['IncomeLossFromDiscontinuedOperationsNetOfTax',           { label: 'Discontinued Operations', statement: 'IS', order: 181, indent: 1 }],
    ['NetIncomeLoss',                                          { label: 'Net Income', statement: 'IS', order: 190, bold: true }],
    ['ProfitLoss',                                             { label: 'Net Income (incl. NCI)', statement: 'IS', order: 191, bold: true }],
    ['NetIncomeLossAttributableToNoncontrollingInterest',      { label: 'Less: Noncontrolling Interest', statement: 'IS', order: 192, indent: 1 }],
    ['ComprehensiveIncomeNetOfTax',                            { label: 'Comprehensive Income', statement: 'IS', order: 193 }],
    ['EarningsPerShareBasic',                                  { label: 'EPS (Basic)', statement: 'IS', order: 200, scale: 'raw' }],
    ['EarningsPerShareDiluted',                                { label: 'EPS (Diluted)', statement: 'IS', order: 201, scale: 'raw' }],
    ['WeightedAverageNumberOfSharesOutstandingBasic',          { label: 'Shares Basic (M)', statement: 'IS', order: 210, scale: 'M' }],
    ['WeightedAverageNumberOfDilutedSharesOutstanding',        { label: 'Shares Diluted (M)', statement: 'IS', order: 211, scale: 'M' }],

    // ── BALANCE SHEET – Current Assets ───────────────────────────────────
    ['CashAndCashEquivalentsAtCarryingValue',                  { label: 'Cash & Equivalents', statement: 'BS', order: 100 }],
    ['CashCashEquivalentsAndShortTermInvestments',             { label: 'Cash & Short-term Investments', statement: 'BS', order: 101 }],
    ['ShortTermInvestments',                                   { label: 'Short-term Investments', statement: 'BS', order: 102, indent: 1 }],
    ['MarketableSecuritiesCurrent',                            { label: 'Current Marketable Securities', statement: 'BS', order: 103, indent: 1 }],
    ['AvailableForSaleSecuritiesCurrent',                      { label: 'AFS Securities (Current)', statement: 'BS', order: 104, indent: 1 }],
    ['AccountsReceivableNetCurrent',                           { label: 'Accounts Receivable, Net', statement: 'BS', order: 110 }],
    ['ReceivablesNetCurrent',                                  { label: 'Receivables, Net', statement: 'BS', order: 111 }],
    ['NontradeReceivables',                                    { label: 'Vendor Non-trade Receivables', statement: 'BS', order: 112, indent: 1 }],
    ['InventoryNet',                                           { label: 'Inventory', statement: 'BS', order: 120 }],
    ['InventoryGross',                                         { label: 'Inventory (Gross)', statement: 'BS', order: 121, indent: 1 }],
    ['PrepaidExpenseAndOtherAssetsCurrent',                    { label: 'Prepaid & Other Current Assets', statement: 'BS', order: 130 }],
    ['OtherAssetsCurrent',                                     { label: 'Other Current Assets', statement: 'BS', order: 131, indent: 1 }],
    ['AssetsCurrent',                                          { label: 'Total Current Assets', statement: 'BS', order: 140, bold: true }],
    ['PropertyPlantAndEquipmentNet',                           { label: 'PP&E, Net', statement: 'BS', order: 150 }],
    ['PropertyPlantAndEquipmentGross',                         { label: 'PP&E, Gross', statement: 'BS', order: 151, indent: 1 }],
    ['AccumulatedDepreciationDepletionAndAmortizationPropertyPlantAndEquipment', { label: 'Accumulated Depreciation', statement: 'BS', order: 152, indent: 1 }],
    ['OperatingLeaseRightOfUseAsset',                          { label: 'Operating Lease ROU Assets', statement: 'BS', order: 153 }],
    ['MarketableSecuritiesNoncurrent',                         { label: 'Long-term Investments', statement: 'BS', order: 155 }],
    ['AvailableForSaleSecuritiesNoncurrent',                   { label: 'Long-term AFS Securities', statement: 'BS', order: 156, indent: 1 }],
    ['Goodwill',                                               { label: 'Goodwill', statement: 'BS', order: 160 }],
    ['IntangibleAssetsNetExcludingGoodwill',                   { label: 'Intangibles, Net', statement: 'BS', order: 161 }],
    ['FiniteLivedIntangibleAssetsNet',                         { label: 'Finite-lived Intangibles', statement: 'BS', order: 162, indent: 1 }],
    ['DeferredIncomeTaxAssetsNet',                             { label: 'Deferred Tax Assets', statement: 'BS', order: 163 }],
    ['OtherAssetsNoncurrent',                                  { label: 'Other Non-current Assets', statement: 'BS', order: 164 }],
    ['Assets',                                                 { label: 'Total Assets', statement: 'BS', order: 170, bold: true }],
    ['AccountsPayableCurrent',                                 { label: 'Accounts Payable', statement: 'BS', order: 200 }],
    ['AccountsPayable',                                        { label: 'Accounts Payable', statement: 'BS', order: 200 }],
    ['AccruedLiabilitiesCurrent',                              { label: 'Accrued Liabilities', statement: 'BS', order: 201 }],
    ['EmployeeRelatedLiabilitiesCurrent',                      { label: 'Employee-related Liabilities', statement: 'BS', order: 202, indent: 1 }],
    ['ContractWithCustomerLiabilityCurrent',                   { label: 'Deferred Revenue (Current)', statement: 'BS', order: 203, indent: 1 }],
    ['DeferredRevenueCurrent',                                 { label: 'Deferred Revenue (Current)', statement: 'BS', order: 204, indent: 1 }],
    ['IncomeTaxesPayable',                                     { label: 'Income Taxes Payable', statement: 'BS', order: 205, indent: 1 }],
    ['ShortTermBorrowings',                                    { label: 'Short-term Borrowings', statement: 'BS', order: 206 }],
    ['LongTermDebtCurrent',                                    { label: 'Current Portion of LT Debt', statement: 'BS', order: 207, indent: 1 }],
    ['CommercialPaper',                                        { label: 'Commercial Paper', statement: 'BS', order: 208, indent: 1 }],
    ['DebtCurrent',                                            { label: 'Total Current Debt', statement: 'BS', order: 209 }],
    ['OtherLiabilitiesCurrent',                                { label: 'Other Current Liabilities', statement: 'BS', order: 210 }],
    ['LiabilitiesCurrent',                                     { label: 'Total Current Liabilities', statement: 'BS', order: 220, bold: true }],
    ['LongTermDebtNoncurrent',                                 { label: 'Long-term Debt', statement: 'BS', order: 230 }],
    ['LongTermDebt',                                           { label: 'Long-term Debt', statement: 'BS', order: 230 }],
    ['LongTermNotesPayable',                                   { label: 'Long-term Notes Payable', statement: 'BS', order: 231, indent: 1 }],
    ['OperatingLeaseLiabilityNoncurrent',                      { label: 'Long-term Lease Liabilities', statement: 'BS', order: 232 }],
    ['DeferredIncomeTaxLiabilitiesNet',                        { label: 'Deferred Tax Liabilities', statement: 'BS', order: 233 }],
    ['ContractWithCustomerLiabilityNoncurrent',                { label: 'Deferred Revenue (Long-term)', statement: 'BS', order: 234 }],
    ['DeferredRevenueNoncurrent',                              { label: 'Deferred Revenue (Long-term)', statement: 'BS', order: 235 }],
    ['OtherLiabilitiesNoncurrent',                             { label: 'Other Non-current Liabilities', statement: 'BS', order: 236 }],
    ['Liabilities',                                            { label: 'Total Liabilities', statement: 'BS', order: 240, bold: true }],
    ['CommonStockValue',                                       { label: 'Common Stock', statement: 'BS', order: 250, indent: 1 }],
    ['AdditionalPaidInCapital',                                { label: 'Additional Paid-in Capital', statement: 'BS', order: 251, indent: 1 }],
    ['RetainedEarningsAccumulatedDeficit',                     { label: 'Retained Earnings (Deficit)', statement: 'BS', order: 252, indent: 1 }],
    ['AccumulatedOtherComprehensiveIncomeLossNetOfTax',        { label: 'AOCI, Net of Tax', statement: 'BS', order: 253, indent: 1 }],
    ['TreasuryStockValue',                                     { label: 'Treasury Stock', statement: 'BS', order: 254, indent: 1 }],
    ['StockholdersEquity',                                     { label: "Total Stockholders' Equity", statement: 'BS', order: 260, bold: true }],
    ['StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest', { label: 'Total Equity (incl. NCI)', statement: 'BS', order: 261, bold: true }],

    // ── CASH FLOW – Operating ─────────────────────────────────────────────
    ['NetIncomeLoss',                                          { label: 'Net Income', statement: 'CF', order: 100 }],
    ['ProfitLoss',                                             { label: 'Net Income (incl. NCI)', statement: 'CF', order: 101 }],
    ['DepreciationDepletionAndAmortization',                   { label: 'Depreciation & Amortization', statement: 'CF', order: 110, indent: 1 }],
    ['DepreciationAndAmortization',                            { label: 'Depreciation & Amortization', statement: 'CF', order: 110, indent: 1 }],
    ['Depreciation',                                           { label: 'Depreciation', statement: 'CF', order: 111, indent: 1 }],
    ['AmortizationOfDeferredCharges',                          { label: 'Amortization of Deferred Charges', statement: 'CF', order: 112, indent: 1 }],
    ['ShareBasedCompensation',                                 { label: 'Stock-Based Compensation', statement: 'CF', order: 115, indent: 1 }],
    ['AllocatedShareBasedCompensationExpense',                 { label: 'Stock-Based Compensation', statement: 'CF', order: 115, indent: 1 }],
    ['DeferredIncomeTaxExpenseBenefit',                        { label: 'Deferred Income Taxes', statement: 'CF', order: 116, indent: 1 }],
    ['GainLossOnDispositionOfAssets',                          { label: 'Gain on Asset Disposition', statement: 'CF', order: 117, indent: 1 }],
    ['IncreaseDecreaseInAccountsReceivable',                   { label: 'Change in Accounts Receivable', statement: 'CF', order: 120, indent: 1 }],
    ['IncreaseDecreaseInInventories',                          { label: 'Change in Inventories', statement: 'CF', order: 121, indent: 1 }],
    ['IncreaseDecreaseInPrepaidDeferredExpenseAndOtherAssets', { label: 'Change in Prepaid & Other Assets', statement: 'CF', order: 122, indent: 1 }],
    ['IncreaseDecreaseInAccountsPayable',                      { label: 'Change in Accounts Payable', statement: 'CF', order: 123, indent: 1 }],
    ['IncreaseDecreaseInAccruedLiabilities',                   { label: 'Change in Accrued Liabilities', statement: 'CF', order: 124, indent: 1 }],
    ['IncreaseDecreaseInDeferredRevenue',                      { label: 'Change in Deferred Revenue', statement: 'CF', order: 125, indent: 1 }],
    ['IncreaseDecreaseInContractWithCustomerLiability',        { label: 'Change in Deferred Revenue', statement: 'CF', order: 125, indent: 1 }],
    ['IncreaseDecreaseInIncomeTaxesPayable',                   { label: 'Change in Income Taxes Payable', statement: 'CF', order: 126, indent: 1 }],
    ['IncreaseDecreaseInOperatingCapital',                     { label: 'Change in Working Capital', statement: 'CF', order: 127, indent: 1 }],
    ['IncreaseDecreaseInOperatingLiabilities',                 { label: 'Change in Operating Liabilities', statement: 'CF', order: 128, indent: 1 }],
    ['OtherNoncashIncomeExpense',                              { label: 'Other Non-cash Items', statement: 'CF', order: 129, indent: 1 }],
    ['NetCashProvidedByUsedInOperatingActivities',             { label: 'Operating Cash Flow', statement: 'CF', order: 140, bold: true }],
    ['PaymentsToAcquirePropertyPlantAndEquipment',             { label: 'Capital Expenditures', statement: 'CF', order: 150, indent: 1 }],
    ['PaymentsForCapitalImprovements',                         { label: 'Capital Improvements', statement: 'CF', order: 151, indent: 1 }],
    ['PaymentsToAcquireAvailableForSaleSecurities',            { label: 'Purchases of AFS Securities', statement: 'CF', order: 155, indent: 1 }],
    ['PaymentsToAcquireAvailableForSaleSecuritiesDebt',        { label: 'Purchases of Debt Securities', statement: 'CF', order: 156, indent: 1 }],
    ['PaymentsToAcquireOtherInvestments',                      { label: 'Purchases of Other Investments', statement: 'CF', order: 157, indent: 1 }],
    ['ProceedsFromMaturitiesPrepaymentsAndCallsOfAvailableForSaleSecurities', { label: 'Proceeds – Maturities of Investments', statement: 'CF', order: 158, indent: 1 }],
    ['ProceedsFromSaleOfAvailableForSaleSecurities',           { label: 'Proceeds – Sale of Investments', statement: 'CF', order: 159, indent: 1 }],
    ['ProceedsFromSaleOfAvailableForSaleSecuritiesDebt',       { label: 'Proceeds – Sale of Debt Securities', statement: 'CF', order: 160, indent: 1 }],
    ['ProceedsFromMaturitiesPrepaymentsAndCallsOfHeldToMaturitySecurities', { label: 'Proceeds – HTM Securities', statement: 'CF', order: 161, indent: 1 }],
    ['PaymentsToAcquireBusinessesNetOfCashAcquired',           { label: 'Acquisitions, Net of Cash', statement: 'CF', order: 162, indent: 1 }],
    ['PaymentsToAcquireBusinessesGross',                       { label: 'Acquisitions (Gross)', statement: 'CF', order: 163, indent: 1 }],
    ['ProceedsFromDivestitureOfBusinesses',                    { label: 'Proceeds from Divestitures', statement: 'CF', order: 164, indent: 1 }],
    ['NetCashProvidedByUsedInInvestingActivities',             { label: 'Investing Cash Flow', statement: 'CF', order: 170, bold: true }],
    ['PaymentsForRepurchaseOfCommonStock',                     { label: 'Share Repurchases', statement: 'CF', order: 180, indent: 1 }],
    ['PaymentsForRepurchaseOfEquity',                          { label: 'Share Repurchases', statement: 'CF', order: 180, indent: 1 }],
    ['PaymentsOfDividends',                                    { label: 'Dividends Paid', statement: 'CF', order: 181, indent: 1 }],
    ['PaymentsOfDividendsCommonStock',                         { label: 'Dividends Paid (Common)', statement: 'CF', order: 182, indent: 1 }],
    ['ProceedsFromIssuanceOfLongTermDebt',                     { label: 'Proceeds from Debt Issuance', statement: 'CF', order: 183, indent: 1 }],
    ['ProceedsFromDebtNetOfIssuanceCosts',                     { label: 'Proceeds from Debt (Net)', statement: 'CF', order: 184, indent: 1 }],
    ['ProceedsFromIssuanceOfDebt',                             { label: 'Proceeds from Debt', statement: 'CF', order: 184, indent: 1 }],
    ['ProceedsFromIssuanceOfCommonStock',                      { label: 'Proceeds from Stock Issuance', statement: 'CF', order: 185, indent: 1 }],
    ['ProceedsFromStockOptionsExercised',                      { label: 'Proceeds from Options', statement: 'CF', order: 185, indent: 1 }],
    ['RepaymentsOfLongTermDebt',                               { label: 'Repayment of Long-term Debt', statement: 'CF', order: 186, indent: 1 }],
    ['RepaymentsOfDebt',                                       { label: 'Repayment of Debt', statement: 'CF', order: 187, indent: 1 }],
    ['RepaymentsOfLinesOfCredit',                              { label: 'Repayment of Lines of Credit', statement: 'CF', order: 188, indent: 1 }],
    ['ProceedsFromRepaymentsOfCommercialPaper',                { label: 'Commercial Paper, Net', statement: 'CF', order: 189, indent: 1 }],
    ['ProceedsFromIssuanceOfCommercialPaper',                  { label: 'Proceeds from Commercial Paper', statement: 'CF', order: 190, indent: 1 }],
    ['RepaymentsOfCommercialPaper',                            { label: 'Repayment of Commercial Paper', statement: 'CF', order: 191, indent: 1 }],
    ['ProceedsFromLongTermLinesOfCredit',                      { label: 'Proceeds from Lines of Credit', statement: 'CF', order: 192, indent: 1 }],
    ['NetCashProvidedByUsedInFinancingActivities',             { label: 'Financing Cash Flow', statement: 'CF', order: 200, bold: true }],
    ['EffectOfExchangeRateOnCashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', { label: 'FX Effect on Cash', statement: 'CF', order: 205, indent: 1 }],
    ['CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect', { label: 'Net Change in Cash', statement: 'CF', order: 210, bold: true }],
    ['NetCashProvidedByUsedInContinuingOperations',            { label: 'Net Change in Cash (Cont. Ops)', statement: 'CF', order: 211 }],
  ];

  const factsObj2 = facts?.facts as Record<string, unknown> | undefined;
  const usGaap2 = factsObj2?.['us-gaap'] as Record<string, { units?: Record<string, XbrlDataPoint[]> }> | undefined;

  const rawISMap = new Map<number, RawLineItem & { order: number }>();
  const rawBSMap = new Map<number, RawLineItem & { order: number }>();
  const rawCFMap = new Map<number, RawLineItem & { order: number }>();
  const seenLabel: Record<string, boolean> = {};

  if (usGaap2) {
    for (const [concept, def] of CONCEPT_DEFS) {
      const key = def.statement + '|' + def.label;
      if (seenLabel[key]) continue;

      const conceptData = usGaap2[concept];
      if (!conceptData?.units) continue;
      const unitData: XbrlDataPoint[] =
        (conceptData.units.USD as XbrlDataPoint[] | undefined) ||
        (conceptData.units.shares as XbrlDataPoint[] | undefined) ||
        (conceptData.units.pure as XbrlDataPoint[] | undefined) ||
        (Object.values(conceptData.units)[0] as XbrlDataPoint[] | undefined) || [];

      if (unitData.length === 0) continue;

      const vals = allPeriods.map((period) => {
        const d = period.endDate;
        const form = period.periodType === 'annual' ? '10-K' : '10-Q';
        if (def.statement === 'BS') {
          const bsForm = (period.periodType === 'annual' || impliedQ4Map.has(d)) ? '10-K' : '10-Q';
          return lookup(unitData, d, bsForm);
        }
        const q3End = impliedQ4Map.get(d);
        if (q3End) {
          return sub(lookup(unitData, d, '10-K'), lookupYTD(unitData, q3End, 9));
        }
        return lookupFlow(unitData, d, form);
      });

      if (vals.every((v) => v === undefined)) continue;
      seenLabel[key] = true;

      const item = { concept, label: def.label, vals, bold: def.bold, indent: def.indent, scale: def.scale, order: def.order };
      const targetMap = def.statement === 'IS' ? rawISMap : def.statement === 'BS' ? rawBSMap : rawCFMap;
      if (!targetMap.has(def.order) || concept === 'Revenues' || concept === 'NetIncomeLoss' || concept === 'Assets') {
        targetMap.set(def.order * 1000 + Object.keys(seenLabel).length, item);
      }
    }
  }

  const sortAndStrip = (map: Map<number, RawLineItem & { order: number }>): RawLineItem[] =>
    Array.from(map.values())
      .sort((a, b) => a.order - b.order)
      .map(({ order: _o, ...rest }) => rest);

  return {
    incomeStatements,
    balanceSheets,
    cashFlows,
    columnHeaders,
    rawIncomeStatement: sortAndStrip(rawISMap),
    rawBalanceSheet: sortAndStrip(rawBSMap),
    rawCashFlow: sortAndStrip(rawCFMap),
  };
}
