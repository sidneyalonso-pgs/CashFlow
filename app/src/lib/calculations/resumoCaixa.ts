import type { createClient } from "../supabase/server";
import { carregaFluxoCaixa } from "./fluxoCaixaRelatorio";
import { getAccountBalanceAsOf, getAccountDailyMovements } from "./accountBalance";
import { DATA_CORTE } from "../corte";

/**
 * Resumo diário do caixa de uma empresa, para a prévia na tela e a mensagem no Slack.
 * Só valores: sem nomes de fornecedor ou cliente. Linha sem valor não aparece.
 */

type Cliente = ReturnType<typeof createClient>;
type Linha = [rotulo: string, valor: string];
export type Bloco = { titulo: string; linhas: Linha[] };

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const soma = (l: any[], f: (x: any) => number) => l.reduce((a, x) => a + Math.round(f(x) * 100), 0) / 100;
const linhas = (pares: Array<[string, number]>): Linha[] => pares.filter(([, v]) => Math.round(v * 100) !== 0).map(([r, v]) => [r, brl(v)]);
const ehRepasse = (p: any) => /^repasse/i.test(p.description ?? "") || /repasse/i.test(p.categories?.name ?? "");

function fimDaSemana(dia: string): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return d.toISOString().slice(0, 10);
}

const ORDEM_RECEITAS = ["Fee Pix", "Fee TED", "Fee TEF", "CCME", "Conta PI", "Fee Onboarding", "Tarifa avulsa", "Mensalidade", "Setup", "Outras receitas"];

function tipoReceita(r: any): string {
  const t = `${r.componente ?? ""} ${r.description ?? ""} ${r.categories?.name ?? ""}`.toLowerCase();
  if (/fee_pix|fee pix/.test(t)) return "Fee Pix";
  if (/fee_ted|fee ted/.test(t)) return "Fee TED";
  if (/fee_tef|fee tef/.test(t)) return "Fee TEF";
  if (/rem_ccme|ccme/.test(t)) return "CCME";
  if (/rem_spi|conta pi|remunera\S+ pi/.test(t)) return "Conta PI";
  if (/onboarding/.test(t)) return "Fee Onboarding";
  if (/setup/.test(t)) return "Setup";
  if (/avuls|adicional/.test(t)) return "Tarifa avulsa";
  if (/mensalidade/.test(t)) return "Mensalidade";
  return "Outras receitas";
}

/** Último dia em que o saldo do extrato bateu com o do Treasury, por conta com extrato importado. */
async function validacoes(supabase: Cliente, companyId: string, contas: any[], hoje: string): Promise<Linha[]> {
  const out: Linha[] = [];
  for (const conta of contas) {
    const { data: entradas } = await supabase
      .from("bank_statement_entries")
      .select("entry_date, amount, direction, bank_balance, created_at")
      .eq("bank_account_id", conta.id)
      .gte("entry_date", DATA_CORTE)
      .lte("entry_date", hoje)
      .order("created_at");
    if (!entradas?.length) continue;
    const dias = new Map<string, { liquido: number; saldo: number | null }>();
    for (const e of entradas as any[]) {
      const d = dias.get(e.entry_date) ?? { liquido: 0, saldo: null };
      d.liquido += (e.direction === "saida" ? -1 : 1) * Math.round(Number(e.amount) * 100);
      if (e.bank_balance !== null) d.saldo = Math.round(Number(e.bank_balance) * 100);
      dias.set(e.entry_date, d);
    }
    const datas = Array.from(dias.keys()).sort();
    const primeiro = datas[0];
    const ultimo = datas[datas.length - 1];
    const vespera = new Date(`${primeiro}T12:00:00Z`);
    vespera.setUTCDate(vespera.getUTCDate() - 1);
    const [mov, abertura] = await Promise.all([
      getAccountDailyMovements(supabase, conta.id, companyId, primeiro, ultimo),
      getAccountBalanceAsOf(supabase, conta.id, companyId, vespera.toISOString().slice(0, 10)),
    ]);
    let saldo = Math.round(abertura * 100);
    let bateu = "";
    for (const d of Array.from(new Set([...datas, ...Object.keys(mov)])).sort()) {
      const m = mov[d];
      const doDia = m ? Math.round((m.inflow - m.outflow) * 100) : 0;
      saldo += doDia;
      const extrato = dias.get(d);
      if (!extrato) continue;
      if (extrato.saldo !== null ? extrato.saldo === saldo : extrato.liquido === doDia) bateu = d;
    }
    out.push([conta.nickname ?? conta.bank_name, bateu ? `bateu até ${dm(bateu)}` : "com diferença"]);
  }
  return out;
}

