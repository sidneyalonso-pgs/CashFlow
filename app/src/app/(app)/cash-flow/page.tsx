import { DATA_CORTE, CORTE_ANO, CORTE_MES } from "@/lib/corte";
import type Decimal from "decimal.js";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { todasLinhas } from "@/lib/supabase/paginar";
import { PageHeader } from "@/components/PageHeader";
import { Toolbar } from "@/components/Toolbar";
import { InfoTip } from "@/components/InfoTip";
import { ResumoFaixa, Campo, SaldoAdminFaixa } from "./ResumoCard";
import { saldosPorConta, saldoAdministrativoPorEmpresa } from "@/lib/calculations/saldoAdministrativo";
import { hojeBR } from "@/lib/calculations/centralPiloto";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";
import { formatBRL, sumMoney } from "@/lib/calculations/money";
import { getWeekBuckets, getMonthBuckets, getQuarterBuckets, shiftDay, type Bucket } from "@/lib/calculations/cashflowPeriods";
import { scopeAccounts, transferDirection } from "@/lib/calculations/transfers";
import { eliminarIntercompany } from "@/lib/calculations/intercompany";
import { contaPadraoDaEmpresa, precisaContaPadrao } from "@/lib/calculations/defaultAccount";

type Granularity = "semana" | "mes" | "trimestre";

