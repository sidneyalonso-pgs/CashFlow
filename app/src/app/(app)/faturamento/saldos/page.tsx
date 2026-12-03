import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { Toolbar } from "@/components/Toolbar";
import { formatBRL } from "@/lib/calculations/money";

const R2 = (n: number) => Math.round(n * 100) / 100;
const empresa = (razao: string) => razao.replace(/\s*-\s*(CONTA\s+\S+|FLOAT)\s*$/i, "").trim();

export default async function SaldosPage() {
  const supabase = createClient();
  const [{ data: clients }, { data: invs }] = await Promise.all([
    supabase.from("billing_clients").select("id, razao, num_conta, status, faixas_mens").eq("modelo", "saldos").order("razao"),
    supabase.from("billing_invoices").select("id, client_id, competencia, status, total_faturado, total_repasse, total, subcontas_detalhe").eq("modelo", "saldos").neq("status", "cancelado"),
  ]);

  const linhas = (clients ?? []).map((c: any) => {
    const fs = (invs ?? []).filter((i: any) => i.client_id === c.id);
    const ult = [...fs].sort((a: any, b: any) => b.competencia.localeCompare(a.competencia))[0];
    return {
      id: c.id as string,
      conta: c.faixas_mens?.por_conta ? "Várias contas" : (c.num_conta as string),
      empresa: empresa(c.razao),
      total: R2(fs.reduce((s: number, i: any) => s + Number(i.total_faturado), 0)),
      cliente: R2(fs.reduce((s: number, i: any) => s + Number(i.total_repasse), 0)),
      pagsmile: R2(fs.reduce((s: number, i: any) => s + Number(i.total), 0)),
      saldo: Number((ult as any)?.subcontas_detalhe?.saldos?.saldo_atual ?? 0),
      comps: [...new Set(fs.map((i: any) => i.competencia as string))].sort(),
    };
  });
  const ordenadas = [...linhas].sort((a, b) => a.empresa.localeCompare(b.empresa) || String(a.conta).localeCompare(String(b.conta)));
  const tot = (k: "total" | "cliente" | "pagsmile" | "saldo") => linhas.reduce((s, l) => s + l[k], 0);
  const cards: Array<[string, number]> = [
    ["Saldo de fechamento (soma)", tot("saldo")],
    ["Rendimento total", tot("total")],
    ["Acumulado clientes", tot("cliente")],
    ["Acumulado PagSmile IP", tot("pagsmile")],
  ];

  return (
    <div>
      <PageHeader title="Remuneração de saldos" subtitle="Float dos clientes: rendimento do CDI sobre o saldo e divisão com a PagSmile" />
      <Toolbar
        actions={
          <Link href="/faturamento" className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2">
            ← Faturamento
          </Link>
        }
      >
        <span />
      </Toolbar>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        {cards.map(([l, v]) => (
          <div key={l} className="rounded-ps shadow-ps-sm border border-ps-navy/5 bg-white p-5">
            <p className="text-xs text-ps-muted uppercase tracking-wide font-semibold mb-1">{l}</p>
            <p className="text-2xl font-bold text-ps-ink tabular-nums">{formatBRL(v)}</p>
          </div>
        ))}
      </div>
      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide">
            <tr>
              <th className="text-left px-4 py-3">Empresa</th>
              <th className="text-left px-4 py-3">Conta</th>
              <th className="text-right px-4 py-3">Saldo de fechamento</th>
              <th className="text-right px-4 py-3">Rendimento total</th>
              <th className="text-right px-4 py-3">Cliente</th>
              <th className="text-right px-4 py-3">PagSmile IP</th>
              <th className="text-left px-4 py-3">Competências</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((l) => (
              <tr key={l.id} className="border-t border-ps-navy/5">
                <td className="px-4 py-3 font-medium text-ps-ink">{l.empresa}</td>
                <td className="px-4 py-3 tabular-nums">{l.conta || "—"}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatBRL(l.saldo)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatBRL(l.total)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatBRL(l.cliente)}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatBRL(l.pagsmile)}</td>
                <td className="px-4 py-3 text-ps-muted">{l.comps.join(", ") || "—"}</td>
                <td className="px-4 py-3">
                  <Link href={`/faturamento/saldos/${l.id}`} className="text-ps-navy underline">Abrir</Link>
                </td>
              </tr>
            ))}
            {!linhas.length && (
              <tr><td colSpan={8} className="px-4 py-8 text-center text-ps-muted">Nenhum cliente no modelo Remuneração de saldos.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
