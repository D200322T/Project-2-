import { NextRequest } from 'next/server';
import { getCompanyInfo, extractFinancials } from '@/lib/edgar';
import { fetchEarningsTranscripts } from '@/lib/transcripts';
import { generateResearchReport } from '@/lib/claude';
import { ResearchReport } from '@/lib/types';

export const runtime = 'edge';
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const body = (await request.json()) as { ticker?: string };
  const { ticker } = body;

  if (!ticker) {
    return new Response(JSON.stringify({ error: 'Ticker required' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const encoder = new TextEncoder();
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();

  const sendEvent = async (event: string, data: unknown) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    await writer.write(encoder.encode(payload));
  };

  // Run async processing in background
  (async () => {
    try {
      await sendEvent('progress', {
        step: 'Fetching company information from SEC EDGAR...',
        pct: 5,
      });

      const companyInfo = await getCompanyInfo(ticker.toUpperCase());
      await sendEvent('progress', {
        step: `Found ${companyInfo.name} (CIK: ${companyInfo.cik})`,
        pct: 15,
      });

      await sendEvent('progress', {
        step: 'Fetching financials and transcripts in parallel...',
        pct: 20,
      });
      const [financials, transcripts] = await Promise.all([
        extractFinancials(companyInfo.cik),
        fetchEarningsTranscripts(ticker.toUpperCase(), 2),
      ]);
      await sendEvent('progress', {
        step: `Retrieved ${financials.incomeStatements.length} periods of data · ${transcripts.length} transcript${transcripts.length !== 1 ? 's' : ''}`,
        pct: 55,
      });

      await sendEvent('progress', {
        step: 'Generating research report with Claude Sonnet...',
        pct: 65,
      });
      const aiSections = await generateResearchReport(
        companyInfo,
        financials,
        transcripts
      );
      await sendEvent('progress', {
        step: 'Report generation complete',
        pct: 95,
      });

      const report: ResearchReport = {
        companyInfo,
        generatedAt: new Date().toISOString(),
        columnHeaders: financials.columnHeaders,
        incomeStatements: financials.incomeStatements,
        balanceSheets: financials.balanceSheets,
        cashFlows: financials.cashFlows,
        rawIncomeStatement: financials.rawIncomeStatement,
        rawBalanceSheet: financials.rawBalanceSheet,
        rawCashFlow: financials.rawCashFlow,
        adjustedReconciliations: [],
        analystName: aiSections.analystName,
        rating: aiSections.rating,
        companyDescription: aiSections.companyDescription || '',
        investmentThesis: aiSections.investmentThesis || '',
        bullCase: aiSections.bullCase || '',
        bearCase: aiSections.bearCase || '',
        businessOverview: aiSections.businessOverview || '',
        managementAndCapitalAllocation: aiSections.managementAndCapitalAllocation || '',
        productServiceDetails: aiSections.productServiceDetails || '',
        barrierToEntry: aiSections.barrierToEntry || '',
        competitiveLandscape: aiSections.competitiveLandscape || '',
        pricingAndContracts: aiSections.pricingAndContracts || '',
        customerAnalysis: aiSections.customerAnalysis || '',
        kpisAndOperatingMetrics: aiSections.kpisAndOperatingMetrics || '',
        financialAnalysis: aiSections.financialAnalysis || '',
        seasonality: aiSections.seasonality || '',
        corporateActivity: aiSections.corporateActivity || '',
        capitalStructure: aiSections.capitalStructure || '',
        capexAndFCF: aiSections.capexAndFCF || '',
        foreignExchangeAndMacro: aiSections.foreignExchangeAndMacro || '',
        regulatoryAndESG: aiSections.regulatoryAndESG || '',
        keyRisks: aiSections.keyRisks || '',
        adjustedMetricsNote: aiSections.adjustedMetricsNote,
        outlook: aiSections.outlook || '',
      };

      await sendEvent('complete', report);
    } catch (error: unknown) {
      const raw = error instanceof Error ? error.message : String(error);
      // Detect Anthropic credit exhaustion
      const isCreditsError =
        raw.includes('credit balance is too low') ||
        raw.includes('insufficient_quota') ||
        raw.includes('billing') ||
        raw.includes('402');
      await sendEvent('error', {
        message: isCreditsError ? 'CREDITS_EXHAUSTED' : raw,
      });
    } finally {
      await writer.close();
    }
  })();

  return new Response(stream.readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
