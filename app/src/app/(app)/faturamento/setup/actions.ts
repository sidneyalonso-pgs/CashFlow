"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { settleRevenue } from "../../receitas/actions";
import { avisarSlack, brl, dataBR } from "@/lib/slack";
import { assertReasonableDate } from "@/lib/validators/dateSanity";

function atualizar() {
  revalidatePath("/faturamento/setup");
  revalidatePath("/receitas");
  revalidatePath("/cash-flow");
}

/** Confere o contrato inteiro: cada parcela vira uma receita prevista (categoria Setup). */
export async function confirmarContrato(contrato: string) {
  const supabase = createClient();
  const { data: parcelas, error: e0 } = await supabase
    .from("setup_parcelas").select("*").eq("contrato_codigo", contrato).eq("status", "aguardando_conferencia").order("parcela_num");
  if (e0) return { error: e0.message };
  if (!parcelas?.length) return { error: "Nada a confirmar neste contrato." };

  const [{ data: cat }, { data: { user } }] = await Promise.all([
    supabase.from("categories").select("id, chart_account_id").eq("name", "Prestação de Serviços - Setup").maybeSingle(),
    supabase.auth.getUser(),
  ]);
  if (!cat) return { error: "Categoria Setup não encontrada." };

  // Empresa beneficiária: vem da conta de recebimento cadastrada (CNPJ da conta = CNPJ da empresa).
  // Sem fallback para "a primeira empresa": se não achar, pede para configurar.
  const soDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
  const destinoId: string | undefined = (parcelas[0].contrato_dados as any)?.pagamento?.destino;
  const buscaConta = destinoId
    ? supabase.from("baas_contas_recebimento").select("cnpj").eq("ativo", true).eq("id", destinoId).maybeSingle()
    : supabase.from("baas_contas_recebimento").select("cnpj").eq("ativo", true).order("created_at").limit(1).maybeSingle();
  const [{ data: contaRec }, { data: empresas }] = await Promise.all([buscaConta, supabase.from("companies").select("id, cnpj")]);
  const empresa = (empresas ?? []).find((e: any) => contaRec?.cnpj && soDigitos(e.cnpj) === soDigitos(contaRec.cnpj));
  if (!empresa) return { error: "Não foi possível identificar a empresa beneficiária: cadastre a conta de recebimento do BaaS (com o CNPJ da empresa) antes de confirmar o contrato." };

  // cadastra o cliente no Faturamento BaaS (combo) se ainda não existir pelo CNPJ
  const h = parcelas[0];
  const dados: any = h.contrato_dados;
  let clienteId: string | null = null;
  let avisoCliente = "";
  // cliente fora do BaaS (só setup): não cria cadastro de faturamento transacional automaticamente
  if (dados?.tipo === "setup") avisoCliente = "Solicitação de setup (cliente fora do BaaS): nenhum cadastro foi criado no Faturamento.";
  else if (dados && h.cliente_cnpj) {
    const { data: ja } = await supabase.from("billing_clients").select("id, razao").eq("cnpj", h.cliente_cnpj).maybeSingle();
    if (ja) {
      clienteId = ja.id;
      avisoCliente = `Cliente já existia no Faturamento (${ja.razao}); cadastro mantido sem alterações.`;
    } else {
      const primeira = (l: any[] | undefined) => Number(l?.[0]?.valor ?? 0);
      // só entra no faturamento a taxa marcada "cobrar"; isento / cobrar depois / já cobrado ficam em 0 (sem cobrar duas vezes) e o acordo fica em taxas_contrato
      const taxaAgora = (t: any) => (t && t.trat === "cobrar" ? Number(t.valor ?? 0) : 0);
      const pixIn = taxaAgora(dados.taxas?.pix_in), pixOut = taxaAgora(dados.taxas?.pix_out), tedVal = taxaAgora(dados.taxas?.ted);
      const { data: novo, error: eCli } = await supabase.from("billing_clients").insert({
        razao: h.cliente_nome, cnpj: h.cliente_cnpj, num_conta: h.num_conta, conta: h.num_conta, agencia: "0001",
        contrato: true, modelo: "combo", status: "ativo", frequencia: "mensal",
        introducer_nome: dados.introducer?.nome ?? null, introducer_cnpj: dados.introducer?.cnpj || null,
        faixas_mens: {
          master: primeira(dados.master), manut_sub: primeira(dados.sub), sub_pj: Number(dados.taxa_abertura ?? 0),
          conta_pa_pf: 0, pix: pixIn, pix_in: pixIn, pix_out: pixOut, ted: tedVal, taxas_contrato: dados.taxas ?? null, dia_venc: 10, repasse_perc: 0, parceiro: dados.introducer?.nome ?? "",
          inicio_cobranca: dados.inicio_cobranca, mens_master_faixas: dados.master, mens_sub_faixas: dados.sub,
          repasses_produto: dados.introducer?.repasses ?? [],
        },
        notes: `Cadastrado automaticamente do contrato ${h.contrato_codigo} (comercial: ${h.comercial}). ${dados.taxas ? "Taxas Pix/TED vieram do contrato (ver faixas_mens.taxas_contrato)." : "PIX/TED a definir."}`,
      }).select("id").single();
      if (eCli || !novo) return { error: "Falha ao cadastrar o cliente no Faturamento: " + (eCli?.message ?? "") };
      clienteId = novo.id;
      avisoCliente = "Cliente cadastrado no Faturamento BaaS.";
    }
  }

  for (const p of parcelas) {
    const { data: rev, error } = await supabase.from("revenues").insert({
      company_id: empresa.id,
      description: `Setup — ${p.cliente_nome} (parcela ${p.parcela_num}/${p.parcelas_total})`,
      expected_amount: p.valor,
      category_id: cat.id,
      chart_account_id: cat.chart_account_id ?? null,
      expected_date: p.vencimento,
      probability_pct: 100,
      status: "estimada",
      notes: [p.num_conta ? `Conta ${p.num_conta}` : null, `Contrato ${p.contrato_codigo}`, p.observacao].filter(Boolean).join(" · "),
      created_by: user?.id,
      updated_by: user?.id,
    }).select("id").single();
    if (error || !rev) return { error: error?.message ?? "Falha ao criar a receita." };
    const { error: e2 } = await supabase.from("setup_parcelas")
      .update({ status: "provisionada", revenue_id: rev.id, billing_client_id: clienteId, updated_at: new Date().toISOString() }).eq("id", p.id);
    if (e2) return { error: e2.message };
  }
  const total = parcelas.reduce((s, p) => s + Number(p.valor), 0);
  await avisarSlack(`:white_check_mark: *${dados?.tipo === "setup" ? "Setup (fora do BaaS)" : "BaaS"} conferido e provisionado* — ${parcelas[0].cliente_nome}: ${brl(total)} em ${parcelas.length} parcela(s). Débitos na fila de Setup. ${avisoCliente}`);
  atualizar();
  revalidatePath("/faturamento/clientes");
  return { error: null, aviso: avisoCliente };
}

