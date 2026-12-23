"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Todo faturamento (bets e repasse) é recebido/pago pela conta Inter da empresa —
// resolve automaticamente pra não depender de escolha manual em cada fatura.
async function getInterAccountId(supabase: ReturnType<typeof createClient>, companyId: string) {
  const { data } = await supabase
    .from("bank_accounts")
    .select("id")
    .eq("company_id", companyId)
    .or("nickname.ilike.%inter%,bank_name.ilike.%inter%")
    .limit(1)
    .maybeSingle();
  return data?.id ?? null;
}

type FaturaLancavel = {
  company_id: string;
  competencia: string;
  modelo: string;
  total: number;
  total_repasse: number;
  data_vencimento?: string | null;
  data_repasse?: string | null;
};

/**
 * Cria os lançamentos financeiros de uma fatura: a receita (só nos modelos em que o dinheiro
 * de fato entra pra nós) e o repasse a pagar. Devolve os ids pra vincular na fatura.
 *
 * A baixa também usa isso: fatura importada de fora do sistema chega sem lançamento nenhum,
 * e sem isso ela virava "paga" sem nada aparecer no Cash Flow.
 */
async function criarLancamentosFatura(
  supabase: ReturnType<typeof createClient>,
  fatura: FaturaLancavel,
  clientName: string,
  interAccountId: string | null,
  parceiroNome?: string | null
): Promise<{ revenueId: string | null; paymentId: string | null; error?: string }> {
  const hoje = new Date().toISOString().split("T")[0];
  const competenciaLabel = fatura.competencia
    ? new Date(fatura.competencia + "-01").toLocaleDateString("pt-BR", { month: "long", year: "numeric" })
    : fatura.competencia;

  // Receita só para bets e mensalidade (dinheiro que de fato entra para nós).
  // No modelo transação o fee já é reconhecido pelos lançamentos diários (CCME/FEE)
  // e o valor faturado é repasse do cliente, então gerar receita aqui contaria em dobro.
  let revenueId: string | null = null;
  if ((fatura.modelo === "bets" || fatura.modelo === "mensalidade" || fatura.modelo === "combo") && Number(fatura.total) > 0) {
    // a categoria sai do modelo da fatura: bets recebem "Prestação de Serviços - Bets Federais" e
    // mensalidade e combo de contas, "Tarifa Mensalidade". Sem a categoria cadastrada, a receita fica sem (como antes).
    const nomeCategoria = fatura.modelo === "bets" ? "Prestação de Serviços - Bets Federais" : "Tarifa Mensalidade";
    const { data: categoria } = await supabase.from("categories").select("id").eq("name", nomeCategoria).maybeSingle();
    const { data: rev, error: revErr } = await supabase.from("revenues").insert({
      company_id: fatura.company_id,
      category_id: categoria?.id ?? null,
      description: `Faturamento — ${clientName} (${competenciaLabel})`,
      expected_amount: fatura.total,
      expected_date: fatura.data_vencimento ?? hoje,
      receiving_bank_account_id: interAccountId,
      status: "estimada",
    }).select("id").single();
    if (revErr) return { revenueId: null, paymentId: null, error: `a receita falhou: ${revErr.message}` };
    revenueId = rev?.id ?? null;
  }

  let paymentId: string | null = null;
  if (Number(fatura.total_repasse) > 0) {
    // payments.supplier_id é NOT NULL: reaproveita o fornecedor do cliente ou cria.
    // No combo de contas o repasse vai para o parceiro que indicou o cliente, não para o cliente.
    // remuneração de saldos: o cliente pode ter uma fatura por conta ("... - CONTA 123"), mas o fornecedor do repasse é um só
    const supplierName = fatura.modelo === "combo" ? (parceiroNome?.trim() || `Parceiro — ${clientName}`) : fatura.modelo === "saldos" ? clientName.replace(/\s*-\s*(CONTA\s+\S+|FLOAT)\s*$/i, "") : clientName;
    const { data: existingSupplier } = await supabase
      .from("suppliers").select("id").eq("legal_name", supplierName).limit(1).maybeSingle();

    let supplierId = existingSupplier?.id ?? null;
    if (!supplierId) {
      const { data: newSupplier, error: supErr } = await supabase.from("suppliers").insert({
        legal_name: supplierName,
        person_type: "juridica",
        status: "ativo",
        cost_type: "despesas",
      }).select("id").single();
      if (supErr) return { revenueId, paymentId: null, error: `o fornecedor do repasse falhou: ${supErr.message}` };
      supplierId = newSupplier?.id ?? null;
    }

    // provisiona na data de vencimento (a data de repasse é só a expectativa de quando o
    // dinheiro sai de fato — a baixa real acontece depois, com a data efetiva do pagamento)
    const repasseDate = fatura.data_vencimento ?? fatura.data_repasse ?? hoje;
    // categoria "Repasse de Receita": mostra quanto sai em repasse (sem a categoria cadastrada, o repasse fica sem, como antes)
    const { data: categoriaRepasse } = await supabase.from("categories").select("id").eq("name", "Repasse de Receita").maybeSingle();
    const { data: pay, error: payErr } = await supabase.from("payments").insert({
      company_id: fatura.company_id,
      supplier_id: supplierId,
      category_id: categoriaRepasse?.id ?? null,
      description: `Repasse — ${supplierName} (${competenciaLabel})`,
      gross_amount: fatura.total_repasse,
      document_date: repasseDate,
      due_date: repasseDate,
      expected_payment_date: repasseDate,
      competence_date: repasseDate,
      paying_bank_account_id: interAccountId,
      status: "agendado",
    }).select("id").single();
    if (payErr) return { revenueId, paymentId: null, error: `o repasse falhou: ${payErr.message}` };
    paymentId = pay?.id ?? null;
    await abaterProjecaoRepasse(supabase, fatura.modelo, supplierName, Number(fatura.total_repasse), repasseDate);
  }

  return { revenueId, paymentId };
}

