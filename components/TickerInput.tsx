'use client';

interface TickerInputProps {
  value: string;
  onChange: (val: string) => void;
  onSubmit: () => void;
  loading?: boolean;
}

export function TickerInput({
  value,
  onChange,
  onSubmit,
  loading = false,
}: TickerInputProps) {
  return (
    <div className="relative">
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        onKeyDown={(e) => e.key === 'Enter' && !loading && onSubmit()}
        placeholder="Enter Ticker Symbol"
        className="w-full px-6 py-5 text-2xl tracking-widest text-center bg-white border-0 rounded-sm shadow-2xl focus:outline-none focus:ring-2 focus:ring-[#c9a84c] placeholder-gray-300 uppercase"
        style={{ fontFamily: 'Georgia, serif', letterSpacing: '0.2em' }}
        maxLength={10}
        disabled={loading}
      />
      {loading && (
        <div className="absolute right-4 top-1/2 transform -translate-y-1/2">
          <div className="w-5 h-5 border-2 border-[#c9a84c] border-t-transparent rounded-full animate-spin" />
        </div>
      )}
    </div>
  );
}
