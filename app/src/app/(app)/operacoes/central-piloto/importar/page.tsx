import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { ultimasApuracoes } from "../projecao";
import { ImportarApuracao } from "./ImportarApuracao";

export default async function ImportarApuracaoPage() {
  const supabase = createClient();
  const { data: company } = await supabase
    .from("companies")
    .select("id, legal_name, trade_name")
    .or("trade_name.ilike.%Pagsmile IP%,legal_name.ilike.%Pagsmile IP%")
    .limit(1)
    .maybeSingle();

  if (!company) {
    return (
      <div>
        <PageHeader title="Importar apuração" subtitle="Central Piloto" />
        <p className="text-sm text-red-600">Empresa "Pagsmile IP" não encontrada no cadastro.</p>
      </div>
    );
  }

  const [{ data: bankAccounts }, ultimas] = await Promise.all([
    supabase.from("bank_accounts").select("id, nickname, bank_name").eq("company_id", company.id).order("nickname"),
    ultimasApuracoes(supabase, company.id, 1),
  ]);

  return (
    <div>
      <PageHeader
        title="Importar apuração"
        subtitle="Cole a planilha ou envie o arquivo: confira a prévia e confirme"
        actions={
          <Link href="/operacoes/central-piloto" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors">
            Voltar à Central Piloto
          </Link>
        }
      />
      <ImportarApuracao
        companyId={company.id}
        bankAccounts={(bankAccounts ?? []).map((b: any) => ({ id: b.id, nome: b.nickname ?? b.bank_name }))}
        bancoPadraoId={ultimas[0]?.bankAccountId ?? null}
      />
    </div>
  );
}
