import { NextRequest, NextResponse } from 'next/server';
import { fetchEarningsTranscripts } from '@/lib/transcripts';

export async function GET(request: NextRequest) {
  const ticker = request.nextUrl.searchParams.get('ticker');
  if (!ticker) {
    return NextResponse.json({ error: 'Ticker required' }, { status: 400 });
  }

  try {
    const transcripts = await fetchEarningsTranscripts(ticker, 4);
    return NextResponse.json({ transcripts });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : 'Unknown error occurred';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
