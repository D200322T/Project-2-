import { EarningsTranscript } from './types';

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.5',
};

// Search for earnings call transcripts on Motley Fool
export async function fetchEarningsTranscripts(
  ticker: string,
  limit: number = 4
): Promise<EarningsTranscript[]> {
  const transcripts: EarningsTranscript[] = [];
  const tickerLower = ticker.toLowerCase();

  // Collect transcript URLs from multiple sources
  const candidateUrls = await findTranscriptUrls(ticker, tickerLower);

  const fetched = await Promise.allSettled(
    candidateUrls.slice(0, limit).map(async (url) => {
      const r = await fetch(url, { headers: BROWSER_HEADERS });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      const content = extractTranscriptContent(html);
      if (!content || content.length < 500) throw new Error('No content');
      return {
        quarter: extractQuarterFromUrl(url),
        date: extractDateFromTranscript(html),
        url,
        content: content.slice(0, 12000),
      };
    })
  );

  for (const result of fetched) {
    if (result.status === 'fulfilled') transcripts.push(result.value);
  }

  return transcripts;
}

async function findTranscriptUrls(ticker: string, tickerLower: string): Promise<string[]> {
  const seen = new Set<string>();
  const urls: string[] = [];

  const addIfNew = (url: string) => {
    const normalized = url.split('?')[0].replace(/\/$/, '');
    if (!seen.has(normalized) && normalized.toLowerCase().includes(`-${tickerLower}-`)) {
      seen.add(normalized);
      urls.push(normalized);
    }
  };

  const extractLinks = (html: string, base = 'https://www.fool.com') => {
    const pattern = /href="(\/earnings\/call-transcripts\/[^"]+)"/g;
    for (const m of Array.from(html.matchAll(pattern))) {
      addIfNew(`${base}${m[1]}`);
    }
    const absPattern = /href="(https:\/\/www\.fool\.com\/earnings\/call-transcripts\/[^"]+)"/g;
    for (const m of Array.from(html.matchAll(absPattern))) {
      addIfNew(m[1]);
    }
  };

  // Fetch all sources in parallel
  const sources = [
    `https://www.fool.com/quote/nasdaq/${tickerLower}/`,
    `https://www.fool.com/quote/nyse/${tickerLower}/`,
    `https://www.fool.com/quote/nysemkt/${tickerLower}/`,
    `https://www.fool.com/quote/${tickerLower}/`,
    'https://www.fool.com/earnings-call-transcripts/',
  ];
  const results = await Promise.allSettled(
    sources.map((url) => fetch(url, { headers: BROWSER_HEADERS }).then((r) => r.ok ? r.text() : Promise.reject()))
  );
  for (const result of results) {
    if (result.status === 'fulfilled') extractLinks(result.value);
  }

  return urls;
}

function extractTranscriptContent(html: string): string {
  let text = html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

  const startMarkers = [
    'Prepared Remarks',
    'prepared remarks',
    'PREPARED REMARKS',
    'Operator',
  ];
  let startIdx = -1;
  for (const marker of startMarkers) {
    const idx = text.indexOf(marker);
    if (idx !== -1 && (startIdx === -1 || idx < startIdx)) {
      startIdx = idx;
    }
  }

  if (startIdx > 0) {
    text = text.substring(startIdx);
  }

  return text;
}

function extractDateFromTranscript(html: string): string {
  const datePattern =
    /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4}\b/i;
  const match = html.match(datePattern);
  return match ? match[0] : new Date().toISOString().split('T')[0];
}

function extractQuarterFromUrl(url: string): string {
  const match = url.match(/q(\d)-(\d{4})|(\d{4}).*?q(\d)/i);
  if (match) {
    if (match[1] && match[2]) return `Q${match[1]} ${match[2]}`;
    if (match[3] && match[4]) return `Q${match[4]} ${match[3]}`;
  }
  return 'Recent Quarter';
}
