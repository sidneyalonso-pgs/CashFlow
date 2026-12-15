import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import { avisarSlack, brl, dataBR } from "@/lib/slack";

export const dynamic = "force-dynamic";

/** Seg–sex 8h (Brasília): lembra o time dos débitos de setup do dia e dos atrasados. */
export async function GET(request: NextRequest) {
  if (request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const supabase = createServiceRoleClient();
  const { data, error } = await supabase
    .from("setup_parcelas").select("cliente_nome, num_conta, parcela_num, parcelas_total, valor, vencimento")
    .eq("status", "provisionada").lte("vencimento", hoje).order("vencimento");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const { count: aguardando } = await supabase.from("setup_parcelas").select("id", { count: "exact", head: true }).eq("status", "aguardando_conferencia");

  const linha = (p: any) => `• ${p.cliente_nome}${p.num_conta ? ` (conta ${p.num_conta})` : ""} — parcela ${p.parcela_num}/${p.parcelas_total}, ${brl(Number(p.valor))}`;
  const doDia = (data ?? []).filter((p) => p.vencimento === hoje);
  const atrasadas = (data ?? []).filter((p) => p.vencimento < hoje);
  if (!doDia.length && !atrasadas.length && !aguardando) return NextResponse.json({ ok: true, enviado: false });

  const partes: string[] = [];
  if (doDia.length) partes.push(`:alarm_clock: *Débitos de setup para hoje (${dataBR(hoje)})*\n${doDia.map(linha).join("\n")}`);
  if (atrasadas.length) partes.push(`:warning: *Atrasados*\n${atrasadas.map((p) => `${linha(p)} (venc. ${dataBR(p.vencimento)})`).join("\n")}`);
  if (aguardando) partes.push(`:inbox_tray: ${aguardando} parcela(s) aguardando conferência.`);
  const ok = await avisarSlack(partes.join("\n\n"));
  return NextResponse.json({ ok: true, enviado: ok });
}
