import { CompanyInfo } from '@/lib/types';

interface ReportHeaderProps {
  companyInfo: CompanyInfo;
  rating?: string;
  analystName: string;
  generatedAt: string;
  companyDescription: string;
}

export function ReportHeader({
  companyInfo,
  rating,
  analystName,
  generatedAt,
  companyDescription,
}: ReportHeaderProps) {
  return (
    <div className="bg-[#1a2744] px-8 py-6">
      <div className="flex items-start justify-between">
        <div>
          <div className="text-[#c9a84c] text-xs tracking-[0.3em] uppercase mb-1">
            DJT ADVISORS, L.P.
          </div>
          <h1
            className="text-white text-2xl font-bold"
            style={{ fontFamily: 'Georgia, serif' }}
          >
            {companyInfo.name}
          </h1>
          <div className="text-gray-300 text-sm mt-1">
            {companyInfo.ticker} · {companyInfo.exchange} ·{' '}
            {companyInfo.sicDescription}
          </div>
        </div>
        <div className="text-right">
          <div
            className={`text-lg font-bold px-4 py-2 rounded-sm ${
              rating === 'OUTPERFORM'
                ? 'bg-green-600 text-white'
                : rating === 'UNDERPERFORM'
                ? 'bg-red-600 text-white'
                : 'bg-gray-500 text-white'
            }`}
          >
            {rating || 'INITIATION'}
          </div>
          <div className="text-gray-400 text-xs mt-2">
            {analystName} |{' '}
            {new Date(generatedAt).toLocaleDateString('en-US', {
              month: 'long',
              day: 'numeric',
              year: 'numeric',
            })}
          </div>
        </div>
      </div>
      <div className="mt-4 border-t border-[#c9a84c] opacity-40" />
      <p className="text-gray-200 text-sm mt-4 leading-relaxed max-w-4xl">
        {companyDescription}
      </p>
    </div>
  );
}