/**
 * A fatura real substitui a saída projetada ("projecao_repasse:<grupo>") do mesmo período, para não contar duas vezes.
 * Grupos semanais saem inteiros (janela de 3 dias); float e demais são um agregado mensal, abatido pelo valor real.
 */
async function abaterProjecaoRepasse(supabase: any, modelo: string, fornecedor: string, valor: number, data: string) {
  const grupo = modelo === "saldos" ? "float"
    : /orbiva/i.test(fornecedor) ? "orbiva"
    : /vidi ?tech/i.test(fornecedor) ? "viditech"
    : /victor hugo/i.test(fornecedor) ? "victorhugo"
    : "demais";
  const mensal = grupo === "float" || grupo === "demais";
  const dia = new Date(data + "T12:00:00Z");
  const mais = (n: number) => new Date(dia.getTime() + n * 86400000).toISOString().slice(0, 10);
  const de = mensal ? data.slice(0, 7) + "-01" : mais(-3);
  const ate = mensal ? new Date(Date.UTC(dia.getUTCFullYear(), dia.getUTCMonth() + 1, 0)).toISOString().slice(0, 10) : mais(3);
  const { data: projecoes } = await supabase.from("payments").select("id, gross_amount")
    .eq("notes", `projecao_repasse:${grupo}`).eq("status", "agendado").is("deleted_at", null)
    .gte("due_date", de).lte("due_date", ate).order("due_date").limit(1);
  const projecao = projecoes?.[0];
  if (!projecao) return;
  const resto = Math.round((Number(projecao.gross_amount) - valor) * 100) / 100;
  await supabase.from("payments")
    .update(mensal && resto > 0 ? { gross_amount: resto } : { deleted_at: new Date().toISOString() })
    .eq("id", projecao.id);
}

export async function createBillingClient(data: {
  razao: string; cnpj?: string; email_cobranca?: string; chave_pix?: string;
  agencia?: string; conta?: string; num_conta?: string; contrato: boolean;
  modelo: string; in_tipo: string; in_val: number; out_tipo: string; out_val: number;
  rep_in: number; rep_out: number; faixas_mens?: any;
  introducer_nome?: string; introducer_cnpj?: string; frequencia?: string;
}) {
  const supabase = createClient();
  const { error } = await supabase.from("billing_clients").insert({
    ...data,
    faixas_mens: data.faixas_mens ? data.faixas_mens : null,
  });
  if (error) return { error: error.message };
  revalidatePath("/faturamento/clientes");
  return { error: null };
}

