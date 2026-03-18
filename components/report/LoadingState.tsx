interface LoadingStateProps {
  ticker: string;
  step: string;
  pct: number;
}

export function LoadingState({ ticker, step, pct }: LoadingStateProps) {
  return (
    <div className="min-h-screen bg-[#1a2744] flex items-center justify-center">
      <div className="text-center max-w-md px-6">
        <div className="text-[#c9a84c] text-xs tracking-[0.3em] uppercase mb-2">
          DJT ADVISORS, L.P.
        </div>
        <h2
          className="text-white text-2xl mb-8"
          style={{ fontFamily: 'Georgia, serif' }}
        >
          Generating Research Report
        </h2>
        <div className="text-4xl font-light text-white tracking-widest mb-8">
          {ticker}
        </div>
        <div className="space-y-3">
          <div className="h-1 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#c9a84c] rounded-full transition-all duration-700"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="text-gray-300 text-sm">{step}</p>
        </div>
        <p className="text-gray-500 text-xs mt-8">
          This may take 1–3 minutes. Please keep this tab open.
        </p>
      </div>
    </div>
  );
}
