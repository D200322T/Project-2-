import { NextRequest, NextResponse } from 'next/server';
import { getCompanyInfo, extractFinancials } from '@/lib/edgar';

export async function GET(request: NextRequest) {
  const ticker = request.nextUrl.searchParams.get('ticker');
  if (!ticker) {
    return NextResponse.json({ error: 'Ticker required' }, { status: 400 });
  }

  try {
    const companyInfo = await getCompanyInfo(ticker);
    const financials = await extractFinancials(companyInfo.cik);
    return NextResponse.json({ companyInfo, financials });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Unknown error occurred';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