export default async function CashFlowPage({
  searchParams,
}: {
  searchParams: { company_id?: string; visao?: string; ano?: string; mes?: string; pagamentos?: string; bank_account_id?: string; prev_company_id?: string };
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

  // Ao escolher (ou trocar de) empresa, pré-seleciona a conta padrão dela — só assim que o
  // usuário chega, ou quando a conta na URL não pertence mais à empresa escolhida. Escolher
  // "todas as contas" depois de já estar na empresa é explícito e nunca é sobrescrito.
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
      redirect(`/cash-flow?${params.toString()}`);
    }
  }

  const bankAccountId = rawBankAccountId && rawBankAccountId !== "todas" ? rawBankAccountId : undefined;
  const granularity: Granularity =
    searchParams.visao === "mes" || searchParams.visao === "trimestre" ? (searchParams.visao as Granularity) : "semana";
  // realizados = só baixados; provisionados = só futuros/pendentes; ambos = os dois
  const pagamentosFiltro = searchParams.pagamentos === "provisionados" ? "provisionados"
    : searchParams.pagamentos === "ambos" ? "ambos"
    : "realizados";

  const today = new Date();
  // Data de corte: nenhum período anterior a ela é exibido (histórico fica só no banco)
  const year = Math.max(Number(searchParams.ano) || today.getFullYear(), CORTE_ANO);
  const month = year === CORTE_ANO ? Math.max(Number(searchParams.mes) || today.getMonth() + 1, CORTE_MES) : Number(searchParams.mes) || today.getMonth() + 1;

  const buckets: Bucket[] = (
    granularity === "semana" ? getWeekBuckets(year, month) : granularity === "mes" ? getMonthBuckets(year) : getQuarterBuckets(year)
  )
    .filter((b) => b.end >= DATA_CORTE)
    .map((b) => (b.start < DATA_CORTE ? { ...b, start: DATA_CORTE } : b));

  const rangeStart = buckets[0].start;
  const rangeEnd = buckets[buckets.length - 1].end;

  let bankAccountsQuery = supabase.from("bank_accounts").select("id, nickname, bank_name, initial_balance, counts_as_available_cash, company_id");
  let paymentRealizationsQuery = supabase
    .from("payment_realizations")
    .select("amount, paid_at, payments!inner(id, company_id, paying_bank_account_id)")
    .is("payments.deleted_at", null).in("payments.status", ["pago", "pago_parcialmente"]);
  let provisionedQuery = supabase
    .from("payments")
    .select("gross_amount, due_date, company_id, paying_bank_account_id")
    .is("deleted_at", null)
    .not("status", "in", '("pago","cancelado")');
  // receita ainda não recebida (ex.: fatura de bets/mensalidade emitida) = valor a receber
  let provisionedRevenuesQuery = supabase
    .from("revenues")
    .select("expected_amount, expected_date, company_id, receiving_bank_account_id")
    .is("deleted_at", null)
    .not("status", "in", '("recebida","cancelada")');
  let revenueRealizationsQuery = supabase
    .from("revenue_realizations")
    .select("amount, received_at, revenues!inner(id, company_id, receiving_bank_account_id)")
    .is("revenues.deleted_at", null).eq("revenues.status", "recebida");
  let investmentsQuery = supabase
    .from("investments")
    .select("tipo, applied_amount, applied_date, company_id, bank_account_id, is_opening_balance");

  // Transferências: pix/TED recebido = entrada; pix/TED enviado + débitos = saída
  let transfersQuery = supabase
    .from("transfers")
    .select("id, tipo, amount, transfer_date, company_id, to_company_id, from_account_id, to_account_id, description, counterpart_name")
    .gte("transfer_date", "2020-01-01")
    .lte("transfer_date", rangeEnd);

  if (companyId) {
    bankAccountsQuery = bankAccountsQuery.eq("company_id", companyId);
    paymentRealizationsQuery = paymentRealizationsQuery.eq("payments.company_id", companyId);
    provisionedQuery = provisionedQuery.eq("company_id", companyId);
    provisionedRevenuesQuery = provisionedRevenuesQuery.eq("company_id", companyId);
    revenueRealizationsQuery = revenueRealizationsQuery.eq("revenues.company_id", companyId);
    investmentsQuery = investmentsQuery.eq("company_id", companyId);
    // transferência entre empresas do grupo precisa aparecer nos dois lados: quem enviou
    // (company_id) e quem recebeu (to_company_id)
    transfersQuery = transfersQuery.or(`company_id.eq.${companyId},to_company_id.eq.${companyId}`);
  }

  const [{ data: allBankAccounts }, { data: paymentRealizationsRaw }, { data: provisionedPaymentsRaw }, { data: revenueRealizationsRaw }, { data: provisionedRevenuesRaw }, { data: investmentsDataRaw }, { data: transfersRaw }, { data: companies }, { data: icTransf }, { data: icRev }, { data: icPay }] =
    await Promise.all([
      bankAccountsQuery,
      // busca sempre os dois: a provisão tem coluna própria na tabela, então precisa estar
      // disponível mesmo quando o filtro deixa o saldo só com o realizado.
      // Paginado: o saldo de abertura soma todo o histórico, e o teto de 1000 linhas por
      // consulta cortaria a soma em silêncio.
      todasLinhas(paymentRealizationsQuery),
      todasLinhas(provisionedQuery),
      todasLinhas(revenueRealizationsQuery),
      todasLinhas(provisionedRevenuesQuery),
      todasLinhas(investmentsQuery),
      todasLinhas(transfersQuery),
      supabase.from("companies").select("id, legal_name, trade_name").order("legal_name"),
      // Pernas de movimento entre empresas do grupo, em consultas próprias e com o erro
      // tolerado: a coluna só existe depois da migration 0019. Só as vinculadas interessam.
      supabase.from("transfers").select("id, company_id, intercompany_ref, from_account_id, to_account_id").not("intercompany_ref", "is", null),
      supabase.from("revenues").select("id, company_id, intercompany_ref").not("intercompany_ref", "is", null),
      supabase.from("payments").select("id, company_id, intercompany_ref").not("intercompany_ref", "is", null),
    ]);

  // Filtrar por conta bancária se selecionada
  const bankAccounts = bankAccountId
    ? (allBankAccounts ?? []).filter((a: any) => a.id === bankAccountId)
    : (allBankAccounts ?? []);
  const paymentRealizationsEscopo = bankAccountId
    ? (paymentRealizationsRaw ?? []).filter((r: any) => (r.payments as any)?.paying_bank_account_id === bankAccountId)
    : (paymentRealizationsRaw ?? []);
  const provisionedPayments = bankAccountId
    ? (provisionedPaymentsRaw ?? []).filter((p: any) => p.paying_bank_account_id === bankAccountId)
    : (provisionedPaymentsRaw ?? []);
  const revenueRealizationsEscopo = bankAccountId
    ? (revenueRealizationsRaw ?? []).filter((r: any) => (r.revenues as any)?.receiving_bank_account_id === bankAccountId)
    : (revenueRealizationsRaw ?? []);
  const provisionedRevenues = bankAccountId
    ? (provisionedRevenuesRaw ?? []).filter((r: any) => r.receiving_bank_account_id === bankAccountId)
    : (provisionedRevenuesRaw ?? []);
  const investmentsData = bankAccountId
    ? (investmentsDataRaw ?? []).filter((i: any) => i.bank_account_id === bankAccountId)
    : (investmentsDataRaw ?? []);

  // Movimento entre empresas do grupo: as duas pernas saem juntas do bruto quando as duas
  // estão no escopo. O saldo não muda — sai uma entrada e uma saída de igual valor.
  const empresasNoEscopo = new Set<string>(
    companyId ? [companyId] : ((companies ?? []) as any[]).map((c) => c.id)
  );
  const empresaDaConta = new Map<string, string>(((allBankAccounts ?? []) as any[]).map((a) => [a.id, a.company_id]));
  const { movimentos: icMovimentos } = eliminarIntercompany(
    [
      ...((icTransf ?? []) as any[]).map((t) => ({
        tabela: "transfers" as const,
        id: t.id,
        ref: t.intercompany_ref,
        // a empresa da perna é a dona da conta que se mexeu, não necessariamente company_id
        companyId: empresaDaConta.get(t.from_account_id) ?? empresaDaConta.get(t.to_account_id) ?? t.company_id,
      })),
      ...((icRev ?? []) as any[]).map((r) => ({ tabela: "revenues" as const, id: r.id, ref: r.intercompany_ref, companyId: r.company_id })),
      ...((icPay ?? []) as any[]).map((p) => ({ tabela: "payments" as const, id: p.id, ref: p.intercompany_ref, companyId: p.company_id })),
    ],
    empresasNoEscopo
  );

  // O movimento entre empresas do grupo agora aparece nas colunas (a diretoria quer ver as
  // transferências). As duas pernas entram nos dois lados com o mesmo valor, então o saldo
  // continua o mesmo — só os totais de entradas e saídas crescem na mesma proporção.
  const paymentRealizations = paymentRealizationsEscopo ?? [];
  const revenueRealizations = revenueRealizationsEscopo ?? [];

  // Transferências: a conta de origem/destino define a direção dentro do escopo selecionado
  const scopeAccountIds = scopeAccounts(bankAccountId, (allBankAccounts ?? []) as { id: string }[]);
  const { isInflow: isTransferIn, isOutflow: isTransferOut } = transferDirection(scopeAccountIds, companyId);
  const allTransfers = ((transfersRaw ?? []) as any[]) as Array<{ id: string; tipo: string; amount: number; transfer_date: string; company_id: string | null; to_company_id: string | null; from_account_id: string | null; to_account_id: string | null; counterpart_name: string | null; description: string | null }>;

  const transferInflows = allTransfers
    .filter(isTransferIn)
    .map((t) => ({ amount: Number(t.amount), received_at: t.transfer_date }));
  const transferOutflows = allTransfers
    .filter(isTransferOut)
    .map((t) => ({ amount: Number(t.amount), paid_at: t.transfer_date }));

  const initialCashBalance = sumMoney(
    (bankAccounts ?? []).filter((a: any) => a.counts_as_available_cash).map((a: any) => a.initial_balance)
  );

  type InvRow = { tipo: string; applied_amount: number; applied_date: string; is_opening_balance: boolean };
  const allInvestments = (investmentsData ?? []) as InvRow[];

  // Aplicações que debitam C/C (excluindo saldo inicial pré-existente)
  const invOutflows = allInvestments
    .filter((i) => i.tipo === "aplicacao" && !i.is_opening_balance)
    .map((i) => ({ amount: Number(i.applied_amount), paid_at: i.applied_date }));

  // Resgates creditam C/C
  const invInflows = allInvestments
    .filter((i) => i.tipo === "resgate")
    .map((i) => ({ amount: Number(i.applied_amount), received_at: i.applied_date }));

  const provisionedOutflows = (provisionedPayments ?? []).map((p: any) => ({
    amount: Number(p.gross_amount),
    paid_at: p.due_date,
  }));

  const outflows = [
    ...((paymentRealizations ?? []) as Array<{ amount: number; paid_at: string }>),
    ...invOutflows,
    ...transferOutflows,
  ];
  const provisionedInflows = (provisionedRevenues ?? []).map((r: any) => ({
    amount: Number(r.expected_amount),
    received_at: r.expected_date,
  }));

  // Entradas/Saídas são sempre só o realizado e a provisão fica só em "A receber"/"A pagar" —
  // as colunas nunca mostram o mesmo valor duas vezes. O filtro decide apenas se o saldo é o
  // realizado (bate com o extrato) ou o projetado (somando as provisões do período).
  const projetado = pagamentosFiltro !== "realizados";

  const inflows = [
    ...((revenueRealizations ?? []) as Array<{ amount: number; received_at: string }>),
    ...invInflows,
    ...transferInflows,
  ];

  const sumInRange = (items: Array<{ amount: number }>, dates: string[], from: string, to: string) =>
    sumMoney(items.filter((_, i) => dates[i] >= from && dates[i] <= to).map((it) => it.amount));

  const outflowDates = outflows.map((o) => o.paid_at);
  const inflowDates = inflows.map((i) => i.received_at);

  // saldo inicial do período selecionado = saldo cadastrado + tudo que aconteceu antes do início do range
  const outflowsBefore = sumInRange(outflows, outflowDates, "0000-01-01", shiftDay(rangeStart, -1));
  const inflowsBefore = sumInRange(inflows, inflowDates, "0000-01-01", shiftDay(rangeStart, -1));
  let runningBalance = initialCashBalance.plus(inflowsBefore).minus(outflowsBefore);
  const openingBalance = runningBalance;

  // Saldo de investimentos acumulado até cada bucket
  const invDates = allInvestments.map((i) => i.applied_date);
  const totalInvBefore = allInvestments
    .filter((_, idx) => invDates[idx] < rangeStart)
    .reduce((acc, i) => acc + (i.tipo === "aplicacao" ? Number(i.applied_amount) : -Number(i.applied_amount)), 0);

  let runningInvBalance = totalInvBefore;
  const openingInvBalance = runningInvBalance;

  // provisões sempre visíveis em coluna própria, independente do filtro
  const provInflowDates = provisionedInflows.map((i) => i.received_at);
  const provOutflowDates = provisionedOutflows.map((o: any) => o.paid_at);

  // composição de entradas e saídas, para as colunas por origem
  const receitasItens = (revenueRealizations ?? []) as Array<{ amount: number; received_at: string }>;
  const despesasItens = (paymentRealizations ?? []) as Array<{ amount: number; paid_at: string }>;
  const dRec = receitasItens.map((i) => i.received_at);
  const dDesp = despesasItens.map((i) => i.paid_at);
  const dTrIn = transferInflows.map((i) => i.received_at);
  const dTrOut = transferOutflows.map((i) => i.paid_at);
  const dResg = invInflows.map((i) => i.received_at);
  const dAplic = invOutflows.map((i) => i.paid_at);

  // Saldo administrativo: soma do saldo realizado de TODAS as contas de cada empresa (com o Controle Pilotos dentro da
  // Pagsmile IP). Leitura própria e sem filtro de empresa: o saldo da conta não pode depender do filtro da tela.
  const hojeIso = hojeBR();
  const saldoAte = rangeEnd < hojeIso ? rangeEnd : hojeIso;
  const [{ data: contasSaldo }, { data: pagSaldo }, { data: recSaldo }, { data: invSaldo }, { data: trfSaldo }] = await Promise.all([
    supabase.from("bank_accounts").select("id, nickname, bank_name, company_id, initial_balance"),
    todasLinhas(
      supabase
        .from("payment_realizations")
        .select("amount, paid_at, payments!inner(paying_bank_account_id)")
        .is("payments.deleted_at", null)
        .in("payments.status", ["pago", "pago_parcialmente"])
        .lte("paid_at", saldoAte)
    ),
    todasLinhas(
      supabase
        .from("revenue_realizations")
        .select("amount, received_at, revenues!inner(receiving_bank_account_id)")
        .is("revenues.deleted_at", null)
        .eq("revenues.status", "recebida")
        .lte("received_at", saldoAte)
    ),
    todasLinhas(supabase.from("investments").select("tipo, applied_amount, applied_date, bank_account_id, is_opening_balance").lte("applied_date", saldoAte)),
    todasLinhas(supabase.from("transfers").select("amount, transfer_date, from_account_id, to_account_id").lte("transfer_date", saldoAte)),
  ]);
  const contasTodas = ((contasSaldo ?? []) as any[]).filter((c) => !companyId || c.company_id === companyId);
  const saldosConta = saldosPorConta(
    contasTodas,
    {
      pagamentos: ((pagSaldo ?? []) as any[]).map((r) => ({ amount: r.amount, paid_at: r.paid_at, conta: r.payments?.paying_bank_account_id ?? null })),
      receitas: ((recSaldo ?? []) as any[]).map((r) => ({ amount: r.amount, received_at: r.received_at, conta: r.revenues?.receiving_bank_account_id ?? null })),
      investimentos: (invSaldo ?? []) as any[],
      transferencias: (trfSaldo ?? []) as any[],
    },
    saldoAte
  );
  const nomeEmpresa = new Map<string, string>(((companies ?? []) as any[]).map((c) => [c.id, c.trade_name || c.legal_name]));
  const saldoAdminLinhas = saldoAdministrativoPorEmpresa(contasTodas, saldosConta).sort((a, b) =>
    (nomeEmpresa.get(a.empresaId) ?? "").localeCompare(nomeEmpresa.get(b.empresaId) ?? "")
  );
  const saldoAdminTotal = saldoAdminLinhas.reduce((t, l) => t + Math.round(l.total * 100), 0) / 100;

  const bucketRows = buckets.map((b) => {
    const bucketInflows = sumInRange(inflows, inflowDates, b.start, b.end);
    const bucketOutflows = sumInRange(outflows, outflowDates, b.start, b.end);
    const inTransf = sumInRange(transferInflows, dTrIn, b.start, b.end);
    const inReceitas = sumInRange(receitasItens, dRec, b.start, b.end);
    const inResgates = sumInRange(invInflows, dResg, b.start, b.end);
    const outTransf = sumInRange(transferOutflows, dTrOut, b.start, b.end);
    const outDespesas = sumInRange(despesasItens, dDesp, b.start, b.end);
    const outAplic = sumInRange(invOutflows, dAplic, b.start, b.end);
    const bucketProvInflows = sumInRange(provisionedInflows, provInflowDates, b.start, b.end);
    const bucketProvOutflows = sumInRange(provisionedOutflows, provOutflowDates, b.start, b.end);

    runningBalance = runningBalance.plus(bucketInflows).minus(bucketOutflows);
    if (projetado) runningBalance = runningBalance.plus(bucketProvInflows).minus(bucketProvOutflows);

    const bucketInvDelta = allInvestments
      .filter((_, idx) => invDates[idx] >= b.start && invDates[idx] <= b.end)
      .reduce((acc, i) => acc + (i.tipo === "aplicacao" ? Number(i.applied_amount) : -Number(i.applied_amount)), 0);
    runningInvBalance += bucketInvDelta;

    return {
      ...b,
      inflows: bucketInflows,
      outflows: bucketOutflows,
      inTransf,
      inReceitas,
      inResgates,
      outTransf,
      outDespesas,
      outAplic,
      provInflows: bucketProvInflows,
      provOutflows: bucketProvOutflows,
      balance: runningBalance,
      invBalance: runningInvBalance,
    };
  });

  const totalProvInflows = sumMoney(bucketRows.map((r) => r.provInflows));
  const totalProvOutflows = sumMoney(bucketRows.map((r) => r.provOutflows));
  const totalInflows = sumMoney(bucketRows.map((r) => r.inflows));
  const totalOutflows = sumMoney(bucketRows.map((r) => r.outflows));
  const somaCol = (k: "inTransf" | "inReceitas" | "inResgates" | "outTransf" | "outDespesas" | "outAplic") =>
    sumMoney(bucketRows.map((r) => r[k]));
  const closingBalance = runningBalance;
  const closingInvBalance = runningInvBalance;

  const monthOptions = Array.from({ length: 12 }, (_, i) => ({
    value: i + 1,
    label: ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"][i],
  })).filter((m) => year > CORTE_ANO || m.value >= CORTE_MES);
  const yearOptions = Array.from({ length: 5 }, (_, i) => today.getFullYear() - 2 + i).filter((y) => y >= CORTE_ANO);

  // colunas sem nenhum movimento no período inteiro ficam ocultas (menos ruído na tabela)
  const mostraInTransf = !somaCol("inTransf").isZero();
  const mostraResgates = !somaCol("inResgates").isZero();
  const mostraOutTransf = !somaCol("outTransf").isZero();
  const mostraAplic = !somaCol("outAplic").isZero();
  const colsEntradas = 3 + (mostraInTransf ? 1 : 0) + (mostraResgates ? 1 : 0); // receitas, a receber, total
  const colsSaidas = 3 + (mostraOutTransf ? 1 : 0) + (mostraAplic ? 1 : 0); // despesas, a pagar, total
  // a linha divisória das saídas fica na primeira coluna visível do grupo
  const bordaSaidas = "border-l border-ps-navy/10";

  return (
    <div>
      <PageHeader
        title="Cash Flow"
      />

      <Toolbar
        actions={
          <div className="flex gap-2">
              <Link
                href="/cash-flow/detalhado"
                className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors"
              >
                Ver Cash Flow Detalhado
              </Link>
            </div>
        }
      >
        <AutoSubmitForm className="flex flex-wrap items-end gap-4 mb-5 rounded-ps border border-ps-navy/10 bg-white px-4 py-3 shadow-ps-sm">
          {/* marca a empresa atual como "anterior" para o próximo envio — é o que permite
              diferenciar troca de empresa de "todas as contas" escolhido de propósito */}
          <input type="hidden" name="prev_company_id" defaultValue={companyId ?? ""} />
          <Campo rotulo="Empresa"><select name="company_id" defaultValue={companyId ?? ""} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
            <option value="">Todas as empresas</option>
            {(companies ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.trade_name || c.legal_name}
              </option>
            ))}
          </select></Campo>
          <Campo rotulo="Conta"><select name="bank_account_id" defaultValue={rawBankAccountId ?? "todas"} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
            <option value="todas">Todas as contas</option>
            {(allBankAccounts ?? []).map((a: any) => (
              <option key={a.id} value={a.id}>
                {a.nickname ?? a.bank_name}
              </option>
            ))}
          </select></Campo>
          <Campo rotulo="Visão"><select name="visao" defaultValue={granularity} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
            <option value="semana">Por semana</option>
            <option value="mes">Por mês</option>
            <option value="trimestre">Por trimestre</option>
          </select></Campo>
          <Campo rotulo="Saldo"><select name="pagamentos" defaultValue={projetado ? "ambos" : "realizados"} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
            <option value="realizados">Saldo realizado</option>
            <option value="ambos">Saldo projetado (+ provisões)</option>
          </select></Campo>
          {granularity === "semana" && (
            <Campo rotulo="Mês"><select name="mes" defaultValue={month} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
              {monthOptions.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select></Campo>
          )}
          <Campo rotulo="Ano"><select name="ano" defaultValue={year} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select></Campo>
        </AutoSubmitForm>
      </Toolbar>

      {/* A faixa fecha a conta: inicial + receitas + outras entradas − despesas − outras saídas = final */}
      <SaldoAdminFaixa
        ate={formatShort(saldoAte)}
        total={formatBRL(saldoAdminTotal)}
        linhas={saldoAdminLinhas.map((l) => ({
          empresa: nomeEmpresa.get(l.empresaId) ?? "—",
          contas: formatBRL(l.contas),
          controlePilotos: l.controlePilotos == null ? null : formatBRL(l.controlePilotos),
          total: formatBRL(l.total),
          quantidade: l.quantidade,
        }))}
      />
      <ResumoFaixa
        itens={[
          { rotulo: `Saldo inicial (${formatShort(rangeStart)})`, valor: formatBRL(openingBalance) },
          { rotulo: "Receitas", valor: formatBRL(somaCol("inReceitas")), tom: "entrada", operador: "+" },
          { rotulo: "Outras entradas", valor: formatBRL(somaCol("inTransf").plus(somaCol("inResgates"))), tom: "entrada", operador: "+" },
          { rotulo: "Despesas", valor: formatBRL(somaCol("outDespesas")), tom: "saida", operador: "−" },
          { rotulo: "Outras saídas", valor: formatBRL(somaCol("outTransf").plus(somaCol("outAplic"))), tom: "saida", operador: "−" },
          { rotulo: `${projetado ? "Saldo projetado" : "Saldo final"} (${formatShort(rangeEnd)})`, valor: formatBRL(closingBalance), destaque: true, operador: "=" },
        ]}
      />

      {(!totalProvInflows.isZero() || !totalProvOutflows.isZero()) && (
        <p className="flex items-center flex-wrap gap-x-4 gap-y-1 text-sm text-ps-muted mb-6">
          <span>
            A receber <strong className="text-amber-700 tabular-nums">{formatBRL(totalProvInflows)}</strong>
          </span>
          <span>
            A pagar <strong className="text-amber-700 tabular-nums">{formatBRL(totalProvOutflows)}</strong>
          </span>
          <InfoTip label="Sobre os valores a receber e a pagar">
            {projetado
              ? "Valores provisionados do período, já somados no saldo projetado."
              : "Valores provisionados do período, fora do saldo acima (que mostra só o realizado). Troque para “Saldo projetado” para incluí-los."}
          </InfoTip>
        </p>
      )}

      <div className="flex items-center gap-3 mb-2">
        <h3 className="font-semibold text-ps-ink flex items-center gap-2">
          Evolução do Saldo — {granularity === "semana" ? "Semanal" : granularity === "mes" ? "Mensal" : "Trimestral"}
          <InfoTip label="Como ler esta tabela">
            {icMovimentos > 0 && (
              <>
                {icMovimentos} movimento{icMovimentos > 1 ? "s" : ""} entre empresas do grupo aparece{icMovimentos > 1 ? "m" : ""} nas
                transferências, receitas e despesas dos dois lados, com o mesmo valor — então o saldo não muda.{" "}
                <Link href="/conciliacao/intercompany" className="text-ps-navy underline">Ver vínculos</Link>.{" "}
              </>
            )}
            Saldo inicial = saldo cadastrado nas contas + entradas e saídas realizadas até o dia anterior ao período.
            Entradas e Saídas são o que já foi baixado; “A receber” e “A pagar” são provisões do intervalo e só entram no
            saldo em “Saldo projetado”. Resgates e Aplicações movimentam a conta corrente. Colunas sem movimento no período ficam ocultas.
          </InfoTip>
        </h3>
        {projetado && (
          <span className="text-xs bg-amber-100 text-amber-700 border border-amber-200 rounded px-2 py-0.5">
            Saldo projetado (com provisões)
          </span>
        )}
      </div>
      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-hidden overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-ps-muted text-xs uppercase tracking-wide">
            <tr className="text-[11px] font-semibold tracking-[0.12em]">
              <th className="px-4 py-2" />
              <th colSpan={colsEntradas} className="px-4 py-2 text-center bg-emerald-50 text-emerald-800">Entradas</th>
              <th colSpan={colsSaidas} className="px-4 py-2 text-center bg-red-50 text-red-800 border-l border-ps-navy/10">Saídas</th>
              <th colSpan={2} className="px-4 py-2 text-center bg-ps-navy-50 text-ps-navy border-l border-ps-navy/10">Saldo</th>
            </tr>
            <tr className="bg-ps-bg-2">
              <th className="text-left px-4 py-3">Período</th>
              {mostraInTransf && <th className="text-right px-3 py-3">Transf. recebidas</th>}
              <th className="text-right px-3 py-3">Receitas</th>
              {mostraResgates && <th className="text-right px-3 py-3">Resgates</th>}
              <th className="text-right px-3 py-3 text-amber-700">A receber</th>
              <th className="text-right px-3 py-3">Total</th>
              {mostraOutTransf && <th className="text-right px-3 py-3 border-l border-ps-navy/10">Transf. enviadas</th>}
              <th className={`text-right px-3 py-3 ${mostraOutTransf ? "" : bordaSaidas}`}>Despesas</th>
              {mostraAplic && <th className="text-right px-3 py-3">Aplicações</th>}
              <th className="text-right px-3 py-3 text-amber-700">A pagar</th>
              <th className="text-right px-3 py-3">Total</th>
              <th className="text-right px-3 py-3 border-l border-ps-navy/10">{projetado ? "Saldo C/C projetado" : "Saldo C/C"}</th>
              <th className="text-right px-3 py-3 text-ps-navy/70">Saldo C/C + Invest</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-ps-navy/5 bg-ps-bg-2/40">
              <td className="px-4 py-3 font-medium text-ps-ink">Saldo Inicial ({formatShort(rangeStart)})</td>
              {Array.from({ length: colsEntradas + colsSaidas }).map((_, i) => (
                <td key={i} className={`px-3 py-3 text-right text-ps-muted ${i === colsEntradas ? bordaSaidas : ""}`}>—</td>
              ))}
              <td className="px-3 py-3 text-right tabular-nums font-semibold border-l border-ps-navy/10">{formatBRL(openingBalance)}</td>
              <td className="px-3 py-3 text-right tabular-nums font-semibold text-ps-navy/70">{formatBRL(openingBalance.toNumber() + openingInvBalance)}</td>
            </tr>
            {bucketRows.map((row) => {
              const detailHref = `/cash-flow/detalhe?start=${row.start}&end=${row.end}&label=${encodeURIComponent(row.label)}${
                companyId ? `&company_id=${companyId}` : ""
              }${bankAccountId ? `&bank_account_id=${bankAccountId}` : ""}`;
              const totalWithInv = row.balance.toNumber() + row.invBalance;
              return (
                <tr key={row.label} className="border-t border-ps-navy/5 hover:bg-ps-bg-2/40">
                  <td className="px-4 py-3 font-medium">
                    <Link href={detailHref} className="text-ps-navy hover:underline">
                      {row.label}
                    </Link>
                  </td>
                  {mostraInTransf && <td className="px-3 py-3 text-right tabular-nums text-ps-green-700">{valor(row.inTransf)}</td>}
                  <td className="px-3 py-3 text-right tabular-nums text-ps-green-700">{valor(row.inReceitas)}</td>
                  {mostraResgates && <td className="px-3 py-3 text-right tabular-nums text-ps-green-700">{valor(row.inResgates)}</td>}
                  <td className="px-3 py-3 text-right tabular-nums text-amber-700">{valor(row.provInflows)}</td>
                  <td className="px-3 py-3 text-right tabular-nums font-semibold text-ps-green-700">{formatBRL(row.inflows)}</td>
                  {mostraOutTransf && <td className="px-3 py-3 text-right tabular-nums text-red-600 border-l border-ps-navy/10">{valor(row.outTransf)}</td>}
                  <td className={`px-3 py-3 text-right tabular-nums text-red-600 ${mostraOutTransf ? "" : bordaSaidas}`}>{valor(row.outDespesas)}</td>
                  {mostraAplic && <td className="px-3 py-3 text-right tabular-nums text-red-600">{valor(row.outAplic)}</td>}
                  <td className="px-3 py-3 text-right tabular-nums text-amber-700">{valor(row.provOutflows)}</td>
                  <td className="px-3 py-3 text-right tabular-nums font-semibold text-red-600">{formatBRL(row.outflows)}</td>
                  <td className={`px-3 py-3 text-right tabular-nums font-semibold border-l border-ps-navy/10 ${row.balance.isNegative() ? "text-red-600" : ""}`}>
                    {formatBRL(row.balance)}
                  </td>
                  <td className={`px-3 py-3 text-right tabular-nums font-semibold text-ps-navy/70 ${totalWithInv < 0 ? "text-red-600" : ""}`}>
                    {formatBRL(totalWithInv)}
                  </td>
                </tr>
              );
            })}
            <tr className="border-t-2 border-ps-navy/15 bg-ps-bg-2/60 font-semibold">
              <td className="px-4 py-3 text-ps-ink">Total do período</td>
              {mostraInTransf && <td className="px-3 py-3 text-right tabular-nums text-ps-green-700">{valor(somaCol("inTransf"))}</td>}
              <td className="px-3 py-3 text-right tabular-nums text-ps-green-700">{valor(somaCol("inReceitas"))}</td>
              {mostraResgates && <td className="px-3 py-3 text-right tabular-nums text-ps-green-700">{valor(somaCol("inResgates"))}</td>}
              <td className="px-3 py-3 text-right tabular-nums text-amber-700">{valor(totalProvInflows)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-ps-green-700">{formatBRL(totalInflows)}</td>
              {mostraOutTransf && <td className="px-3 py-3 text-right tabular-nums text-red-600 border-l border-ps-navy/10">{valor(somaCol("outTransf"))}</td>}
              <td className={`px-3 py-3 text-right tabular-nums text-red-600 ${mostraOutTransf ? "" : bordaSaidas}`}>{valor(somaCol("outDespesas"))}</td>
              {mostraAplic && <td className="px-3 py-3 text-right tabular-nums text-red-600">{valor(somaCol("outAplic"))}</td>}
              <td className="px-3 py-3 text-right tabular-nums text-amber-700">{valor(totalProvOutflows)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-red-600">{formatBRL(totalOutflows)}</td>
              <td className="px-3 py-3 text-right tabular-nums border-l border-ps-navy/10">{formatBRL(closingBalance)}</td>
              <td className="px-3 py-3 text-right tabular-nums text-ps-navy/70">{formatBRL(closingBalance.toNumber() + closingInvBalance)}</td>
            </tr>
          </tbody>
        </table>
      </div>

    </div>
  );
}

function formatShort(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}`;
}

// célula de valor das colunas por origem: zero vira traço, como em "A receber" e "A pagar"
function valor(v: Decimal) {
  return v.isZero() ? <span className="text-ps-muted">—</span> : formatBRL(v);
}
