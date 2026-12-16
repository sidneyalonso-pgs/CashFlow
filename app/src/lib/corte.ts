/**
 * Data de corte da visualização (Treasury 2.0).
 * O histórico anterior continua salvo no banco, mas não é exibido nas telas.
 * Itens ainda em aberto (a pagar / a receber) continuam visíveis mesmo com data anterior,
 * porque seguem sendo obrigações reais.
 * Saldos NÃO mudam: continuam calculados com todo o histórico (o saldo de abertura em
 * 30/11 é o saldo acumulado até a data).
 */
export const DATA_CORTE = "2026-12-01";

/** Maior entre a data informada pelo usuário e a data de corte. */
export function desdeCorte(data?: string | null): string {
  return data && data > DATA_CORTE ? data : DATA_CORTE;
}

/** Ano/mês mínimos exibíveis. */
export const CORTE_ANO = Number(DATA_CORTE.slice(0, 4));
export const CORTE_MES = Number(DATA_CORTE.slice(5, 7));
