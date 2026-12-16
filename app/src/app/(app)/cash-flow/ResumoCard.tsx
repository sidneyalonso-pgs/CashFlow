import type { ReactNode } from "react";

type Tom = "neutro" | "entrada" | "saida";

const VALOR: Record<Tom, string> = {
  neutro: "text-ps-ink",
  entrada: "text-ps-green-700",
  saida: "text-red-600",
};

export type ItemResumo = { rotulo: string; valor: string; tom?: Tom; destaque?: boolean; operador?: "+" | "−" | "=" };

/**
 * Faixa de resumo do Cash Flow: uma única superfície que lê como a conta
 * (saldo inicial + entradas − saídas = saldo final), só com tipografia, sem ícones.
 */
export function ResumoFaixa({ itens }: { itens: ItemResumo[] }) {
  return (
    <div className="bg-white rounded-ps border border-ps-navy/10 shadow-ps-sm mb-4 overflow-hidden">
      <dl className="grid grid-cols-2 lg:grid-cols-6 divide-x divide-y lg:divide-y-0 divide-ps-navy/10">
        {itens.map((i) => (
          <div key={i.rotulo} className={`px-5 py-4 min-w-0 ${i.destaque ? "bg-ps-navy-50" : ""}`}>
            <dt className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium leading-tight flex items-center gap-1.5">
              {i.operador && <span className="text-ps-navy/40 font-semibold normal-case tracking-normal text-sm">{i.operador}</span>}
              <span className="truncate">{i.rotulo}</span>
            </dt>
            <dd className={`mt-1.5 text-[20px] font-bold tabular-nums leading-tight whitespace-nowrap ${VALOR[i.tom ?? "neutro"]}`}>{i.valor}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Campo de filtro com o rótulo visível acima (os seletores soltos não diziam o que filtravam). */
export function Campo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 min-w-[150px]">
      <span className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">{rotulo}</span>
      {children}
    </label>
  );
}

export type LinhaSaldoAdminView = { empresa: string; total: string; quantidade: number };

/**
 * Saldo administrativo por empresa: soma do saldo realizado de todas as contas da empresa (na Pagsmile IP, a conta
 * Controle Pilotos entra na soma). Começa recolhido: o total do grupo fica visível no título e o detalhe abre sob demanda.
 */
export function SaldoAdminFaixa({ linhas, ate, total }: { linhas: LinhaSaldoAdminView[]; ate: string; total?: string }) {
  if (linhas.length === 0) return null;
  return (
    <details className="group bg-white rounded-ps border border-ps-navy/10 shadow-ps-sm mb-4 overflow-hidden">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 hover:bg-ps-bg-2/40 [&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ps-navy/30">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="w-4 h-4 shrink-0 text-ps-muted transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden="true">
          <path d="m9 6 6 6-6 6" />
        </svg>
        <span className="text-sm font-semibold text-ps-ink">Saldo administrativo</span>
        <span className="hidden sm:inline text-xs text-ps-muted">soma de todas as contas de cada empresa, em {ate}</span>
        {total && <span className="ml-auto text-sm font-bold tabular-nums text-ps-ink">{total}</span>}
      </summary>
      <div className="overflow-x-auto border-t border-ps-navy/10">
        <table className="w-full text-sm">
          <thead className="text-[11px] uppercase tracking-[0.1em] text-ps-muted">
            <tr>
              <th className="text-left font-medium px-5 py-2">Empresa</th>
              <th className="text-right font-medium px-5 py-2">Saldo administrativo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-ps-navy/5">
            {linhas.map((l) => (
              <tr key={l.empresa}>
                <td className="px-5 py-2.5 text-ps-ink">
                  {l.empresa} <span className="text-xs text-ps-muted">({l.quantidade} {l.quantidade === 1 ? "conta" : "contas"})</span>
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums font-semibold text-ps-ink">{l.total}</td>
              </tr>
            ))}
          </tbody>
          {total && linhas.length > 1 && (
            <tfoot className="border-t border-ps-navy/10 bg-ps-navy-50">
              <tr>
                <td className="px-5 py-2.5 font-semibold text-ps-ink">Total do grupo</td>
                <td className="px-5 py-2.5 text-right tabular-nums font-bold text-ps-ink">{total}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </details>
  );
}