export async function cancelarContrato(contrato: string) {
  const supabase = createClient();
  const { data: parcelas } = await supabase.from("setup_parcelas").select("id, status, revenue_id").eq("contrato_codigo", contrato);
  if (parcelas?.some((p) => p.status === "debitada")) return { error: "Há parcela já debitada; não dá para cancelar o contrato todo." };
  const ids = (parcelas ?? []).map((p) => p.revenue_id).filter(Boolean) as string[];
  if (ids.length) await supabase.from("revenues").update({ status: "cancelada" }).in("id", ids);
  const { error } = await supabase.from("setup_parcelas").update({ status: "cancelada", updated_at: new Date().toISOString() }).eq("contrato_codigo", contrato);
  if (error) return { error: error.message };
  atualizar();
  return { error: null };
}

/** Baixa da parcela: registra o recebimento da receita e fecha a parcela. */
export async function debitarParcela(parcelaId: string, data: string, bankAccountId: string | null) {
  const dateError = assertReasonableDate(data, "Data do débito");
  if (dateError) return { error: dateError };
  const supabase = createClient();
  const { data: p } = await supabase.from("setup_parcelas").select("*").eq("id", parcelaId).single();
  if (!p || p.status !== "provisionada" || !p.revenue_id) return { error: "Parcela não está provisionada." };
  const r = await settleRevenue(p.revenue_id, Number(p.valor), data, bankAccountId);
  if (r.error) return r;
  await supabase.from("setup_parcelas").update({ status: "debitada", debitada_em: data, updated_at: new Date().toISOString() }).eq("id", parcelaId);
  await avisarSlack(`:moneybag: *Setup debitado* — ${p.cliente_nome}, parcela ${p.parcela_num}/${p.parcelas_total}: ${brl(Number(p.valor))} em ${dataBR(data)}.`);
  atualizar();
  return { error: null };
}

/** Muda o vencimento combinado com o cliente (ajusta a receita prevista junto). */
export async function reagendarParcela(parcelaId: string, novaData: string) {
  const dateError = assertReasonableDate(novaData, "Novo vencimento");
  if (dateError) return { error: dateError };
  const supabase = createClient();
  const { data: p } = await supabase.from("setup_parcelas").select("status, revenue_id").eq("id", parcelaId).single();
  if (!p || p.status === "debitada" || p.status === "cancelada") return { error: "Parcela já encerrada." };
  if (p.revenue_id) await supabase.from("revenues").update({ expected_date: novaData }).eq("id", p.revenue_id);
  const { error } = await supabase.from("setup_parcelas").update({ vencimento: novaData, updated_at: new Date().toISOString() }).eq("id", parcelaId);
  if (error) return { error: error.message };
  atualizar();
  return { error: null };
}