export async function updateBillingClient(id: string, data: {
  razao?: string; cnpj?: string; email_cobranca?: string; chave_pix?: string;
  agencia?: string; conta?: string; num_conta?: string; contrato?: boolean;
  modelo?: string; in_tipo?: string; in_val?: number; out_tipo?: string; out_val?: number;
  rep_in?: number; rep_out?: number; faixas_mens?: any; status?: string;
  introducer_nome?: string; introducer_cnpj?: string; frequencia?: string;
}) {
  const supabase = createClient();
  const { error } = await supabase.from("billing_clients").update({
    ...data,
    faixas_mens: data.faixas_mens !== undefined ? data.faixas_mens : undefined,
  }).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/faturamento/clientes");
  return { error: null };
}

/** CDI diário (% ao dia) usado na remuneração de saldos: vale para todos os clientes desse modelo até ser alterado. */
export async function atualizaCdiSaldos(cdi: number) {
  if (!(cdi > 0)) return { error: "CDI inválido", atualizados: 0 };
  const supabase = createClient();
  const { data: clientes, error } = await supabase.from("billing_clients").select("id, faixas_mens").eq("modelo", "saldos");
  if (error) return { error: error.message, atualizados: 0 };
  for (const c of clientes ?? []) {
    const f = c.faixas_mens && !Array.isArray(c.faixas_mens) ? c.faixas_mens : {};
    const { error: e } = await supabase.from("billing_clients").update({ faixas_mens: { ...f, cdi_diario: cdi } }).eq("id", c.id);
    if (e) return { error: e.message, atualizados: 0 };
  }
  revalidatePath("/faturamento/clientes");
  revalidatePath("/faturamento/emitir");
  return { error: null, atualizados: clientes?.length ?? 0 };
}

export async function deleteBillingClient(id: string) {
  const supabase = createClient();
  const { error } = await supabase.from("billing_clients").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/faturamento/clientes");
  return { error: null };
}

export async function createSubconta(data: {
  client_id: string; razao: string; cnpj?: string; num_conta?: string;
  in_tipo?: string; in_val?: number; rep_in?: number;
  out_tipo?: string; out_val?: number; rep_out?: number; status?: string;
}) {
  const supabase = createClient();
  const { data: criada, error } = await supabase.from("billing_subcontas").insert(data).select("id").single();
  if (error) return { error: error.message, id: null as string | null };
  revalidatePath("/faturamento/clientes");
  return { error: null, id: (criada?.id ?? null) as string | null };
}

export async function updateSubconta(id: string, data: {
  razao?: string; cnpj?: string; num_conta?: string;
  in_tipo?: string; in_val?: number; rep_in?: number;
  out_tipo?: string; out_val?: number; rep_out?: number; status?: string;
}) {
  const supabase = createClient();
  const { error } = await supabase.from("billing_subcontas").update(data).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/faturamento/clientes");
  return { error: null };
}

export async function deleteSubconta(id: string) {
  const supabase = createClient();
  const { error } = await supabase.from("billing_subcontas").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/faturamento/clientes");
  return { error: null };
}

export async function emitirFatura(data: {
  client_id: string; company_id: string; competencia: string;
  inicio?: string; fim?: string; modelo: string;
  qtd_in: number; qtd_out: number;
  fee_in: number; fee_out: number;
  repasse_in: number; repasse_out: number;
  num_contas: number; faixa_mens?: string;
  total_faturado: number; desconto_perc: number; desconto_val: number;
  total_repasse: number; total: number;
  obs?: string; data_vencimento?: string; data_repasse?: string;
  subcontas_detalhe?: any;
}) {
  const supabase = createClient();

  const { data: client } = await supabase
    .from("billing_clients").select("razao, faixas_mens").eq("id", data.client_id).single();
  const clientName = client?.razao ?? "Cliente";
  const parceiroNome = (client?.faixas_mens as any)?.parceiro ?? null;
  const interAccountId = await getInterAccountId(supabase, data.company_id);

  const { data: invoice, error: invError } = await supabase
    .from("billing_invoices")
    .insert({
      ...data,
      subcontas_detalhe: data.subcontas_detalhe ?? null,
      status: "pendente",
      data_emissao: new Date().toISOString().split("T")[0],
    })
    .select("id").single();

  if (invError) return { error: invError.message };

  const { revenueId, paymentId, error: lancErr } = await criarLancamentosFatura(
    supabase,
    data,
    clientName,
    interAccountId,
    parceiroNome
  );
  if (lancErr) return { error: `Fatura criada, mas ${lancErr}` };

  if (revenueId || paymentId) {
    await supabase.from("billing_invoices").update({
      revenue_id: revenueId,
      payment_id: paymentId,
    }).eq("id", invoice.id);
  }

  revalidatePath("/faturamento");
  revalidatePath("/faturamento/faturas");
  revalidatePath("/receitas");
  revalidatePath("/pagamentos");
  revalidatePath("/cash-flow");
  revalidatePath("/cash-flow/detalhado");
  return { error: null, id: invoice.id };
}

