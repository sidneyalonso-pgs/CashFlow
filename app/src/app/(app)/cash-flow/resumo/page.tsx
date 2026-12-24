import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";
import { PageHeader } from "@/components/PageHeader";
import { montaResumoCaixa, textoDoResumo } from "@/lib/calculations/resumoCaixa";
import { hojeBR } from "@/lib/calculations/centralPiloto";
import { BotaoEnviar } from "./BotaoEnviar";
import { dadosDoEnvio } from "./envio";

export default async function ResumoDoDiaPage({ searchParams }: { searchParams: { company_id?: string } }) {
  const supabase = createClient();
  const envio = await dadosDoEnvio(supabase);
  if (!envio.pode) redirect("/");

  const { data: empresas } = await supabase.from("companies").select("id, legal_name, trade_name").order("legal_name");
  const lista = empresas ?? [];
  const empresa = lista.find((e) => e.id === searchParams.company_id) ?? lista.find((e) => /pagsmile\s*ip/i.test(`${e.trade_name} ${e.legal_name}`)) ?? lista[0];
  if (!empresa) return <p className="p-6 text-sm">Nenhuma empresa disponível.</p>;

  const hoje = hojeBR();
  const texto = textoDoResumo(await montaResumoCaixa(supabase, empresa.id, hoje));
  const semCanal = !process.env.SLACK_WEBHOOK_CAIXA;

  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title="Resumo do dia" />
      <AutoSubmitForm className="flex items-center gap-2 text-sm">
        <label htmlFor="company_id">Empresa</label>
        <select id="company_id" name="company_id" defaultValue={empresa.id} className="rounded-md border border-slate-300 px-2 py-1">
          {lista.map((e) => (
            <option key={e.id} value={e.id}>{e.trade_name || e.legal_name}</option>
          ))}
        </select>
      </AutoSubmitForm>

      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <p className="mb-3 text-sm font-semibold">
          📊 Fluxo de caixa – {empresa.trade_name || empresa.legal_name} – {hoje.slice(8, 10)}/{hoje.slice(5, 7)}, {envio.hora}
          <br />
          <span className="font-normal text-slate-500">Enviado por: {envio.nome}</span>
        </p>
        <pre className="overflow-x-auto rounded-md bg-slate-50 p-3 text-xs leading-5">{texto}</pre>
      </section>

      <BotaoEnviar key={empresa.id} companyId={empresa.id} bloqueado={!envio.noHorario || semCanal} />
      {!envio.noHorario && <p className="text-xs text-slate-500">O envio fica disponível das 9h às 18h.</p>}
      {semCanal && <p className="text-xs text-slate-500">Canal do Slack ainda não configurado: por enquanto, só a prévia.</p>}
    </div>
  );
}