export async function montaResumoCaixa(supabase: Cliente, companyId: string, hoje: string): Promise<Bloco[]> {
  const [{ data: baixas }, { data: abertos }, { data: recebidos }, { data: faturas }, { data: contas }] = await Promise.all([
    supabase
      .from("payment_realizations")
      .select("amount, payments!inner(description, company_id, deleted_at, categories(name))")
      .eq("paid_at", hoje)
      .eq("payments.company_id", companyId)
      .is("payments.deleted_at", null),
    supabase
      .from("payments")
      .select("description, gross_amount, due_date, notes, status, categories(name), payment_realizations(amount)")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .not("status", "in", '("pago","cancelado")')
      .lte("due_date", hoje),
    supabase
      .from("revenue_realizations")
      .select("amount, revenues!inner(description, componente, company_id, deleted_at, categories(name))")
      .eq("received_at", hoje)
      .eq("revenues.company_id", companyId)
      .is("revenues.deleted_at", null),
    supabase.from("billing_invoices").select("total").eq("company_id", companyId).eq("data_pgto", hoje).not("revenue_id", "is", null),
    supabase.from("bank_accounts").select("id, nickname, bank_name, counts_as_available_cash").eq("company_id", companyId).order("bank_name"),
  ]);

  const falta = (p: any) => {
    const r = p.payment_realizations == null ? [] : ([] as any[]).concat(p.payment_realizations);
    return Number(p.gross_amount) - (p.status === "pago_parcialmente" ? soma(r, (x) => Number(x.amount)) : 0);
  };
  // projeções são estimativas: não são conta a baixar
  const reais = ((abertos ?? []) as any[]).filter((p) => !/^projecao/.test(p.notes ?? ""));
  const deHoje = reais.filter((p) => p.due_date === hoje);
  const vencidos = reais.filter((p) => p.due_date < hoje);
  const pagos = (baixas ?? []) as any[];

  const porTipo = new Map<string, number>();
  for (const r of (recebidos ?? []) as any[]) {
    const t = tipoReceita(r.revenues);
    porTipo.set(t, (porTipo.get(t) ?? 0) + Math.round(Number(r.amount) * 100));
  }
  const receitas = linhas(ORDEM_RECEITAS.map((t) => [t, (porTipo.get(t) ?? 0) / 100] as [string, number]));
  if (receitas.length) receitas.push(["Total", brl(soma((recebidos ?? []) as any[], (x) => Number(x.amount)))]);

  const todas = (contas ?? []) as any[];
  const ate = fimDaSemana(hoje);
  const fluxo = await carregaFluxoCaixa(supabase, { companyId, from: hoje, to: ate, hoje });
  // saldo realizado até hoje: abertura do dia + o que já foi baixado hoje
  const disponiveis = new Set(todas.filter((c) => c.counts_as_available_cash).map((c) => c.id));
  const disponivel = soma(fluxo.contas.filter((c) => c.id && disponiveis.has(c.id)), (c) => c.saldoFinal);

  return [
    {
      titulo: "💸 PAGAMENTOS",
      linhas: linhas([
        ["Baixados hoje", soma(pagos, (x) => Number(x.amount))],
        ["Pendentes de hoje", soma(deHoje, falta)],
        ["Vencidos sem baixa", soma(vencidos, falta)],
      ]),
    },
    { titulo: "💰 RECEITAS LANÇADAS", linhas: receitas },
    {
      titulo: "🧾 FATURAMENTO DE HOJE",
      linhas: linhas([
        ["Faturas recebidas", soma((faturas ?? []) as any[], (x) => Number(x.total))],
        ["Repasses pagos", soma(pagos.filter((x) => ehRepasse(x.payments)), (x) => Number(x.amount))],
        ["Repasses a pagar hoje", soma(deHoje.filter(ehRepasse), falta)],
      ]),
    },
    { titulo: "🏦 VALIDAÇÃO EXTRATO x TREASURY", linhas: await validacoes(supabase, companyId, todas, hoje) },
    {
      titulo: "🏛️ SALDOS POR CONTA",
      // todas as contas, na data de hoje; a soma delas é o saldo administrativo
      linhas: fluxo.contas.filter((c) => c.id || c.saldoFinal !== 0).map((c) => [c.conta, brl(c.saldoFinal)] as Linha),
    },
    {
      titulo: "📈 SALDOS",
      linhas: [
        ["Disponível", brl(disponivel)],
        ["Administrativo do dia", brl(fluxo.saldoFinal)],
        [`Previsto até ${dm(ate)}`, brl(fluxo.saldoFinalProj)],
      ],
    },
  ].filter((b) => b.linhas.length > 0) as Bloco[];
}

export function textoDoResumo(blocos: Bloco[]): string {
  return blocos
    .map((b) => `${b.titulo}\n${b.linhas.map(([r, v]) => `   ${`${r} `.padEnd(26, ".")} ${v}`).join("\n")}`)
    .join("\n\n");
}
