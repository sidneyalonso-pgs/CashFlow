import Decimal from "decimal.js";
import type { createClient } from "@/lib/supabase/server";
import { scopeAccounts, transferDirection } from "./transfers";

/**
 * Relatório de fluxo de caixa de uma empresa (ou de uma conta dela) entre duas datas:
 * saldo inicial, todos os movimentos do período com saldo acumulado e saldo final — o REALIZADO
 * (já pago/recebido) e o PROJETADO (ainda por pagar/receber).
 *
 * Realizado: mesma regra de saldo do Cash Flow (`accountBalance.ts`) — saldo cadastrado da conta +
 * pagamentos pagos + receitas recebidas + investimentos (sem o saldo de abertura) + transferências,
 * cada um pela conta bancária do lançamento e pela data em que foi realizado.
 *
 * Projetado:
 *  - saídas = pagamentos ainda não pagos, na data de vencimento, pelo que falta pagar (valor bruto
 *    menos o já pago, nos parciais);
 *  - entradas = receitas ainda não recebidas, na data esperada, pelo valor PONDERADO pela
 *    probabilidade (`weighted_amount`).
 *  O que venceu e não foi liquidado continua na data original, marcado como "Atrasado". O que
 *  venceu ANTES do período não aparece nas linhas: entra no saldo inicial projetado.
 */

export type StatusMovimento = "Realizado" | "Projetado" | "Atrasado";

export type MovimentoFluxo = {
  data: string; // AAAA-MM-DD
  contaId: string | null;
  conta: string;
  origem: "Pagamento" | "Receita" | "Investimento" | "Transferência";
  tipo: string;
  descricao: string;
  contraparte: string;
  categoria?: string; // categoria do lançamento
  categoriaFornecedor?: string; // categoria do cadastro do fornecedor
  status: StatusMovimento;
  entrada: number;
  saida: number;
  saldo: number; // saldo acumulado só com o realizado
  saldoProj: number; // saldo acumulado com realizado + projetado (parte do saldo inicial projetado)
};

export type ResumoConta = {
  id: string | null;
  conta: string;
  saldoInicial: number; // realizado, até o dia anterior ao período
  entradas: number; // realizadas no período
  saidas: number;
  saldoFinal: number; // realizado
  anteriorProj: number; // projetado líquido (entradas − saídas) que venceu antes do período e segue em aberto
  entradasProj: number; // projetadas no período
  saidasProj: number;
  saldoFinalProj: number; // saldoFinal + anteriorProj + entradasProj − saidasProj
};

export type RelatorioFluxo = {
  contas: ResumoConta[];
  movimentos: MovimentoFluxo[];
  saldoInicial: number;
  entradas: number;
  saidas: number;
  saldoFinal: number;
  anteriorProj: number;
  entradasProj: number;
  saidasProj: number;
  saldoFinalProj: number;
};

const TIPO_TRANSFERENCIA: Record<string, string> = {
  pix_enviado: "Pix enviado",
  pix_recebido: "Pix recebido",
  ted_enviado: "TED enviado",
  ted_recebido: "TED recebido",
  transferencia_interna: "Transferência interna",
  reembolso: "Reembolso",
  debito_bancario: "Débito bancário",
  outro: "Outro",
};

const PAGINA = 1000;

/** O Supabase corta respostas em 1000 linhas: busca em páginas até acabar. */
async function todas<T>(
  busca: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; ; i += PAGINA) {
    const { data, error } = await busca(i, i + PAGINA - 1);
    if (error) throw new Error(error.message);
    const linhas = data ?? [];
    out.push(...linhas);
    if (linhas.length < PAGINA) break;
  }
  return out;
}

const rotuloConta = (a: { nickname: string | null; bank_name: string }) => a.nickname ?? a.bank_name;

