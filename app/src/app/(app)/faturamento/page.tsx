import { DATA_CORTE } from "@/lib/corte";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { Toolbar } from "@/components/Toolbar";
import { formatBRL } from "@/lib/calculations/money";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";

const NO_REPASSE_MODELS = ["mensalidade", "mensalidade_intro", "bet", "bets"];

function psFee(i: any) {
  return NO_REPASSE_MODELS.includes(i.modelo)
    ? Number(i.total)
    : Number(i.total_faturado) - Number(i.total_repasse);
}

function psRepasse(i: any) {
  return NO_REPASSE_MODELS.includes(i.modelo) ? 0 : Number(i.total_repasse);
}

function StatCard({ label, value, tone }: { label: string; value: string; tone?: "green" | "red" | "amber" | "blue" }) {
  const tones = {
    green: "border-l-ps-green bg-white",
    red: "border-l-red-400 bg-white",
    amber: "border-l-amber-400 bg-white",
    blue: "border-l-blue-400 bg-white",
  };
  return (
    <div className={`rounded-ps shadow-ps-sm border border-ps-navy/5 border-l-4 p-5 ${tones[tone ?? "blue"]}`}>
      <p className="text-xs text-ps-muted uppercase tracking-wide font-semibold mb-1">{label}</p>
      <p className="text-2xl font-bold text-ps-ink tabular-nums">{value}</p>
    </div>
  );
}

const STATUS_LABEL: Record<string, string> = { pendente: "Pendente", pago: "Pago", cancelado: "Cancelado" };
const STATUS_CLS: Record<string, string> = {
  pendente: "bg-amber-50 text-amber-700",
  pago: "bg-green-50 text-green-700",
  cancelado: "bg-red-50 text-red-700",
};

export default async function FaturamentoDashboard({ searchParams }: { searchParams: { mes?: string } }) {
  const supabase = createClient();
  const mesAtual = new Date().toISOString().slice(0, 7);
  const mesFiltro = searchParams.mes ?? mesAtual;

  const [{ data: invoices }, { data: invoicesMes }, { data: clients }] = await Promise.all([
    supabase
      .from("billing_invoices")
      .select("id, competencia, status, modelo, total, total_faturado, total_repasse, data_emissao, billing_clients(razao)")
      .or(`data_emissao.gte.${DATA_CORTE},data_emissao.is.null`)
      .order("created_at", { ascending: false })
      .limit(50),
    // totais do mês: todas as faturas da competência, sem o corte da lista acima
    supabase
      .from("billing_invoices")
      .select("id, competencia, status, modelo, total, total_faturado, total_repasse, data_emissao, billing_clients(razao)")
      .eq("competencia", mesFiltro)
      .or(`data_emissao.gte.${DATA_CORTE},data_emissao.is.null`),
    supabase.from("billing_clients").select("id").eq("status", "ativo"),
  ]);

  const all = invoices ?? [];
  const doMes = invoicesMes ?? [];
  const totalFee = doMes.reduce((s: number, i: any) => s + psFee(i), 0);
  const totalRepasse = doMes.reduce((s: number, i: any) => s + psRepasse(i), 0);
  const pendentes = doMes.filter((i: any) => i.status === "pendente").length;
  const clientesAtivos = clients?.length ?? 0;

  return (
    <div>
      <PageHeader
        title="Faturamento"
        subtitle="Demonstrativos de repasse e gestão de receitas de fee"
      />

      {/* Filtro de mês */}
      <Toolbar
        actions={
          <div className="flex gap-2">
              <Link href="/faturamento/clientes" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors">
                Merchants
              </Link>
              <Link href="/faturamento/tarifas" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors">
                Base de tarifas
              </Link>
              <Link href="/faturamento/faturas" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors">
                Todas as faturas
              </Link>
              <Link href="/faturamento/relatorio" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors">
                Relatório mensal
              </Link>
              <Link href="/faturamento/saldos" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors">
                Remuneração de saldos
              </Link>
              <Link href="/faturamento/notas-debito" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors">
                Notas de Débito
              </Link>
              <Link href="/faturamento/emitir" className="bg-ps-navy text-white text-sm font-medium rounded-full px-4 py-2 hover:bg-ps-navy-700 transition-colors">
                Emitir demonstrativo
              </Link>
            </div>
        }
      >
        <AutoSubmitForm className="flex gap-3 mb-4">
          <input
            type="month" min={DATA_CORTE.slice(0, 7)}
            name="mes"
            defaultValue={mesFiltro}
            className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
          />
          {searchParams.mes && searchParams.mes !== mesAtual && (
            <Link href="/faturamento" className="text-sm text-ps-muted underline self-center">Mês atual</Link>
          )}
        </AutoSubmitForm>
      </Toolbar>

      <div className="grid grid-cols-2 2xl:grid-cols-4 gap-4 mb-6">
        <StatCard label={`Receita de fee (${mesFiltro})`} value={formatBRL(totalFee)} tone="green" />
        <StatCard label={`Repasse a pagar (${mesFiltro})`} value={formatBRL(totalRepasse)} tone="red" />
        <StatCard label="Faturas pendentes (mês)" value={String(pendentes)} tone="amber" />
        <StatCard label="Merchants ativos" value={String(clientesAtivos)} tone="blue" />
      </div>

      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-hidden">
        <div className="px-5 py-4 border-b border-ps-navy/5 flex items-center justify-between">
          <h3 className="font-semibold text-ps-ink text-sm">Histórico de faturas</h3>
          <Link href="/faturamento/faturas" className="text-xs text-ps-navy underline">Filtros avançados</Link>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide">
            <tr>
              <th className="text-left px-4 py-3">Merchant</th>
              <th className="text-left px-4 py-3">Competência</th>
              <th className="text-left px-4 py-3">Emissão</th>
              <th className="text-right px-4 py-3">Fee (receita)</th>
              <th className="text-right px-4 py-3">Repasse</th>
              <th className="text-left px-4 py-3">Status</th>
              <th className="text-left px-4 py-3">Ações</th>
            </tr>
          </thead>
          <tbody>
            {all.map((inv: any) => (
              <tr key={inv.id} className="border-t border-ps-navy/5 hover:bg-ps-bg-2/50">
                <td className="px-4 py-3 font-medium text-ps-ink">{(inv.billing_clients as any)?.razao ?? "—"}</td>
                <td className="px-4 py-3 text-ps-muted">{inv.competencia}</td>
                <td className="px-4 py-3 text-ps-muted">{inv.data_emissao}</td>
                <td className="px-4 py-3 text-right tabular-nums text-ps-green-700 font-medium">{formatBRL(psFee(inv))}</td>
                <td className="px-4 py-3 text-right tabular-nums text-red-600">{formatBRL(psRepasse(inv))}</td>
                <td className="px-4 py-3">
                  <span className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${STATUS_CLS[inv.status] ?? ""}`}>
                    {STATUS_LABEL[inv.status] ?? inv.status}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <Link href={`/faturamento/${inv.id}`} className="text-xs text-ps-navy underline">Ver</Link>
                </td>
              </tr>
            ))}
            {all.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-8 text-center text-ps-muted">Nenhuma fatura emitida ainda.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
