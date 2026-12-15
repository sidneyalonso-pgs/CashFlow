export type FaixaMes = { de: string; ate: string; valor: string };
export type Repasse = { produto: string; perc: string };

export const PRODUTOS_REPASSE: Record<string, string> = {
  mensalidade_master: "Mensalidade da conta Master",
  mensalidade_sub: "Mensalidade das subcontas",
  taxa_abertura: "Taxa de abertura de conta",
  pix_ted: "PIX e TED",
};

export type ContaRecebimento = { id: string; rotulo: string; banco: string; cnpj: string | null; agencia: string | null; conta: string | null; chave_pix: string | null };