export async function carregaFluxoCaixa(
  supabase: ReturnType<typeof createClient>,
  params: { companyId: string; bankAccountId?: string; from: string; to: string; hoje: string }
): Promise<RelatorioFluxo> {
  const { companyId, bankAccountId, from, to, hoje } = params;

  const { data: contasEmpresa } = await supabase
    .from("bank_accounts")
    .select("id, nickname, bank_name, initial_balance")
    .eq("company_id", companyId)
    .order("bank_name");
  const todasContas = contasEmpresa ?? [];
  const contas = bankAccountId ? todasContas.filter((a) => a.id === bankAccountId) : todasContas;
  const ids = contas.map((c) => c.id);
  const nomeConta = new Map(todasContas.map((a) => [a.id, rotuloConta(a)]));

  const vazio: RelatorioFluxo = {
    contas: [], movimentos: [], saldoInicial: 0, entradas: 0, saidas: 0, saldoFinal: 0,
    anteriorProj: 0, entradasProj: 0, saidasProj: 0, saldoFinalProj: 0,
  };
  if (ids.length === 0) return vazio;

  const [pagamentos, receitas, investimentos, transferencias, aPagar, aReceber] = await Promise.all([
    todas<any>((de, ate) =>
      supabase
        .from("payment_realizations")
        .select(
          "id, amount, paid_at, payments!inner(description, paying_bank_account_id, deleted_at, status, suppliers(legal_name, categories(name)), categories(name))"
        )
        .in("payments.paying_bank_account_id", ids)
        .is("payments.deleted_at", null)
        .in("payments.status", ["pago", "pago_parcialmente"])
        .lte("paid_at", to)
        .order("id")
        .range(de, ate)
    ),
    todas<any>((de, ate) =>
      supabase
        .from("revenue_realizations")
        .select("id, amount, received_at, revenues!inner(description, receiving_bank_account_id, deleted_at, status, categories(name))")
        .in("revenues.receiving_bank_account_id", ids)
        .is("revenues.deleted_at", null)
        .eq("revenues.status", "recebida")
        .lte("received_at", to)
        .order("id")
        .range(de, ate)
    ),
    todas<any>((de, ate) =>
      supabase
        .from("investments")
        .select("id, tipo, product, institution, applied_amount, applied_date, bank_account_id, is_opening_balance")
        .in("bank_account_id", ids)
        .lte("applied_date", to)
        .order("id")
        .range(de, ate)
    ),
    todas<any>((de, ate) =>
      supabase
        .from("transfers")
        .select(
          "id, tipo, description, counterpart_name, amount, transfer_date, company_id, to_company_id, from_account_id, to_account_id"
        )
        .or(`company_id.eq.${companyId},to_company_id.eq.${companyId}`)
        .lte("transfer_date", to)
        .order("id")
        .range(de, ate)
    ),
    // A pagar: tudo que não foi pago nem cancelado. Sem conta definida também entra (como o Cash Flow).
    todas<any>((de, ate) => {
      let q = supabase
        .from("payments")
        .select("id, description, gross_amount, due_date, status, paying_bank_account_id, suppliers(legal_name, categories(name)), categories(name), payment_realizations(amount)")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .not("status", "in", '("pago","cancelado")')
        .lte("due_date", to);
      if (bankAccountId) q = q.eq("paying_bank_account_id", bankAccountId);
      return q.order("id").range(de, ate);
    }),
    // A receber: tudo que não foi recebido nem cancelado, pelo valor ponderado.
    todas<any>((de, ate) => {
      let q = supabase
        .from("revenues")
        .select("id, description, weighted_amount, expected_date, status, receiving_bank_account_id, categories(name)")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .not("status", "in", '("recebida","cancelada")')
        .lte("expected_date", to);
      if (bankAccountId) q = q.eq("receiving_bank_account_id", bankAccountId);
      return q.order("id").range(de, ate);
    }),
  ]);

  type Bruto = Omit<MovimentoFluxo, "saldo" | "saldoProj"> & { ordem: number };
  const brutos: Bruto[] = [];
  const add = (m: Omit<Bruto, "ordem" | "status"> & { status?: StatusMovimento }) =>
    brutos.push({ ...m, status: m.status ?? "Realizado", ordem: m.entrada > 0 ? 0 : 1 });

  // ---------------- realizado ----------------
  for (const r of pagamentos) {
    const p = r.payments;
    add({
      data: r.paid_at,
      contaId: p.paying_bank_account_id,
      conta: nomeConta.get(p.paying_bank_account_id) ?? "—",
      origem: "Pagamento",
      tipo: "Pagamento",
      descricao: p.description ?? "",
      contraparte: p.suppliers?.legal_name ?? "",
      categoria: p.categories?.name ?? "",
      categoriaFornecedor: p.suppliers?.categories?.name ?? "",
      entrada: 0,
      saida: Number(r.amount),
    });
  }
  for (const r of receitas) {
    const v = r.revenues;
    add({
      data: r.received_at,
      contaId: v.receiving_bank_account_id,
      conta: nomeConta.get(v.receiving_bank_account_id) ?? "—",
      origem: "Receita",
      tipo: "Receita",
      descricao: v.description ?? "",
      contraparte: "",
      categoria: v.categories?.name ?? "",
      entrada: Number(r.amount),
      saida: 0,
    });
  }
  for (const i of investimentos) {
    if (i.is_opening_balance) continue;
    const resgate = i.tipo === "resgate";
    add({
      data: i.applied_date,
      contaId: i.bank_account_id,
      conta: nomeConta.get(i.bank_account_id) ?? "—",
      origem: "Investimento",
      tipo: resgate ? "Resgate de investimento" : "Aplicação em investimento",
      descricao: i.product ?? "",
      contraparte: i.institution ?? "",
      entrada: resgate ? Number(i.applied_amount) : 0,
      saida: resgate ? 0 : Number(i.applied_amount),
    });
  }
  const escopo = scopeAccounts(bankAccountId, contas);
  const { isInflow, isOutflow } = transferDirection(escopo, companyId);
  for (const t of transferencias) {
    const base = {
      data: t.transfer_date as string,
      origem: "Transferência" as const,
      tipo: TIPO_TRANSFERENCIA[t.tipo] ?? t.tipo,
      descricao: t.description ?? "",
      contraparte: t.counterpart_name ?? "",
    };
    // Entre duas contas do escopo, vira duas linhas (saída da origem e entrada no destino) que se anulam.
    if (isOutflow(t)) {
      const id = t.from_account_id && escopo.has(t.from_account_id) ? t.from_account_id : null;
      add({ ...base, contaId: id, conta: id ? nomeConta.get(id) ?? "—" : "Sem conta vinculada", entrada: 0, saida: Number(t.amount) });
    }
    if (isInflow(t)) {
      const id = t.to_account_id && escopo.has(t.to_account_id) ? t.to_account_id : null;
      add({ ...base, contaId: id, conta: id ? nomeConta.get(id) ?? "—" : "Sem conta vinculada", entrada: Number(t.amount), saida: 0 });
    }
  }

  // ---------------- projetado ----------------
  const statusProj = (data: string): StatusMovimento => (data < hoje ? "Atrasado" : "Projetado");
  for (const p of aPagar) {
    // Só o parcial tem parte já paga contada no realizado; nos demais, o valor cheio ainda está por sair.
    // O PostgREST devolve a relação como objeto (ou null) quando é 1:1, e como lista quando não é.
    const reals = p.payment_realizations == null ? [] : Array.isArray(p.payment_realizations) ? p.payment_realizations : [p.payment_realizations];
    const jaPago =
      p.status === "pago_parcialmente"
        ? reals.reduce((a: Decimal, r: any) => a.plus(r.amount), new Decimal(0))
        : new Decimal(0);
    const falta = new Decimal(p.gross_amount ?? 0).minus(jaPago);
    if (falta.lte(0)) continue;
    const id = p.paying_bank_account_id && nomeConta.has(p.paying_bank_account_id) ? p.paying_bank_account_id : null;
    add({
      data: p.due_date,
      contaId: id,
      conta: id ? nomeConta.get(id)! : "Sem conta vinculada",
      origem: "Pagamento",
      tipo: "Pagamento a pagar",
      descricao: p.description ?? "",
      contraparte: p.suppliers?.legal_name ?? "",
      categoria: (p as any).categories?.name ?? "",
      categoriaFornecedor: (p as any).suppliers?.categories?.name ?? "",
      status: statusProj(p.due_date),
      entrada: 0,
      saida: falta.toNumber(),
    });
  }
  for (const v of aReceber) {
    const valor = new Decimal(v.weighted_amount ?? 0);
    if (valor.lte(0)) continue;
    const id = v.receiving_bank_account_id && nomeConta.has(v.receiving_bank_account_id) ? v.receiving_bank_account_id : null;
    add({
      data: v.expected_date,
      contaId: id,
      conta: id ? nomeConta.get(id)! : "Sem conta vinculada",
      origem: "Receita",
      tipo: "Receita a receber",
      descricao: v.description ?? "",
      contraparte: "",
      categoria: (v as any).categories?.name ?? "",
      status: statusProj(v.expected_date),
      entrada: valor.toNumber(),
      saida: 0,
    });
  }

  // ---------------- resumo por conta ----------------
  type Acc = { ini: Decimal; ent: Decimal; sai: Decimal; ant: Decimal; entP: Decimal; saiP: Decimal };
  const zero = () => new Decimal(0);
  const resumo = new Map<string | null, Acc>();
  for (const c of contas) resumo.set(c.id, { ini: new Decimal(c.initial_balance ?? 0), ent: zero(), sai: zero(), ant: zero(), entP: zero(), saiP: zero() });
  resumo.set(null, { ini: zero(), ent: zero(), sai: zero(), ant: zero(), entP: zero(), saiP: zero() });

  const noPeriodo: Bruto[] = [];
  for (const m of brutos) {
    const r = resumo.get(m.contaId) ?? resumo.get(null)!;
    const real = m.status === "Realizado";
    if (m.data < from) {
      if (real) r.ini = r.ini.plus(m.entrada).minus(m.saida);
      else r.ant = r.ant.plus(m.entrada).minus(m.saida);
    } else {
      if (real) {
        r.ent = r.ent.plus(m.entrada);
        r.sai = r.sai.plus(m.saida);
      } else {
        r.entP = r.entP.plus(m.entrada);
        r.saiP = r.saiP.plus(m.saida);
      }
      noPeriodo.push(m);
    }
  }

  // ---------------- extrato com os dois saldos acumulados ----------------
  // Por data; no mesmo dia, entradas antes das saídas e o realizado antes do projetado.
  noPeriodo.sort(
    (a, b) =>
      a.data.localeCompare(b.data) ||
      a.ordem - b.ordem ||
      Number(a.status !== "Realizado") - Number(b.status !== "Realizado") ||
      a.conta.localeCompare(b.conta)
  );
  let saldoInicial = zero();
  let anterior = zero();
  for (const r of resumo.values()) {
    saldoInicial = saldoInicial.plus(r.ini);
    anterior = anterior.plus(r.ant);
  }
  let real = saldoInicial;
  let proj = saldoInicial.plus(anterior);
  const movimentos: MovimentoFluxo[] = noPeriodo.map(({ ordem: _o, ...m }) => {
    const liquido = new Decimal(m.entrada).minus(m.saida);
    if (m.status === "Realizado") real = real.plus(liquido);
    proj = proj.plus(liquido);
    return { ...m, saldo: real.toNumber(), saldoProj: proj.toNumber() };
  });

  const resumoContas: ResumoConta[] = [...contas.map((c) => c.id as string | null), null]
    .map((id) => {
      const r = resumo.get(id)!;
      const saldoFinal = r.ini.plus(r.ent).minus(r.sai);
      return {
        id,
        conta: id ? nomeConta.get(id) ?? "—" : "Sem conta vinculada",
        saldoInicial: r.ini.toNumber(),
        entradas: r.ent.toNumber(),
        saidas: r.sai.toNumber(),
        saldoFinal: saldoFinal.toNumber(),
        anteriorProj: r.ant.toNumber(),
        entradasProj: r.entP.toNumber(),
        saidasProj: r.saiP.toNumber(),
        saldoFinalProj: saldoFinal.plus(r.ant).plus(r.entP).minus(r.saiP).toNumber(),
      };
    })
    // "Sem conta vinculada" só aparece se houve algo nela
    .filter(
      (c) =>
        c.id !== null ||
        [c.saldoInicial, c.entradas, c.saidas, c.anteriorProj, c.entradasProj, c.saidasProj].some((v) => v !== 0)
    );

  const soma = (f: (c: ResumoConta) => number) => resumoContas.reduce((a, c) => a.plus(f(c)), zero()).toNumber();
  return {
    contas: resumoContas,
    movimentos,
    saldoInicial: soma((c) => c.saldoInicial),
    entradas: soma((c) => c.entradas),
    saidas: soma((c) => c.saidas),
    saldoFinal: soma((c) => c.saldoFinal),
    anteriorProj: soma((c) => c.anteriorProj),
    entradasProj: soma((c) => c.entradasProj),
    saidasProj: soma((c) => c.saidasProj),
    saldoFinalProj: soma((c) => c.saldoFinalProj),
  };
}
