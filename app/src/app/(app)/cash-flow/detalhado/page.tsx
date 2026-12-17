import { desdeCorte, DATA_CORTE } from "@/lib/corte";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { todasLinhas } from "@/lib/supabase/paginar";
import { PageHeader } from "@/components/PageHeader";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";
import { CollapsiblePanel } from "@/components/CollapsiblePanel";
import { formatBRL, sumMoney } from "@/lib/calculations/money";
import { scopeAccounts, transferDirection } from "@/lib/calculations/transfers";
import { contaPadraoDaEmpresa, precisaContaPadrao } from "@/lib/calculations/defaultAccount";
import { DetalhadoTable, type DayRow } from "./DetalhadoTable";

const TRANSFER_LABELS: Record<string, string> = {
  pix_enviado: "Pix enviado",
  pix_recebido: "Pix recebido",
  ted_enviado: "TED enviado",
  ted_recebido: "TED recebido",
  reembolso: "Reembolso",
  debito_bancario: "Débito bancário",
  transferencia_interna: "Transferência entre contas",
};

function formatShort(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Receita da Central Piloto mostra o dia a que se refere: "Fee Pix (ref. 06/10/2026)". As demais, só o nome. */
function rotuloReceita(nome: string, referencia?: string | null) {
  if (!referencia) return nome;
  const [a, m, d] = String(referencia).split("-");
  return `${nome} (ref. ${d}/${m}/${a})`;
}

function groupSum(
  items: Array<{ label: string; amount: number; href?: string }>
): Array<{ label: string; value: number; href?: string }> {
  // agrupa por rótulo + link — assim só junta linhas que são de fato o mesmo lançamento
  // repetido; registros diferentes (href diferente) continuam separados e clicáveis
  const map = new Map<string, { value: number; href?: string }>();
  for (const it of items) {
    const key = `${it.label}|${it.href ?? ""}`;
    const existing = map.get(key);
    map.set(key, { value: (existing?.value ?? 0) + it.amount, href: it.href });
  }
  return Array.from(map.entries())
    .map(([key, v]) => ({ label: key.split("|")[0], value: v.value, href: v.href }))
    .sort((a, b) => b.value - a.value);
}

export default async function CashFlowDetalhadoPage({
  searchParams,
}: {
  searchParams: { company_id?: string; bank_account_id?: string; date_from?: string; date_to?: string; prev_company_id?: string };
}) {
  const supabase = createClient();
  const companyId = searchParams.company_id;
  const rawBankAccountId = searchParams.bank_account_id;
  // o formulário reenvia todos os campos juntos: sem isto, "todas as contas" (valor inicial do
  // select, antes de qualquer escolha) parece uma escolha deliberada assim que a empresa muda
  // só conta como "mudou" quando o próprio formulário confirma qual era a empresa antes —
  // um link externo que já chegue com company_id + bank_account_id definidos (sem o campo
  // oculto) não deve ter a conta escolhida sobrescrita pelo padrão
  const empresaMudou = searchParams.prev_company_id !== undefined && companyId !== searchParams.prev_company_id;

  // Ao escolher (ou trocar de) empresa, pré-seleciona a conta padrão dela — mesma regra do
  // Cash Flow, para as duas telas abrirem já no filtro certo. "Todas as contas" depois de já
  // estar na empresa é explícito e nunca é sobrescrito.
  if (companyId) {
    const { data: contasDaEmpresa } = await supabase.from("bank_accounts").select("id").eq("company_id", companyId);
    const idsValidos = new Set((contasDaEmpresa ?? []).map((a) => a.id));
    if (precisaContaPadrao(rawBankAccountId, idsValidos, empresaMudou)) {
      const padrao = await contaPadraoDaEmpresa(supabase, companyId);
      const params = new URLSearchParams();
      for (const [chave, valor] of Object.entries(searchParams)) {
        if (valor !== undefined && chave !== "prev_company_id") params.set(chave, valor as string);
      }
      if (padrao) params.set("bank_account_id", padrao);
      else params.delete("bank_account_id");
      // registra a empresa como "já resolvida" no destino, senão a página redirecionada
      // acha de novo que a empresa mudou e redireciona pra si mesma sem parar
      params.set("prev_company_id", companyId);
      redirect(`/cash-flow/detalhado?${params.toString()}`);
    }
  }

  const bankAccountId = rawBankAccountId && rawBankAccountId !== "todas" ? rawBankAccountId : undefined;

  const today = new Date();
  const defaultFrom = new Date(today.getFullYear(), today.getMonth(), 1).toISOString().slice(0, 10);
  const defaultTo = new Date(today.getFullYear(), today.getMonth() + 1, 0).toISOString().slice(0, 10);
  // Data de corte: nada anterior a ela é exibido (histórico fica só no banco)
  const dateFrom = desdeCorte(searchParams.date_from || defaultFrom);
  const dateTo = desdeCorte(searchParams.date_to || defaultTo);

  let bankAccountsQuery = supabase
    .from("bank_accounts")
    .select("id, nickname, bank_name, initial_balance, blocked_balance, counts_as_available_cash, company_id");
  let paymentRealizationsQuery = supabase
    .from("payment_realizations")
    .select("amount, paid_at, payments!inner(id, company_id, paying_bank_account_id, description, suppliers(legal_name))")
    .is("payments.deleted_at", null).in("payments.status", ["pago", "pago_parcialmente"])
    .gte("paid_at", dateFrom)
    .lte("paid_at", dateTo);
  let provisionedPaymentsQuery = supabase
    .from("payments")
    .select("id, gross_amount, due_date, company_id, paying_bank_account_id, description, suppliers(legal_name)")
    .is("deleted_at", null)
    .not("status", "in", '("pago","cancelado")')
    .gte("due_date", dateFrom)
    .lte("due_date", dateTo);
  let revenueRealizationsQuery = supabase
    .from("revenue_realizations")
    .select("amount, received_at, revenues!inner(id, company_id, receiving_bank_account_id, description, competence_date, categories(name))")
    .is("revenues.deleted_at", null).eq("revenues.status", "recebida")
    .gte("received_at", dateFrom)
    .lte("received_at", dateTo);
  let provisionedRevenuesQuery = supabase
    .from("revenues")
    .select("id, expected_amount, expected_date, company_id, receiving_bank_account_id, description, competence_date, categories(name)")
    .is("deleted_at", null)
    .not("status", "in", '("recebida","cancelada")')
    .gte("expected_date", dateFrom)
    .lte("expected_date", dateTo);
  let investmentsQuery = supabase
    .from("investments")
    .select("id, tipo, product, institution, applied_amount, applied_date, company_id, bank_account_id, is_opening_balance")
    .gte("applied_date", dateFrom)
    .lte("applied_date", dateTo);
  let transfersQuery = supabase
    .from("transfers")
    .select("id, tipo, amount, transfer_date, description, counterpart_name, company_id, to_company_id, from_account_id, to_account_id")
    .gte("transfer_date", dateFrom)
    .lte("transfer_date", dateTo);

  if (companyId) {
    bankAccountsQuery = bankAccountsQuery.eq("company_id", companyId);
    paymentRealizationsQuery = paymentRealizationsQuery.eq("payments.company_id", companyId);
    provisionedPaymentsQuery = provisionedPaymentsQuery.eq("company_id", companyId);
    revenueRealizationsQuery = revenueRealizationsQuery.eq("revenues.company_id", companyId);
    provisionedRevenuesQuery = provisionedRevenuesQuery.eq("company_id", companyId);
    investmentsQuery = investmentsQuery.eq("company_id", companyId);
    // transferência entre empresas do grupo precisa aparecer nos dois lados: quem enviou
    // (company_id) e quem recebeu (to_company_id)
    transfersQuery = transfersQuery.or(`company_id.eq.${companyId},to_company_id.eq.${companyId}`);
  }

  const [
    { data: allBankAccounts },
    { data: paymentRealizationsRaw },
    { data: provisionedPaymentsRaw },
    { data: revenueRealizationsRaw },
    { data: provisionedRevenuesRaw },
    { data: investmentsRaw },
    { data: transfersRaw },
    { data: companies },
  ] = await Promise.all([
    bankAccountsQuery,
    todasLinhas(paymentRealizationsQuery),
    todasLinhas(provisionedPaymentsQuery),
    todasLinhas(revenueRealizationsQuery),
    todasLinhas(provisionedRevenuesQuery),
    todasLinhas(investmentsQuery),
    todasLinhas(transfersQuery),
    supabase.from("companies").select("id, legal_name, trade_name").order("legal_name"),
  ]);

  const paymentRealizations = bankAccountId
    ? (paymentRealizationsRaw ?? []).filter((r: any) => (r.payments as any)?.paying_bank_account_id === bankAccountId)
    : (paymentRealizationsRaw ?? []);
  const provisionedPayments = bankAccountId
    ? (provisionedPaymentsRaw ?? []).filter((p: any) => p.paying_bank_account_id === bankAccountId)
    : (provisionedPaymentsRaw ?? []);
  const revenueRealizations = bankAccountId
    ? (revenueRealizationsRaw ?? []).filter((r: any) => (r.revenues as any)?.receiving_bank_account_id === bankAccountId)
    : (revenueRealizationsRaw ?? []);
  const provisionedRevenues = bankAccountId
    ? (provisionedRevenuesRaw ?? []).filter((r: any) => r.receiving_bank_account_id === bankAccountId)
    : (provisionedRevenuesRaw ?? []);
  const investments = bankAccountId
    ? (investmentsRaw ?? []).filter((i: any) => i.bank_account_id === bankAccountId)
    : (investmentsRaw ?? []);

  // Transferências: mesma classificação do resumo executivo
  const scopeAccountIds = scopeAccounts(bankAccountId, (allBankAccounts ?? []) as { id: string }[]);
  const { isInflow: isTransferIn, isOutflow: isTransferOut } = transferDirection(scopeAccountIds, companyId);
  const allTransfers = (transfersRaw ?? []) as any[];
  const transferOutflows = allTransfers.filter(isTransferOut);
  const transferInflows = allTransfers.filter(isTransferIn);

  // saldo em conta inicial: saldo cadastrado + tudo que aconteceu (realizado) antes do início do range
  let priorPaymentsQuery = supabase
    .from("payment_realizations")
    .select("amount, paid_at, payments!inner(company_id, paying_bank_account_id)")
    .is("payments.deleted_at", null).in("payments.status", ["pago", "pago_parcialmente"])
    .lt("paid_at", dateFrom);
  let priorRevenuesQuery = supabase
    .from("revenue_realizations")
    .select("amount, received_at, revenues!inner(company_id, receiving_bank_account_id)")
    .is("revenues.deleted_at", null).eq("revenues.status", "recebida")
    .lt("received_at", dateFrom);
  let priorInvestmentsQuery = supabase
    .from("investments")
    .select("tipo, applied_amount, applied_date, company_id, bank_account_id, is_opening_balance")
    .lt("applied_date", dateFrom);
  let priorTransfersQuery = supabase
    .from("transfers")
    .select("tipo, amount, transfer_date, company_id, to_company_id, from_account_id, to_account_id")
    .lt("transfer_date", dateFrom);
  if (companyId) {
    priorPaymentsQuery = priorPaymentsQuery.eq("payments.company_id", companyId);
    priorRevenuesQuery = priorRevenuesQuery.eq("revenues.company_id", companyId);
    priorInvestmentsQuery = priorInvestmentsQuery.eq("company_id", companyId);
    priorTransfersQuery = priorTransfersQuery.or(`company_id.eq.${companyId},to_company_id.eq.${companyId}`);
  }
  const [{ data: priorPaymentsRaw }, { data: priorRevenuesRaw }, { data: priorInvestmentsRaw }, { data: priorTransfersRaw }] =
    await Promise.all([todasLinhas(priorPaymentsQuery), todasLinhas(priorRevenuesQuery), todasLinhas(priorInvestmentsQuery), todasLinhas(priorTransfersQuery)]);
  const priorPayments = bankAccountId
    ? (priorPaymentsRaw ?? []).filter((r: any) => (r.payments as any)?.paying_bank_account_id === bankAccountId)
    : (priorPaymentsRaw ?? []);
  const priorRevenues = bankAccountId
    ? (priorRevenuesRaw ?? []).filter((r: any) => (r.revenues as any)?.receiving_bank_account_id === bankAccountId)
    : (priorRevenuesRaw ?? []);
  const priorInvestments = bankAccountId
    ? (priorInvestmentsRaw ?? []).filter((i: any) => i.bank_account_id === bankAccountId)
    : (priorInvestmentsRaw ?? []);

  // Saldo inicial de TODAS as contas do escopo, inclusive as marcadas fora do caixa disponível (ex.: Controle
  // Pilotos). Os movimentos dessas contas já entram nas entradas e saídas abaixo; deixar só o saldo inicial de
  // fora subtraía esse valor de todos os dias e a abertura não batia com o saldo administrativo do Cash Flow.
  const initialCashBalance = sumMoney(
    (bankAccountId ? (allBankAccounts ?? []).filter((a: any) => a.id === bankAccountId) : allBankAccounts ?? []).map(
      (a: any) => a.initial_balance
    )
  );
  const blockedBalance = sumMoney(
    (bankAccountId ? (allBankAccounts ?? []).filter((a: any) => a.id === bankAccountId) : allBankAccounts ?? []).map(
      (a: any) => a.blocked_balance ?? 0
    )
  ).toNumber();
  const priorInflows = sumMoney(priorRevenues.map((r: any) => r.amount));
  const priorOutflows = sumMoney(priorPayments.map((p: any) => p.amount));
  const priorInvNet = sumMoney(
    priorInvestments
      .filter((i: any) => !i.is_opening_balance)
      .map((i: any) => (i.tipo === "resgate" ? Number(i.applied_amount) : -Number(i.applied_amount)))
  );

  const allPriorTransfers = (priorTransfersRaw ?? []) as any[];
  // uma transferência interna entre duas contas da própria empresa (ex.: "todas as contas") é
  // saída E entrada ao mesmo tempo — precisa somar os dois efeitos, não só um (se/senão),
  // senão ela vira uma saída pura e o saldo inicial de "todas as contas" cai artificialmente
  const priorTransferNet = sumMoney(allPriorTransfers.map((t: any) => (isTransferOut(t) ? -Number(t.amount) : 0))).plus(
    sumMoney(allPriorTransfers.map((t: any) => (isTransferIn(t) ? Number(t.amount) : 0)))
  );

  const openingBalance = initialCashBalance
    .plus(priorInflows)
    .minus(priorOutflows)
    .plus(priorInvNet)
    .plus(priorTransferNet)
    .toNumber();

  // "Saldo da conta" e "Saldo C/C + Investimentos" precisam refletir o disponível de verdade
  // (sem o bloqueado) em TODOS os dias, passados ou não — dinheiro bloqueado nunca é dinheiro
  // que dava pra usar, então nunca deve aparecer como parte do saldo disponível ali embaixo. O
  // saldo bancário bruto (com o bloqueado incluído) só aparece no card "Saldo bancário" lá em
  // cima, junto com o "Saldo bloqueado" separado.
  const openingBalanceDisponivel = openingBalance - blockedBalance;

  // saldo investido inicial: todo aplicação/resgate anterior ao período, incluindo os marcados
  // como saldo de abertura (eles representam principal já investido, não um movimento de caixa novo)
  const openingInvestedBalance = sumMoney(
    priorInvestments.map((i: any) => (i.tipo === "resgate" ? -Number(i.applied_amount) : Number(i.applied_amount)))
  ).toNumber();

  // agrupar por dia
  const days: string[] = [];
  for (let d = new Date(dateFrom + "T00:00:00Z"); d.toISOString().slice(0, 10) <= dateTo; d.setUTCDate(d.getUTCDate() + 1)) {
    days.push(d.toISOString().slice(0, 10));
  }

  let runningBalance = openingBalanceDisponivel;
  let cumulativeProvisaoSaidas = 0;
  let cumulativeProvisaoEntradas = 0;
  let cumulativeInvested = openingInvestedBalance;

  const dayRows: DayRow[] = days.map((day) => {
    type Item = { label: string; amount: number; href?: string };

    const saidasItems: Item[] = paymentRealizations
      .filter((p: any) => p.paid_at === day)
      .map((p: any) => ({
        label: p.payments?.suppliers?.legal_name ?? p.payments?.description ?? "Outros",
        amount: Number(p.amount),
        href: p.payments?.id ? `/pagamentos/${p.payments.id}` : undefined,
      }));
    const provisaoSaidasItems: Item[] = provisionedPayments
      .filter((p: any) => p.due_date === day)
      .map((p: any) => ({
        label: p.suppliers?.legal_name ?? p.description ?? "Outros",
        amount: Number(p.gross_amount),
        href: p.id ? `/pagamentos/${p.id}` : undefined,
      }));
    const entradasItems: Item[] = revenueRealizations
      .filter((r: any) => r.received_at === day)
      .map((r: any) => ({
        label: rotuloReceita(r.revenues?.categories?.name ?? r.revenues?.description ?? "Outras", r.revenues?.competence_date),
        amount: Number(r.amount),
        href: r.revenues?.id ? `/receitas#${r.revenues.id}` : undefined,
      }));
    const provisaoEntradasItems: Item[] = provisionedRevenues
      .filter((r: any) => r.expected_date === day)
      .map((r: any) => ({
        label: rotuloReceita(r.categories?.name ?? r.description ?? "Outras", r.competence_date),
        amount: Number(r.expected_amount),
        href: r.id ? `/receitas#${r.id}` : undefined,
      }));

    // transferências entram como saída/entrada realizada, igual ao resumo executivo
    saidasItems.push(
      ...transferOutflows
        .filter((t: any) => t.transfer_date === day)
        .map((t: any) => ({
          label: t.counterpart_name ?? t.description ?? TRANSFER_LABELS[t.tipo] ?? "Transferência",
          amount: Number(t.amount),
          href: t.id ? `/transferencias?mes=${day.slice(0, 7)}#${t.id}` : undefined,
        }))
    );
    entradasItems.push(
      ...transferInflows
        .filter((t: any) => t.transfer_date === day)
        .map((t: any) => ({
          label: t.counterpart_name ?? t.description ?? TRANSFER_LABELS[t.tipo] ?? "Transferência",
          amount: Number(t.amount),
          href: t.id ? `/transferencias?mes=${day.slice(0, 7)}#${t.id}` : undefined,
        }))
    );

    // partida dobrada do investimento: resgate credita a conta corrente (entrada) e debita a
    // posição investida; aplicação debita a conta corrente (saída) e credita a posição investida.
    // Aparece nos dois lados pra ficar visível — tanto em Saídas/Entradas quanto em Investimentos.
    // Os dois lados linkam pro mesmo lançamento em Investimentos, pra editar/corrigir rápido.
    const investimentoDoDia = investments.filter((i: any) => i.applied_date === day && !i.is_opening_balance);
    for (const inv of investimentoDoDia) {
      const label = `${inv.tipo === "resgate" ? "Resgate" : "Aplicação"}: ${inv.product ?? inv.institution ?? "Investimento"}`;
      const href = `/investimentos#${inv.id}`;
      if (inv.tipo === "resgate") {
        entradasItems.push({ label, amount: Number(inv.applied_amount), href });
      } else {
        saidasItems.push({ label, amount: Number(inv.applied_amount), href });
      }
    }
    const investimentoItems: Item[] = investimentoDoDia.map((i: any) => ({
      label: `${i.tipo === "resgate" ? "Resgate" : "Aplicação"}: ${i.product ?? i.institution ?? "Investimento"}`,
      amount: i.tipo === "resgate" ? -Number(i.applied_amount) : Number(i.applied_amount),
      href: `/investimentos#${i.id}`,
    }));

    const saidas = sumMoney(saidasItems.map((i) => i.amount)).toNumber();
    const provisaoSaidas = sumMoney(provisaoSaidasItems.map((i) => i.amount)).toNumber();
    const entradas = sumMoney(entradasItems.map((i) => i.amount)).toNumber();
    const provisaoEntradas = sumMoney(provisaoEntradasItems.map((i) => i.amount)).toNumber();
    // valor exibido no card/coluna de investimento: positivo quando aplicou mais do que resgatou no dia
    const investimento = investimentoDoDia.reduce(
      (acc: number, i: any) => acc + (i.tipo === "resgate" ? -Number(i.applied_amount) : Number(i.applied_amount)),
      0
    );

    // saldo investido: soma de tudo aplicado menos resgatado até esse dia, incluindo entradas
    // marcadas como saldo de abertura (não são movimento de caixa, mas são principal investido)
    const investedDelta = investments
      .filter((i: any) => i.applied_date === day)
      .reduce((acc: number, i: any) => acc + (i.tipo === "resgate" ? -Number(i.applied_amount) : Number(i.applied_amount)), 0);
    cumulativeInvested += investedDelta;

    // saldo em conta ainda não afetado por provisões — saídas/entradas já inclui o efeito de caixa do investimento
    runningBalance = runningBalance - saidas + entradas;

    // "saldo da conta": saldo realizado disponível (já sem o bloqueado, descontado no saldo
    // inicial) menos as provisões (saída e entrada) acumuladas até esse dia — reflete o que dá
    // pra usar de verdade, em qualquer dia do período. O bloqueado nunca entra aqui, só no card
    // "Saldo bancário" lá em cima.
    cumulativeProvisaoSaidas += provisaoSaidas;
    cumulativeProvisaoEntradas += provisaoEntradas;
    const saldoConta = runningBalance - cumulativeProvisaoSaidas + cumulativeProvisaoEntradas;

    // "saldo projetado": saldo da conta (acima) + tudo que está investido — visão de patrimônio total
    const saldoProjetado = saldoConta + cumulativeInvested;

    return {
      day,
      saidas,
      provisaoSaidas,
      entradas,
      provisaoEntradas,
      investimento,
      saldo: saldoConta,
      saldoProjetado,
      saidasDetail: groupSum(saidasItems),
      provisaoSaidasDetail: groupSum(provisaoSaidasItems),
      entradasDetail: groupSum(entradasItems),
      provisaoEntradasDetail: groupSum(provisaoEntradasItems),
      investimentoDetail: groupSum(investimentoItems),
    };
  });

  const totalSaidas = sumMoney(dayRows.map((r) => r.saidas));
  const totalProvisaoSaidas = sumMoney(dayRows.map((r) => r.provisaoSaidas));
  const totalEntradas = sumMoney(dayRows.map((r) => r.entradas));
  const totalProvisaoEntradas = sumMoney(dayRows.map((r) => r.provisaoEntradas));
  // saldo total = saldo bancário real no fim do período (sem descontar provisão, igual o extrato do banco)
  const saldoTotalFinal = openingBalance + totalEntradas.toNumber() - totalSaidas.toNumber();
  const saldoDisponivel = saldoTotalFinal - blockedBalance;

  return (
    <div>
      <PageHeader
        title="Cash Flow Detalhado"
        subtitle="Saídas, entradas, provisões e investimentos por dia"
        actions={
          <Link
            href="/cash-flow"
            className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors"
          >
            Voltar ao Resumo
          </Link>
        }
      />

      <AutoSubmitForm className="flex flex-wrap items-center gap-3 mb-6" dateBlurSubmit={false}>
        {/* marca a empresa atual como "anterior" para o próximo envio — é o que permite
            diferenciar troca de empresa de "todas as contas" escolhido de propósito */}
        <input type="hidden" name="prev_company_id" defaultValue={companyId ?? ""} />
        <select name="company_id" defaultValue={companyId ?? ""} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
          <option value="">Todas as empresas</option>
          {(companies ?? []).map((c: any) => (
            <option key={c.id} value={c.id}>
              {c.trade_name || c.legal_name}
            </option>
          ))}
        </select>
        <select name="bank_account_id" defaultValue={rawBankAccountId ?? "todas"} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
          <option value="todas">Todas as contas</option>
          {(allBankAccounts ?? []).map((a: any) => (
            <option key={a.id} value={a.id}>
              {a.nickname ?? a.bank_name}
            </option>
          ))}
        </select>
        <input
          type="date"
          name="date_from"
          min={DATA_CORTE}
          defaultValue={dateFrom}
          className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
        />
        <input
          type="date"
          name="date_to"
          min={DATA_CORTE}
          defaultValue={dateTo}
          className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
        />
        <button
          type="submit"
          className="bg-ps-navy text-white text-sm font-medium rounded-full px-4 py-2 hover:bg-ps-navy-700 transition-colors"
        >
          Filtrar
        </button>
      </AutoSubmitForm>

      <CollapsiblePanel title="Movimento do período">
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-ps-navy/10">
          <div className="sm:pr-6">
            <p className="text-xs text-ps-muted mb-0.5">Saídas</p>
            <p className="text-xl font-semibold tabular-nums text-red-600">{formatBRL(totalSaidas)}</p>
            {!totalProvisaoSaidas.isZero() && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full mt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />+ {formatBRL(totalProvisaoSaidas)} previsto
              </span>
            )}
          </div>
          <div className="sm:px-6 pt-2 sm:pt-0">
            <p className="text-xs text-ps-muted mb-0.5">Entradas</p>
            <p className="text-xl font-semibold tabular-nums text-ps-green-700">{formatBRL(totalEntradas)}</p>
            {!totalProvisaoEntradas.isZero() && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full mt-1">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />+ {formatBRL(totalProvisaoEntradas)} previsto
              </span>
            )}
          </div>
          <div className="sm:pl-6 pt-2 sm:pt-0">
            <p className="text-xs text-ps-muted mb-0.5">Total investido</p>
            <p className={`text-xl font-semibold tabular-nums ${cumulativeInvested < 0 ? "text-red-600" : "text-ps-green-700"}`}>
              {formatBRL(cumulativeInvested)}
            </p>
          </div>
        </div>
      </CollapsiblePanel>

      <CollapsiblePanel title="Saldo bancário" right={<span className="text-xs text-ps-muted">em {formatShort(dateTo)}</span>}>
        <p className={`text-2xl font-bold tabular-nums mb-3 ${saldoTotalFinal < 0 ? "text-red-600" : "text-ps-green-700"}`}>
          {formatBRL(saldoTotalFinal)}
        </p>
        <div className="grid grid-cols-2 divide-x divide-ps-navy/10 border-t border-ps-navy/10 pt-3">
          <div>
            <p className="text-xs text-ps-muted mb-0.5 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-sm bg-red-500" />
              Saldo disponível
            </p>
            <p className={`text-base font-semibold tabular-nums ${saldoDisponivel < 0 ? "text-red-600" : "text-ps-ink"}`}>
              {formatBRL(saldoDisponivel)}
            </p>
          </div>
          <div className="pl-6">
            <p className="text-xs text-ps-muted mb-0.5 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-sm bg-amber-500" />
              Saldo bloqueado
            </p>
            <p className="text-base font-semibold tabular-nums text-ps-ink">{formatBRL(blockedBalance)}</p>
          </div>
        </div>
        <p className="text-xs text-ps-muted mt-3 pt-3 border-t border-ps-navy/10">
          Saldo total = disponível + bloqueado. É o valor real de hoje, sem contar provisões ainda não baixadas.
        </p>
      </CollapsiblePanel>

      <DetalhadoTable
        openingSaldoConta={openingBalanceDisponivel}
        openingSaldoProjetado={openingBalanceDisponivel + openingInvestedBalance}
        dateFrom={dateFrom}
        rows={dayRows}
      />

      <p className="text-xs text-ps-muted mt-4">
        Clique em um dia para ver o detalhamento por fornecedor. Saídas/entradas = pagamentos e receitas já baixados
        na data. Provisão de saídas/entradas = valores com vencimento/previsão na data mas ainda não baixados. Um
        resgate de investimento aparece em dois lugares no mesmo dia: crédito em Entradas (dinheiro entrando na
        conta) e débito em Investimentos (saindo da posição investida) — uma aplicação é o espelho disso (débito em
        Saídas, crédito em Investimentos). Total investido = histórico acumulado de tudo que está aplicado até o fim
        do período (aplicações menos resgates desde o início), não só o líquido do mês — por isso não some nem fica
        negativo num mês em que só houve resgate. Saldo total = saldo bancário real no fim do período (igual ao
        extrato do banco, com o bloqueado incluído). Saldo disponível = saldo total menos o bloqueado. Na tabela
        abaixo, Saldo da conta = saldo realizado descontando as provisões (saídas e entradas) acumuladas até aquele
        dia — estimativa de caixa livre após os pagamentos e recebimentos previstos. Saldo C/C + Investimentos =
        saldo da conta + tudo o que está investido — visão de patrimônio total, caixa livre + investimentos.
      </p>
    </div>
  );
}
