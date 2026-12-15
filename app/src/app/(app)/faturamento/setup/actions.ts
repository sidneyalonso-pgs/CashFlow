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

  const [{ data: cat }, { data: empresa }, { data: { user } }] = await Promise.all([
    supabase.from("categories").select("id, chart_account_id").eq("name", "Prestação de Serviços - Setup").maybeSingle(),
    supabase.from("companies").select("id").order("created_at").limit(1).maybeSingle(),
    supabase.auth.getUser(),
  ]);
  if (!cat || !empresa) return { error: "Categoria Setup ou empresa não encontrada." };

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
      .update({ status: "provisionada", revenue_id: rev.id, updated_at: new Date().toISOString() }).eq("id", p.id);
    if (e2) return { error: e2.message };
  }
  const total = parcelas.reduce((s, p) => s + Number(p.valor), 0);
  await avisarSlack(`:white_check_mark: *BaaS conferido e provisionado* — ${parcelas[0].cliente_nome}: ${brl(total)} em ${parcelas.length} parcela(s). Débitos na fila de Setup.`);
  atualizar();
  return { error: null };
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
