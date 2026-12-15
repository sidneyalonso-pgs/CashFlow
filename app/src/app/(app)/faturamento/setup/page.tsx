import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import { PageHeader } from "@/components/PageHeader";
import { SetupBoard } from "./SetupBoard";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  const supabase = createClient();
  const [{ data: parcelas }, { data: contas }] = await Promise.all([
    supabase.from("setup_parcelas").select("*").in("status", ["aguardando_conferencia", "provisionada"]).order("vencimento"),
    supabase.from("bank_accounts").select("id, bank_name, nickname").order("bank_name"),
  ]);
  const lista = (parcelas ?? []) as any[];
  const svc = createServiceRoleClient();
  const contratos: Record<string, string> = {};
  for (const p of lista) {
    if (p.anexo_path && !contratos[p.contrato_codigo]) {
      const { data } = await svc.storage.from("contratos-baas").createSignedUrl(p.anexo_path, 3600);
      if (data?.signedUrl) contratos[p.contrato_codigo] = data.signedUrl;
    }
  }
  // comprovantes de Pix anexados pelo comercial, por parcela (links privados de 1 hora)
  const comprovantes: Record<string, string[]> = {};
  for (const p of lista) {
    const paths: string[] = p.comprovante_paths ?? [];
    if (!paths.length) continue;
    const urls: string[] = [];
    for (const path of paths) {
      const { data } = await svc.storage.from("contratos-baas").createSignedUrl(path, 3600);
      if (data?.signedUrl) urls.push(data.signedUrl);
    }
    comprovantes[p.id] = urls;
  }
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  return (
    <div>
      <PageHeader title="Débitos de setup" subtitle="Parcelas de setup do BaaS: conferência do contrato e fila de débitos" />
      <SetupBoard parcelas={lista} anexos={contratos} comprovantes={comprovantes} contas={contas ?? []} hoje={hoje} />
    </div>
  );
}
