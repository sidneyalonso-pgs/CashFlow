"use server";

import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import { avisarSlack, brl, dataBR } from "@/lib/slack";

export type ParcelaInput = { valor: string; vencimento: string };

const LIMITE_PARCELAS_POR_HORA = 60;

/**
 * Formulário do comercial: só GRAVA. Quem envia é o usuário logado (perfil "comercial" ou
 * administrador); o nome e o e-mail vêm da sessão, não do formulário. As parcelas entram como
 * "aguardando conferência" — sem efeito financeiro até o financeiro confirmar.
 */
export async function enviarContratoBaaS(input: {
  cliente_nome: string;
  cliente_cnpj: string;
  num_conta: string;
  anexo_url: string;
  observacao: string;
  parcelas: ParcelaInput[];
}): Promise<{ error: string | null; codigo?: string }> {
  const sessao = createClient();
  const { data: { user } } = await sessao.auth.getUser();
  if (!user) return { error: "Sessão expirada. Entre novamente." };
  const { data: perfil } = await sessao.from("profiles").select("role, full_name").eq("id", user.id).single();
  if (perfil?.role !== "comercial" && perfil?.role !== "administrador") return { error: "Sem permissão para enviar contratos." };

  const comercial = (perfil.full_name || user.email || "").trim().slice(0, 120);
  const cliente = input.cliente_nome.trim().slice(0, 200);
  if (!cliente) return { error: "Informe o cliente." };

  const anexo = input.anexo_url.trim().slice(0, 500);
  if (anexo && !/^https?:\/\//i.test(anexo)) return { error: "O link do contrato deve começar com http:// ou https://." };

  const parcelas = input.parcelas.slice(0, 24).map((p, i) => ({ n: i + 1, valor: Number(String(p.valor).replace(",", ".")), vencimento: p.vencimento }));
  if (parcelas.length === 0) return { error: "Informe ao menos uma parcela." };
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const limite = new Date(Date.now() + 3 * 365 * 86400000).toISOString().slice(0, 10);
  for (const p of parcelas) {
    if (!Number.isFinite(p.valor) || p.valor <= 0 || p.valor > 1e9) return { error: `Parcela ${p.n}: valor inválido.` };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.vencimento) || p.vencimento < hoje || p.vencimento > limite)
      return { error: `Parcela ${p.n}: vencimento inválido (use uma data futura).` };
  }

  // grava com o service role porque a tabela só é lida/alterada pelo administrador (RLS)
  const supabase = createServiceRoleClient();
  const desde = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await supabase.from("setup_parcelas").select("id", { count: "exact", head: true }).gte("created_at", desde);
  if ((count ?? 0) + parcelas.length > LIMITE_PARCELAS_POR_HORA) return { error: "Muitos envios em pouco tempo. Tente novamente em alguns minutos." };

  const codigo = `BAAS-${hoje.replace(/-/g, "")}-${randomUUID().slice(0, 4).toUpperCase()}`;
  const { error } = await supabase.from("setup_parcelas").insert(
    parcelas.map((p) => ({
      contrato_codigo: codigo,
      cliente_nome: cliente,
      cliente_cnpj: input.cliente_cnpj.trim().slice(0, 30) || null,
      num_conta: input.num_conta.trim().slice(0, 30) || null,
      parcela_num: p.n,
      parcelas_total: parcelas.length,
      valor: p.valor,
      vencimento: p.vencimento,
      comercial,
      comercial_email: user.email ?? null,
      anexo_url: anexo || null,
      observacao: input.observacao.trim().slice(0, 1000) || null,
    }))
  );
  if (error) return { error: "Não foi possível registrar. Tente novamente ou avise o financeiro." };

  const total = parcelas.reduce((s, p) => s + p.valor, 0);
  await avisarSlack(
    `:inbox_tray: *Novo BaaS aguardando conferência* — ${cliente}\n` +
      `Setup ${brl(total)} em ${parcelas.length} parcela(s): ` +
      parcelas.map((p) => `${brl(p.valor)} em ${dataBR(p.vencimento)}`).join(" · ") +
      `\nComercial: ${comercial} · Contrato ${codigo}`
  );
  return { error: null, codigo };
}
