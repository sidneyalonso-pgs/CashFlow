import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { SetupBoard } from "./SetupBoard";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const supabase = createClient();
  const [{ data: parcelas }, { data: contas }] = await Promise.all([
    supabase.from("setup_parcelas").select("*").in("status", ["aguardando_conferencia", "provisionada"]).order("vencimento"),
    supabase.from("bank_accounts").select("id, bank_name, nickname").order("bank_name"),
  ]);
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return (
    <div>
      <PageHeader title="Débitos de setup" subtitle="Parcelas de setup do BaaS: conferência do contrato e fila de débitos" />
      <SetupBoard parcelas={(parcelas ?? []) as any[]} contas={contas ?? []} hoje={hoje} />
    </div>
  );
}