/**
 * @param bankAccountId conta onde o dinheiro efetivamente entrou/saiu. A fatura provisiona
 * sempre no Inter na emissão (sem perguntar nada); na baixa, se o pagamento/recebimento
 * aconteceu por outro banco, esta é a chance de corrigir — sem parâmetro, cai no Inter.
 */
export async function baixarFatura(invoiceId: string, dataPgto: string, bankAccountId?: string) {
  const supabase = createClient();
  const { data: invoiceRow } = await supabase
    .from("billing_invoices")
    .select("client_id, company_id, competencia, modelo, revenue_id, payment_id, total, total_repasse, data_vencimento, data_repasse")
    .eq("id", invoiceId).single();

  if (!invoiceRow) return { error: "Fatura não encontrada." };
  const invoice = invoiceRow as any;

  const interAccountId = bankAccountId || (await getInterAccountId(supabase, invoice.company_id));

  // Fatura importada de fora do sistema não tem receita nem repasse criados. Sem gerar
  // agora, a baixa marcaria a fatura como paga sem nada aparecer no Cash Flow.
  if (!invoice.revenue_id && !invoice.payment_id) {
    const { data: client } = await supabase
      .from("billing_clients").select("razao, faixas_mens").eq("id", invoice.client_id).single();
    const { revenueId, paymentId, error: lancErr } = await criarLancamentosFatura(
      supabase,
      // sem vencimento (caso das importadas), a data da baixa é a referência do lançamento
      { ...invoice, data_vencimento: invoice.data_vencimento ?? dataPgto },
      client?.razao ?? "Cliente",
      interAccountId,
      (client?.faixas_mens as any)?.parceiro ?? null
    );
    if (lancErr) return { error: `Não foi possível gerar os lançamentos da fatura: ${lancErr}` };
    if (!revenueId && !paymentId) {
      // recusa a baixa em vez de marcar como paga sem nada no Cash Flow, que foi o bug original
      return {
        error:
          `Esta fatura não gerou receita nem repasse a lançar (modelo "${invoice.modelo}", ` +
          `total ${invoice.total}, repasse ${invoice.total_repasse}). A baixa não foi feita porque ` +
          `não produziria movimento no Cash Flow — confira o modelo e os valores da fatura.`,
      };
    }
    await supabase.from("billing_invoices").update({ revenue_id: revenueId, payment_id: paymentId }).eq("id", invoiceId);
    invoice.revenue_id = revenueId;
    invoice.payment_id = paymentId;
  }

  const { error: invErr } = await supabase.from("billing_invoices").update({
    status: "pago", data_pgto: dataPgto,
  }).eq("id", invoiceId);
  if (invErr) return { error: invErr.message };

  if (invoice.revenue_id) {
    const amount = Number(invoice.total ?? 0);
    if (amount > 0) {
      const { error } = await supabase.from("revenues").update({
        status: "recebida",
        realized_amount: amount,
        realized_date: dataPgto,
        receiving_bank_account_id: interAccountId,
      }).eq("id", invoice.revenue_id);
      if (error) return { error: error.message };

      // upsert por revenue_id (chave única no banco): substitui a baixa anterior atomicamente,
      // sem a janela de corrida do apagar-depois-inserir
      const { error: realErr } = await supabase.from("revenue_realizations").upsert(
        {
          revenue_id: invoice.revenue_id,
          amount,
          received_at: dataPgto,
          bank_account_id: interAccountId,
        },
        { onConflict: "revenue_id" }
      );
      if (realErr) return { error: realErr.message };
    }
  }

  if (invoice.payment_id) {
    const amount = Number(invoice.total_repasse ?? 0);
    if (amount > 0) {
      const { error } = await supabase.from("payments").update({
        status: "pago",
        paid_amount: amount,
        effective_payment_date: dataPgto,
        // sem isso o repasse não aparece no Cash Flow ao filtrar por uma conta específica
        paying_bank_account_id: interAccountId,
      }).eq("id", invoice.payment_id);
      if (error) return { error: error.message };

      // sem esta baixa o repasse some do Cash Flow: sai de provisionado e nao entra em realizado.
      // upsert por payment_id (chave única no banco) em vez de apagar-e-inserir: essa dupla
      // requisição já duplicou baixa mais de uma vez (SKY, VIDI TECH) quando o botão era clicado
      // duas vezes — as duas conseguiam inserir antes que uma apagasse a da outra
      const { error: realErr } = await supabase.from("payment_realizations").upsert(
        {
          payment_id: invoice.payment_id,
          amount,
          paid_at: dataPgto,
          bank_account_id: interAccountId,
        },
        { onConflict: "payment_id" }
      );
      if (realErr) return { error: realErr.message };
    }
  }

  revalidatePath("/faturamento");
  revalidatePath("/faturamento/faturas");
  // sem isto a página da própria fatura ficava com o status "pendente" em cache mesmo já paga,
  // levando a clicar em "Dar baixa" de novo e duplicar a baixa (aconteceu com a SKY)
  revalidatePath(`/faturamento/${invoiceId}`);
  revalidatePath("/receitas");
  revalidatePath("/pagamentos");
  revalidatePath("/cash-flow");
  revalidatePath("/cash-flow/detalhado");
  return { error: null };
}

