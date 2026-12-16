/**
 * Saldo administrativo por empresa = soma do saldo realizado de TODAS as contas da empresa
 * (inclusive as que não contam como caixa disponível). Na Pagsmile IP isso inclui a conta
 * "Controle Pilotos", cujo saldo é controlado pelos pilotos; ela aparece separada só para leitura.
 *
 * O saldo de cada conta segue a mesma fórmula do saldo bancário do sistema: saldo inicial cadastrado
 * + receitas recebidas − pagamentos pagos + resgates − aplicações ± transferências, até a data.
 * Tudo em centavos inteiros para não acumular erro de arredondamento.
 */

/** A conta é reconhecida pelo apelido: o nome é do negócio e pode ser renomeado no cadastro. */
export const CONTA_CONTROLE_PILOTOS = /controle\s+pilotos/i;

export type ContaBase = { id: string; nickname: string | null; bank_name: string | null; company_id: string; initial_balance: number | string | null };
export type MovimentosConta = {
  pagamentos: Array<{ amount: number | string; paid_at: string; conta: string | null }>;
  receitas: Array<{ amount: number | string; received_at: string; conta: string | null }>;
  investimentos: Array<{ tipo: string; applied_amount: number | string; applied_date: string; bank_account_id: string | null; is_opening_balance: boolean | null }>;
  transferencias: Array<{ amount: number | string; transfer_date: string; from_account_id: string | null; to_account_id: string | null }>;
};
export type LinhaSaldoAdmin = {
  empresaId: string;
  contas: number; // soma das contas, exceto Controle Pilotos
  controlePilotos: number | null; // null = a empresa não tem essa conta
  total: number; // saldo administrativo
  quantidade: number; // nº de contas somadas
};

const cent = (v: number | string | null | undefined) => Math.round(Number(v ?? 0) * 100);

export function saldosPorConta(contas: ContaBase[], mov: MovimentosConta, ate: string): Map<string, number> {
  const s = new Map<string, number>(contas.map((c) => [c.id, cent(c.initial_balance)]));
  const soma = (id: string | null | undefined, v: number) => {
    if (id && s.has(id)) s.set(id, (s.get(id) ?? 0) + v);
  };
  for (const p of mov.pagamentos) if (p.paid_at <= ate) soma(p.conta, -cent(p.amount));
  for (const r of mov.receitas) if (r.received_at <= ate) soma(r.conta, cent(r.amount));
  for (const i of mov.investimentos) {
    if (i.is_opening_balance || i.applied_date > ate) continue;
    soma(i.bank_account_id, (i.tipo === "resgate" ? 1 : -1) * cent(i.applied_amount));
  }
  for (const t of mov.transferencias) {
    if (t.transfer_date > ate) continue;
    soma(t.to_account_id, cent(t.amount));
    soma(t.from_account_id, -cent(t.amount));
  }
  return s;
}

export function saldoAdministrativoPorEmpresa(contas: ContaBase[], saldos: Map<string, number>): LinhaSaldoAdmin[] {
  const porEmpresa = new Map<string, LinhaSaldoAdmin>();
  for (const c of contas) {
    const l = porEmpresa.get(c.company_id) ?? { empresaId: c.company_id, contas: 0, controlePilotos: null, total: 0, quantidade: 0 };
    const v = saldos.get(c.id) ?? 0;
    if (CONTA_CONTROLE_PILOTOS.test(`${c.nickname ?? ""} ${c.bank_name ?? ""}`)) l.controlePilotos = (l.controlePilotos ?? 0) + v;
    else l.contas += v;
    l.total += v;
    l.quantidade += 1;
    porEmpresa.set(c.company_id, l);
  }
  // volta para reais
  return Array.from(porEmpresa.values()).map((l) => ({
    ...l,
    contas: l.contas / 100,
    controlePilotos: l.controlePilotos == null ? null : l.controlePilotos / 100,
    total: l.total / 100,
  }));
}
