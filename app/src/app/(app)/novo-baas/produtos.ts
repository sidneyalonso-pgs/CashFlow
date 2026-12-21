export type FaixaMes = { de: string; ate: string; valor: string };
export type Repasse = { produto: string; perc: string };

export const PRODUTOS_REPASSE: Record<string, string> = {
  mensalidade_master: "Mensalidade da conta Master",
  mensalidade_sub: "Mensalidade das subcontas",
  taxa_abertura: "Taxa de abertura de conta",
  pix_ted: "PIX e TED",
};

export type ContaRecebimento = { id: string; rotulo: string; banco: string; cnpj: string | null; agencia: string | null; conta: string | null; chave_pix: string | null };

/** Taxas por transação acordadas no contrato. "cobrar" entra no faturamento; os demais tratamentos não cobram agora. */
export type TaxaTrat = "cobrar" | "isento" | "depois" | "ja_cobrado";
export type Taxa = { valor: string; trat: TaxaTrat; mes: string };
export type Taxas = { pix_in: Taxa; pix_out: Taxa; ted: Taxa };
export const TAXAS_ROTULO: Record<keyof Taxas, string> = { pix_in: "Pix entrada (por transação)", pix_out: "Pix saída (por transação)", ted: "TED (por transação)" };
export const TRATAMENTOS: Record<TaxaTrat, string> = {
  cobrar: "Cobrar normalmente",
  isento: "Isento (não cobrar)",
  depois: "Zerado agora — cobrar depois",
  ja_cobrado: "Já cobrado (não cobrar de novo)",
};
export const taxaVazia = (): Taxa => ({ valor: "", trat: "cobrar", mes: "" });

/** Meses reais (YYYY-MM) de cada faixa, a partir do início da cobrança. Mês 1 = início. */
export function mesesDoCalendario(inicio: string, faixas: { de: number; ate: number | null; valor: number }[], total = 18): { ym: string; valor: number | null }[] {
  if (!/^\d{4}-\d{2}$/.test(inicio)) return [];
  const [y, m] = inicio.split("-").map(Number);
  return Array.from({ length: total }, (_, i) => {
    const n = i + 1;
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    const f = faixas.find((x) => n >= x.de && (x.ate === null || n <= x.ate));
    return { ym: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, valor: f ? f.valor : null };
  });
}
