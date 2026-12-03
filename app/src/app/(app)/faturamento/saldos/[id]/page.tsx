import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { formatBRL } from "@/lib/calculations/money";
import { SaldosChart, type PontoSaldo } from "./SaldosChart";

const R2 = (n: number) => Math.round(n * 100) / 100;
const dBR = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");
const empresa = (razao: string) => razao.replace(/\s*-\s*(CONTA\s+\S+|FLOAT)\s*$/i, "").trim();
const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const mesBR = (c: string) => `${MESES[Number(c.split("-")[1]) - 1]}/${c.split("-")[0]}`;

function Card({ l, v, cls }: { l: string; v: string; cls?: string }) {
  return (
    <div className="rounded-ps shadow-ps-sm border border-ps-navy/5 bg-white p-5">
      <p className="text-xs text-ps-muted mb-1">{l}</p>
      <p className={`text-2xl font-bold tabular-nums ${cls ?? "text-ps-ink"}`}>{v}</p>
    </div>
  );
}

export default async function SaldoClientePage({ params, searchParams }: { params: { id: string }; searchParams: { comp?: string } }) {
  const supabase = createClient();
  const { data: c } = await supabase
    .from("billing_clients")
    .select("id, razao, cnpj, num_conta, faixas_mens")
    .eq("id", params.id)
    .eq("modelo", "saldos")
    .maybeSingle();
  if (!c) notFound();
  const { data: invs } = await supabase
    .from("billing_invoices")
    .select("id, competencia, inicio, fim, status, subcontas_detalhe")
    .eq("client_id", c.id)
    .neq("status", "cancelado")
    .order("competencia");
  const todas = (invs ?? []) as any[];
  const comps = [...new Set(todas.map((i) => i.competencia as string))];
  const comp = searchParams.comp && comps.includes(searchParams.comp) ? searchParams.comp : "todos";
  const sel = todas.filter((i) => comp === "todos" || i.competencia === comp);

  const fs: any = c.faixas_mens ?? {};
  const taxa = (Number(fs.cdi_diario) / 100) * (Number(fs.perc_cdi ?? 100) / 100);
  const pct = Number(fs.perc_repasse ?? 50);
  const nome = empresa(c.razao);
  const primeiro = nome.split(" ")[0];

  const pontos: PontoSaldo[] = [];
  const contas = new Map<string, { conta: string; nome: string; dias: number; saldo: number; rem: number }>();
  let total = 0, cliente = 0, pagsmile = 0;
  for (const i of sel) {
    const d = i.subcontas_detalhe?.saldos ?? {};
    total += Number(d.bruta ?? 0);
    cliente += Number(d.cliente ?? 0);
    pagsmile += Number(d.pagsmile ?? 0);
    for (const x of d.dias ?? []) {
      const t = R2(Number(x.saldo) * taxa);
      pontos.push({ dia: dBR(x.data), total: t, cliente: Number(x.rem), pagsmile: R2(t - Number(x.rem)) });
    }
    for (const x of d.contas ?? []) {
      const a = contas.get(x.conta) ?? { conta: x.conta, nome: x.nome, dias: 0, saldo: 0, rem: 0 };
      a.dias += Number(x.dias);
      a.saldo = Number(x.saldo_atual);
      a.rem = R2(a.rem + Number(x.rem));
      contas.set(x.conta, a);
    }
  }
  const ultima = sel[sel.length - 1];
  const saldoAtual = Number(ultima?.subcontas_detalhe?.saldos?.saldo_atual ?? 0);
  const media = pontos.length ? R2(pontos.reduce((s, p) => s + p.total, 0) / pontos.length) : 0;
  const linkComp = (v: string) => `/faturamento/saldos/${c.id}${v === "todos" ? "" : `?comp=${v}`}`;
  const chip = (ativo: boolean) =>
    `text-xs px-3 py-1.5 rounded-ps-sm border ${ativo ? "bg-ps-navy text-white border-ps-navy" : "bg-white text-ps-muted border-ps-navy/15"}`;
  const porConta = contas.size > 0;

  return (
    <div>
      <PageHeader title={c.razao} subtitle={`${c.cnpj ? `CNPJ ${c.cnpj} · ` : ""}CDI ${String(fs.cdi_diario).replace(".", ",")}% ao dia · ${pct}% para o cliente`} />
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Link href="/faturamento/saldos" className="bg-white border border-ps-navy/15 text-ps-ink text-sm rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2">← Voltar</Link>
        <span className="text-xs text-ps-muted ml-2 uppercase tracking-wide">Competência:</span>
        <Link href={linkComp("todos")} className={chip(comp === "todos")}>Todos</Link>
        {comps.map((k) => (
          <Link key={k} href={linkComp(k)} className={chip(comp === k)}>{mesBR(k)}</Link>
        ))}
        <span className="flex-1" />
        {sel.map((i) => (
          <Link key={i.id} href={`/faturamento/${i.id}`} className="bg-white border border-ps-navy/15 text-sm rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2">
            Fatura {mesBR(i.competencia)}
          </Link>
        ))}
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card l="Saldo de fechamento" v={formatBRL(saldoAtual)} />
        <Card l="Rendimento total" v={formatBRL(total)} cls="text-ps-green" />
        <Card l={`Acumulado ${primeiro} (${pct}%)`} v={formatBRL(cliente)} cls="text-blue-700" />
        <Card l={`Acumulado Pagsmile IP (${100 - pct}%)`} v={formatBRL(pagsmile)} cls="text-blue-700" />
      </div>
      {!porConta && (
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 mb-6">
          <div className="flex items-baseline justify-between mb-2">
            <h3 className="font-semibold text-sm text-ps-ink">Oscilação de rendimentos</h3>
            <span className="text-xs text-ps-muted">Média/dia {formatBRL(media)}</span>
          </div>
          {pontos.length ? <SaldosChart data={pontos} nomeCliente={primeiro} pct={pct} /> : <p className="text-sm text-ps-muted py-8 text-center">Sem dias lançados.</p>}
        </div>
      )}
      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-x-auto">
        <table className="w-full text-sm">
          {!porConta ? (
            <>
              <thead className="bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide">
                <tr>
                  <th className="text-left px-4 py-3">Dia</th>
                  <th className="text-right px-4 py-3">Rendimento total</th>
                  <th className="text-right px-4 py-3">{primeiro}</th>
                  <th className="text-right px-4 py-3">Pagsmile IP</th>
                </tr>
              </thead>
              <tbody>
                {pontos.map((p, k) => (
                  <tr key={k} className="border-t border-ps-navy/5">
                    <td className="px-4 py-2">{p.dia}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatBRL(p.total)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatBRL(p.cliente)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatBRL(p.pagsmile)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          ) : (
            <>
              <thead className="bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide">
                <tr>
                  <th className="text-left px-4 py-3">Conta</th>
                  <th className="text-left px-4 py-3">Razão social</th>
                  <th className="text-right px-4 py-3">Dias</th>
                  <th className="text-right px-4 py-3">Saldo de fechamento</th>
                  <th className="text-right px-4 py-3">Remuneração cliente</th>
                </tr>
              </thead>
              <tbody>
                {[...contas.values()].sort((a, b) => b.rem - a.rem).map((a) => (
                  <tr key={a.conta} className="border-t border-ps-navy/5">
                    <td className="px-4 py-2 tabular-nums">{a.conta}</td>
                    <td className="px-4 py-2">{a.nome}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{a.dias}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatBRL(a.saldo)}</td>
                    <td className="px-4 py-2 text-right tabular-nums font-semibold">{formatBRL(a.rem)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
        </table>
      </div>
    </div>
  );
}
