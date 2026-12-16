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
