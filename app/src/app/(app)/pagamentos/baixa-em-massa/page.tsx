import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { BulkSettleForm } from "./BulkSettleForm";
import { companyLabel } from "@/lib/format";
import { todasLinhas } from "@/lib/supabase/paginar";
import { DATA_CORTE } from "@/lib/corte";
import { hojeBR } from "@/lib/calculations/centralPiloto";

export const dynamic = "force-dynamic";

export default async function BulkSettlePage({ searchParams }: { searchParams: { vencidos?: string } }) {
  const supabase = createClient();
  // ?vencidos=1: pagamentos já vencidos e sem baixa (vindos da Minha Operação); sem o parâmetro, só os rascunhos recorrentes
  const vencidos = searchParams.vencidos === "1";
  const hoje = hojeBR();

  const [{ data: payments }, { data: bankAccounts }] = await Promise.all([
    todasLinhas(
      vencidos
        ? supabase
            .from("payments")
            .select("id, description, due_date, gross_amount, paying_bank_account_id, companies(legal_name, trade_name), suppliers(legal_name)")
            .not("status", "in", '("pago","cancelado")')
            .gte("due_date", DATA_CORTE)
            .lt("due_date", hoje)
            .is("deleted_at", null)
            .order("due_date")
        : supabase
            .from("payments")
            .select("id, description, due_date, gross_amount, paying_bank_account_id, companies(legal_name, trade_name), suppliers(legal_name)")
            .eq("status", "rascunho")
            .is("deleted_at", null)
            .order("due_date")
    ),
    supabase.from("bank_accounts").select("id, bank_name, nickname").order("bank_name"),
  ]);

  const rows = (payments ?? []).map((p: any) => ({
    id: p.id,
    description: p.description,
    due_date: p.due_date,
    gross_amount: Number(p.gross_amount),
    paying_bank_account_id: p.paying_bank_account_id ?? null,
    company_name: companyLabel(p.companies),
    supplier_name: p.suppliers?.legal_name ?? "—",
  }));

  return (
    <div>
      <PageHeader
        title="Baixa em massa"
        subtitle={vencidos ? "Pagamentos vencidos sem baixa: marque os que já foram pagos e informe a data real" : "Confirme valor e data dos pagamentos fixos gerados automaticamente"}
      />
      <BulkSettleForm payments={rows} bankAccounts={bankAccounts ?? []} />
    </div>
  );
}
