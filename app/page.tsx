'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function HomePage() {
  const [ticker, setTicker] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const t = ticker.trim().toUpperCase();
    if (!t) return;
    setLoading(true);
    router.push(`/report/${t}`);
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: '#000' }}
    >
      {/* ── Nav ─────────────────────────────────────────────────────────── */}
      <nav
        className="px-10 py-6"
        style={{ borderBottom: '1px solid #1c1c1c' }}
      >
        <span
          className="text-xs font-semibold tracking-[0.3em] uppercase"
          style={{ color: '#e8a85f' }}
        >
          DJT Advisors
        </span>
      </nav>

      {/* ── Center ──────────────────────────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center px-6">
        <div className="w-full max-w-sm">
          <form onSubmit={handleSubmit} className="space-y-3">
            <input
              type="text"
              value={ticker}
              onChange={(e) => setTicker(e.target.value.toUpperCase())}
              placeholder="Ticker Symbol"
              maxLength={10}
              autoFocus
              disabled={loading}
              className="w-full text-3xl font-light text-center tracking-wide bg-transparent focus:outline-none pb-4"
              style={{
                color: '#fff7dd',
                borderBottom: '1px solid #252525',
                caretColor: '#e8a85f',
              }}
              onFocus={(e) => (e.currentTarget.style.borderBottomColor = '#e8a85f')}
              onBlur={(e) => (e.currentTarget.style.borderBottomColor = '#252525')}
            />

            <button
              type="submit"
              disabled={loading || !ticker.trim()}
              className="w-full py-4 text-sm font-semibold tracking-[0.15em] uppercase transition-colors duration-150 disabled:opacity-20 disabled:cursor-not-allowed"
              style={{ backgroundColor: '#e8a85f', color: '#000', borderRadius: 2 }}
              onMouseEnter={(e) => {
                if (!loading && ticker.trim())
                  e.currentTarget.style.backgroundColor = '#fff7dd';
              }}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#e8a85f')}
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span
                    className="w-3.5 h-3.5 border-2 border-t-transparent rounded-full animate-spin"
                    style={{ borderColor: '#000', borderTopColor: 'transparent' }}
                  />
                  Initializing
                </span>
              ) : (
                'Generate Report'
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
