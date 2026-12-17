/**
 * Criticidade de lançamentos vencidos (somente apresentação: não muda status, valores nem totais).
 *
 * Faixas por dias de atraso. São uma PROPOSTA de partida — ajuste aqui e todas as telas seguem.
 *  - atenção: 1 a 3 dias
 *  - alta:    4 a 7 dias
 *  - crítica: mais de 7 dias
 */
export const LIMITES_ATRASO = { atencao: 1, alta: 4, critica: 8 } as const;

export type Criticidade = "nenhuma" | "atencao" | "alta" | "critica";

export const ROTULO_CRITICIDADE: Record<Criticidade, string> = {
  nenhuma: "",
  atencao: "Atenção",
  alta: "Alta",
  critica: "Crítica",
};

export const ESTILO_CRITICIDADE: Record<Criticidade, string> = {
  nenhuma: "",
  atencao: "bg-yellow-100 text-yellow-800",
  alta: "bg-orange-100 text-orange-800",
  critica: "bg-red-100 text-red-700",
};

/** Hoje no horário de Brasília (UTC-3), AAAA-MM-DD. */
export function hojeBrasiliaISO(): string {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Dias de atraso de um vencimento em relação a hoje (0 se ainda não venceu). */
export function diasDeAtraso(vencimento: string | null | undefined, hoje: string = hojeBrasiliaISO()): number {
  if (!vencimento || vencimento >= hoje) return 0;
  return Math.round((Date.parse(hoje) - Date.parse(vencimento)) / 86400000);
}

export function criticidadePorAtraso(dias: number): Criticidade {
  if (dias >= LIMITES_ATRASO.critica) return "critica";
  if (dias >= LIMITES_ATRASO.alta) return "alta";
  if (dias >= LIMITES_ATRASO.atencao) return "atencao";
  return "nenhuma";
}
