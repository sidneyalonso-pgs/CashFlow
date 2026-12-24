"use server";

import { createClient } from "@/lib/supabase/server";
import { avisarSlack } from "@/lib/slack";
import { montaResumoCaixa, textoDoResumo } from "@/lib/calculations/resumoCaixa";
import { hojeBR } from "@/lib/calculations/centralPiloto";
import { dadosDoEnvio } from "./envio";

export async function enviarResumo(_anterior: string, formData: FormData): Promise<string> {
  const supabase = createClient();
  const envio = await dadosDoEnvio(supabase);
  if (!envio.pode) return "Seu perfil não pode enviar o resumo.";
  if (!envio.noHorario) return "O envio fica disponível das 9h às 18h.";
  if (!process.env.SLACK_WEBHOOK_CAIXA) return "Canal do Slack ainda não configurado.";

  const companyId = String(formData.get("company_id") ?? "");
  const { data: empresa } = await supabase.from("companies").select("legal_name, trade_name").eq("id", companyId).single();
  if (!empresa) return "Empresa não encontrada.";

  // recalculado aqui: a mensagem nunca vem do navegador
  const hoje = hojeBR();
  const corpo = textoDoResumo(await montaResumoCaixa(supabase, companyId, hoje));
  const titulo = `📊 *Fluxo de caixa – ${empresa.trade_name || empresa.legal_name} – ${hoje.slice(8, 10)}/${hoje.slice(5, 7)}, ${envio.hora}*`;
  const ok = await avisarSlack(`${titulo}\nEnviado por: ${envio.nome}\n\n\`\`\`\n${corpo}\n\`\`\``, "SLACK_WEBHOOK_CAIXA");
  return ok ? `Enviado às ${envio.hora}.` : "O Slack não aceitou a mensagem. Tente de novo.";
}
