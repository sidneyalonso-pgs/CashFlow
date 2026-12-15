export type FaixaMes = { de: string; ate: string; valor: string };
export type Repasse = { produto: string; perc: string };

export const PRODUTOS_REPASSE: Record<string, string> = {
  mensalidade_master: "Mensalidade da conta Master",
  mensalidade_sub: "Mensalidade das subcontas",
  taxa_abertura: "Taxa de abertura de conta",
  pix_ted: "PIX e TED",
};

/** Conta da PagSmile que recebe o Pix do setup quando o cliente ainda não tem conta cadastrada. */
export const CONTAS_PIX: Record<string, { banco: string; cnpj: string; ag: string; conta: string; chave: string; rotulo: string }> = {
  inter: { rotulo: "Pagsmile IP (Inter)", banco: "Inter (077)", cnpj: "37.753.531/0001-65", ag: "1", conta: "35635543-8", chave: "49446f76-6577-4ab9-8dca-33fad32efbe2" },
};
