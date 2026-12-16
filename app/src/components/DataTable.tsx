export function DataTable<T>({
  columns,
  rows,
  rowKey,
  emptyMessage = "Nenhum registro encontrado.",
}: {
  columns: Array<{ header: React.ReactNode; cell: (row: T) => React.ReactNode }>;
  rows: T[];
  rowKey: (row: T) => string;
  emptyMessage?: string;
}) {
  return (
      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-auto min-h-[240px] max-h-[calc(100vh-300px)] print:max-h-none print:overflow-visible">
      <table className="w-full text-sm">
        <thead className="sticky top-0 z-10 bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide shadow-[0_1px_0_rgba(0,0,0,0.06)]">
          <tr>
            {columns.map((c, i) => (
              <th key={i} className="text-left px-4 py-3 whitespace-nowrap">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr id={rowKey(row)} key={rowKey(row)} className="border-t border-ps-navy/5 transition-colors hover:bg-ps-bg-2/60 target:bg-yellow-50 target:ring-2 target:ring-yellow-300">
              {columns.map((c, i) => (
                <td key={i} className="px-4 py-3 whitespace-nowrap">
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-ps-muted">
                {emptyMessage}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