/**
 * Reagenda o vencimento de uma fatura ainda pendente: move a provisão de entrada (receita a
 * receber) e a de saída (repasse a pagar) para a nova data. Serve para quando o cliente não
 * paga na data combinada e o repasse tem que esperar junto.
 */
export async function reagendarFatura(invoiceId: string, novaData: string) {
  const supabase = createClient();
  const { data: invoice } = await supabase
    .from("billing_invoices")
    .select("status, revenue_id, payment_id, subcontas_detalhe")
    .eq("id", invoiceId).single();

  if (!invoice) return { error: "Fatura não encontrada." };
  if (invoice.status !== "pendente") return { error: "Só é possível reagendar fatura pendente." };

  // subcontas_detalhe.vencimento é o que o documento da fatura mostra — sem isto ele fica
  // com a data antiga mesmo depois de reagendada
  const detalheAtualizado = invoice.subcontas_detalhe
    ? { ...invoice.subcontas_detalhe, vencimento: novaData }
    : invoice.subcontas_detalhe;

  const { error: invErr } = await supabase
    .from("billing_invoices")
    .update({ data_vencimento: novaData, data_repasse: novaData, subcontas_detalhe: detalheAtualizado })
    .eq("id", invoiceId);
  if (invErr) return { error: invErr.message };

  if (invoice.revenue_id) {
    const { error } = await supabase
      .from("revenues").update({ expected_date: novaData }).eq("id", invoice.revenue_id);
    if (error) return { error: error.message };
  }

  if (invoice.payment_id) {
    const { error } = await supabase.from("payments").update({
      document_date: novaData,
      due_date: novaData,
      expected_payment_date: novaData,
      competence_date: novaData,
    }).eq("id", invoice.payment_id);
    if (error) return { error: error.message };
  }

  revalidatePath("/faturamento");
  revalidatePath("/faturamento/faturas");
  revalidatePath(`/faturamento/${invoiceId}`);
  revalidatePath("/receitas");
  revalidatePath("/pagamentos");
  revalidatePath("/cash-flow");
  revalidatePath("/cash-flow/detalhado");
  return { error: null };
}

export async function cancelarFatura(invoiceId: string) {
  const supabase = createClient();
  const { data: invoice } = await supabase
    .from("billing_invoices").select("revenue_id, payment_id").eq("id", invoiceId).single();

  const { error } = await supabase.from("billing_invoices").update({ status: "cancelado" }).eq("id", invoiceId);
  if (error) return { error: error.message };

  // apaga as baixas junto: sem isso o Cash Flow continua contando a fatura cancelada,
  // porque ele filtra os lançamentos por deleted_at, não por status
  if (invoice?.revenue_id) {
    await supabase.from("revenue_realizations").delete().eq("revenue_id", invoice.revenue_id);
    await supabase.from("revenues").update({
      status: "cancelada", realized_amount: null, realized_date: null,
    }).eq("id", invoice.revenue_id);
  }
  if (invoice?.payment_id) {
    await supabase.from("payment_realizations").delete().eq("payment_id", invoice.payment_id);
    await supabase.from("payments").update({
      status: "cancelado", paid_amount: null, effective_payment_date: null,
    }).eq("id", invoice.payment_id);
  }

  revalidatePath("/faturamento");
  revalidatePath("/faturamento/faturas");
  revalidatePath("/receitas");
  revalidatePath("/pagamentos");
  revalidatePath("/cash-flow");
  revalidatePath("/cash-flow/detalhado");
  return { error: null };
}

