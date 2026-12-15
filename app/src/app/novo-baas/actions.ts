"use server";

import { timingSafeEqual, randomUUID } from "crypto";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import { avisarSlack, brl, dataBR } from "@/lib/slack";

/** Compara o token do link com BAAS_FORM_TOKEN em tempo constante. Sem a variável, nega tudo. */
export async function tokenValido(k: string | undefined | null): Promise<boolean> {
  const esperado = process.env.BAAS_FORM_TOKEN;
  if (!esperado || !k) return false;
  const a = Buffer.from(k);
  const b = Buffer.from(esperado);
  return a.length === b.length && timingSafeEqual(a, b);
}

export type ParcelaInput = { valor: string; vencimento: string };

const LIMITE_PARCELAS_POR_HORA = 60;

/**
 * Formulário público do comercial: só GRAVA. Não lê nada do sistema além da contagem usada no
 * limite de envios. As parcelas entram como "aguardando conferência" — sem efeito financeiro até
 * o financeiro confirmar.
 */
export async function enviarContratoBaaS(input: {
  k: string;
  site: string; // honeypot: bot preenche, pessoa não vê
  comercial: string;
  cliente_nome: string;
  cliente_cnpj: string;
  num_conta: string;
  anexo_url: string;
  observacao: string;
  parcelas: ParcelaInput[];
}): Promise<{ error: string | null; codigo?: string }> {
  if (!(await tokenValido(input.k))) return { error: "Link inválido ou expirado. Peça o link atualizado ao financeiro." };
  if (input.site) return { error: null, codigo: "ok" }; // honeypot: finge sucesso

  const comercial = input.comercial.trim().slice(0, 120);
  const cliente = input.cliente_nome.trim().slice(0, 200);
  if (!comercial || !cliente) return { error: "Informe o seu nome e o cliente." };

  const anexo = input.anexo_url.trim().slice(0, 500);
  if (anexo && !/^https?:\/\//i.test(anexo)) return { error: "O link do contrato deve começar com http:// ou https://." };

  const parcelas = input.parcelas.slice(0, 24).map((p, i) => ({ n: i + 1, valor: Number(String(p.valor).replace(",", ".")), vencimento: p.vencimento }));
  if (parcelas.length === 0) return { error: "Informe ao menos uma parcela." };
  const hoje = new Date().toISOString().slice(0, 10);
  const limite = new Date(Date.now() + 3 * 365 * 86400000).toISOString().slice(0, 10);
  for (const p of parcelas) {
    if (!Number.isFinite(p.valor) || p.valor <= 0 || p.valor > 1e9) return { error: `Parcela ${p.n}: valor inválido.` };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.vencimento) || p.vencimento < hoje || p.vencimento > limite)
      return { error: `Parcela ${p.n}: vencimento inválido (use uma data futura).` };
  }

  const supabase = createServiceRoleClient();

  // limite global de envios: contém abuso caso o link vaze
  const desde = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await supabase.from("setup_parcelas").select("id", { count: "exact", head: true }).gte("created_at", desde);
  if ((count ?? 0) + parcelas.length > LIMITE_PARCELAS_POR_HORA) return { error: "Muitos envios em pouco tempo. Tente novamente em alguns minutos." };

  const codigo = `BAAS-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${randomUUID().slice(0, 4).toUpperCase()}`;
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
