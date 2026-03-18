interface ReportSectionProps {
  title: string;
  children: React.ReactNode;
  preformatted?: boolean;
}

export function ReportSection({
  title,
  children,
  preformatted = false,
}: ReportSectionProps) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <div className="w-0.5 h-4 bg-[#c9a84c]" />
        <h3 className="text-[#1a2744] font-bold text-xs tracking-wider uppercase">
          {title}
        </h3>
      </div>
      <div
        className={`text-xs text-gray-700 leading-relaxed ${
          preformatted ? 'whitespace-pre-line' : ''
        }`}
      >
        {children}
      </div>
    </div>
  );
}
