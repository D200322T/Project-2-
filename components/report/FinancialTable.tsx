interface TableRow {
  label: string;
  vals: string[];
  bold?: boolean;
  isPercent?: boolean;
}

interface FinancialTableProps {
  title: string;
  headers: string[];
  rows: TableRow[];
  qStartIdx: number;
}

export function FinancialTable({
  title,
  headers,
  rows,
  qStartIdx,
}: FinancialTableProps) {
  return (
    <div>
      <div className="bg-[#1a2744] text-white text-xs font-bold tracking-wider uppercase px-3 py-2">
        {title}
      </div>
      <table className="financial-table">
        <thead>
          <tr>
            <th className="text-left">Metric</th>
            {headers.map((h, i) => (
              <th
                key={i}
                className={
                  i === qStartIdx
                    ? 'quarterly-separator border-l-2 border-[#c9a84c]'
                    : ''
                }
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className={row.bold ? 'subtotal' : ''}>
              <td
                className={`text-left ${row.bold ? 'font-bold' : ''} ${
                  row.isPercent ? 'text-gray-500 italic pl-4' : ''
                }`}
              >
                {row.label}
              </td>
              {row.vals.map((val, vi) => {
                const isNeg =
                  !row.isPercent && val !== '—' && val.startsWith('-');
                return (
                  <td
                    key={vi}
                    className={[
                      vi < qStartIdx ? 'annual-col' : '',
                      vi === qStartIdx
                        ? 'quarterly-separator border-l-2 border-[#c9a84c]'
                        : '',
                      row.bold ? 'font-bold' : '',
                      row.isPercent ? 'text-gray-500 italic' : '',
                      isNeg ? 'text-red-600' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    {val}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