export async function criarNotaDebito(data: {
  pagador: string; cnpj_pagador?: string; end_pagador?: string;
  recebedor: string; cnpj_recebedor?: string; end_recebedor?: string;
  debitado?: string; cnpj_debitado?: string;
  tipo: string; ref?: string; competencia: string; vencimento?: string;
  itens: Array<{ desc: string; comp: string; val: number }>;
  total: number; obs?: string;
}) {
  const supabase = createClient();

  // Generate sequential numero_nd
  const { count } = await supabase
    .from("billing_debit_notes")
    .select("id", { count: "exact", head: true });
  const seq = String((count ?? 0) + 1).padStart(3, "0");
  const ano = new Date().getFullYear().toString().slice(-2);
  const numero_nd = `${seq}/${ano}`;

  const { data: nd, error } = await supabase
    .from("billing_debit_notes")
    .insert({
      ...data,
      numero_nd,
      itens: data.itens,
      status: "Pendente",
      data_emissao: new Date().toISOString().split("T")[0],
    })
    .select("id")
    .single();

  if (error) return { error: error.message, id: null };
  revalidatePath("/faturamento/notas-debito");
  return { error: null, id: nd.id };
}

export async function baixarNotaDebito(ndId: string, dataPgto: string) {
  const supabase = createClient();
  const { error } = await supabase
    .from("billing_debit_notes")
    .update({ status: "Pago", data_pgto: dataPgto })
    .eq("id", ndId);
  if (error) return { error: error.message };
  revalidatePath("/faturamento/notas-debito");
  return { error: null };
}

export async function cancelarNotaDebito(ndId: string) {
  const supabase = createClient();
  await supabase.from("billing_debit_notes").update({ status: "Cancelado" }).eq("id", ndId);
  revalidatePath("/faturamento/notas-debito");
  return { error: null };
}

/**
 * Notas de débito não têm revenue_id/payment_id — são só documentais, nunca geram lançamento
 * de caixa. Por isso dá pra excluir de verdade (sem soft delete) em qualquer status, sem risco
 * de deixar um pagamento/receita órfão.
 */
export async function excluirNotaDebito(ndId: string) {
  const supabase = createClient();
  const { error } = await supabase.from("billing_debit_notes").delete().eq("id", ndId);
  if (error) return { error: error.message };
  revalidatePath("/faturamento/notas-debito");
  return { error: null };
}

// % de repasse próprio de uma conta (clientes "fee + % de divisão"): fica em faixas_mens.perc_contas
// do cliente, por id da subconta. perc vazio/nulo remove o % próprio e a conta volta a usar o % do cliente.
export async function setPercRepasseConta(clientId: string, subcontaId: string, perc: number | null) {
  const supabase = createClient();
  const { data: cli, error: e1 } = await supabase.from("billing_clients").select("faixas_mens").eq("id", clientId).single();
  if (e1) return { error: e1.message };
  const atual = cli?.faixas_mens && !Array.isArray(cli.faixas_mens) ? { ...(cli.faixas_mens as any) } : {};
  const mapa: Record<string, number> = { ...(atual.perc_contas ?? {}) };
  if (perc == null || !Number.isFinite(perc)) delete mapa[subcontaId];
  else if (perc < 0 || perc > 100) return { error: "O % de repasse deve estar entre 0 e 100." };
  else mapa[subcontaId] = perc;
  if (Object.keys(mapa).length > 0) atual.perc_contas = mapa; else delete atual.perc_contas;
  const { error } = await supabase.from("billing_clients").update({ faixas_mens: atual }).eq("id", clientId);
  if (error) return { error: error.message };
  revalidatePath("/faturamento/clientes");
  revalidatePath("/faturamento/emitir");
  return { error: null };
}
