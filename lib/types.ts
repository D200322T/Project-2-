export interface CompanyInfo {
  ticker: string;
  name: string;
  cik: string;
  sic: string;
  sicDescription: string;
  exchange: string;
  description?: string;
}

export interface FinancialPeriod {
  label: string;       // e.g. "2023", "Q1 2024"
  periodType: 'annual' | 'quarterly';
  year: number;
  quarter?: number;    // 1-4
  endDate: string;     // ISO date
  filingDate?: string;
}

export interface IncomeStatement {
  period: FinancialPeriod;
  // Revenue
  revenue?: number;
  costOfRevenue?: number;
  grossProfit?: number;
  // Operating expenses
  researchAndDevelopment?: number;
  sellingGeneralAdmin?: number;
  restructuringCharges?: number;
  otherOperatingExpenses?: number;
  totalOperatingExpenses?: number;
  // Operating income
  operatingIncome?: number;
  // Below-the-line
  interestIncome?: number;
  interestExpense?: number;         // stored negative
  otherNonOperatingIncome?: number; // signed: positive = income
  totalNonOperatingIncome?: number; // net of all below-the-line items
  // Pre-tax
  incomeBeforeTax?: number;
  incomeTax?: number;
  // Net income breakdown
  netIncomeFromContinuingOps?: number;
  discontinuedOperations?: number;
  netIncome?: number;
  // Per share
  eps?: number;
  epsDiluted?: number;
  sharesOutstanding?: number;
  sharesDiluted?: number;
  // Company-reported non-GAAP (key-value)
  adjustedMetrics?: Record<string, number>;
}

export interface BalanceSheet {
  period: FinancialPeriod;
  cashAndEquivalents?: number;
  shortTermInvestments?: number;
  accountsReceivable?: number;
  inventory?: number;
  totalCurrentAssets?: number;
  propertyPlantEquipment?: number;
  goodwill?: number;
  intangibleAssets?: number;
  totalAssets?: number;
  accountsPayable?: number;
  shortTermDebt?: number;
  accruedLiabilities?: number;
  totalCurrentLiabilities?: number;
  longTermDebt?: number;
  totalLiabilities?: number;
  totalEquity?: number;
  retainedEarnings?: number;
}

export interface CashFlowStatement {
  period: FinancialPeriod;
  // Operating
  netIncome?: number;
  depreciation?: number;
  stockBasedCompensation?: number;
  changesInWorkingCapital?: number; // signed: negative = cash usage
  otherOperatingAdjustments?: number;
  operatingCashFlow?: number;
  // Investing
  capitalExpenditures?: number;     // stored negative
  freeCashFlow?: number;
  acquisitions?: number;            // stored negative
  investments?: number;
  investingCashFlow?: number;
  // Financing
  debtIssuance?: number;
  debtRepayment?: number;           // stored negative
  dividends?: number;               // stored negative
  shareRepurchases?: number;        // stored negative
  financingCashFlow?: number;
  // Net
  netChangeInCash?: number;
}

export interface RawLineItem {
  concept: string;
  label: string;
  vals: (number | undefined)[];
  bold?: boolean;
  indent?: number;
  scale?: 'M' | 'B' | 'raw';
}

export interface AdjustedMetricsReconciliation {
  metricName: string;
  gaapBase: string;
  adjustments: Array<{ description: string; amount?: number }>;
}

export interface EarningsTranscript {
  quarter: string;
  date: string;
  url: string;
  content: string;
}

export interface ExtractedFinancials {
  incomeStatements: IncomeStatement[];
  balanceSheets: BalanceSheet[];
  cashFlows: CashFlowStatement[];
  columnHeaders: string[];
  rawIncomeStatement: RawLineItem[];
  rawBalanceSheet: RawLineItem[];
  rawCashFlow: RawLineItem[];
}

export interface ResearchReport {
  companyInfo: CompanyInfo;
  generatedAt: string;
  columnHeaders: string[];
  incomeStatements: IncomeStatement[];
  balanceSheets: BalanceSheet[];
  cashFlows: CashFlowStatement[];
  adjustedReconciliations: AdjustedMetricsReconciliation[];
  rawIncomeStatement: RawLineItem[];
  rawBalanceSheet: RawLineItem[];
  rawCashFlow: RawLineItem[];
  // AI-generated sections
  analystName: string;
  rating?: string;
  priceTarget?: number;
  companyDescription: string;
  investmentThesis: string;
  bullCase: string;
  bearCase: string;
  businessOverview: string;
  managementAndCapitalAllocation: string;
  productServiceDetails: string;
  barrierToEntry: string;
  competitiveLandscape: string;
  pricingAndContracts: string;
  customerAnalysis: string;
  kpisAndOperatingMetrics: string;
  financialAnalysis: string;
  seasonality: string;
  corporateActivity: string;
  capitalStructure: string;
  capexAndFCF: string;
  foreignExchangeAndMacro: string;
  regulatoryAndESG: string;
  keyRisks: string;
  adjustedMetricsNote?: string;
  outlook: string;
}
