"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { confirmarContrato, cancelarContrato, debitarParcela, reagendarParcela } from "./actions";

type Parcela = { id: string; contrato_codigo: string; cliente_nome: string; num_conta: string | null; parcela_num: number; parcelas_total: number; valor: number; vencimento: string; comercial: string; anexo_url: string | null; observacao: string | null; status: string; contrato_dados?: any; comprovante_em?: string | null };
const brl = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string) => d.split("-").reverse().join("/");
const btn = "rounded-full border border-ps-navy/20 px-3 py-1 text-xs hover:bg-ps-bg-2 disabled:opacity-50";

export function SetupBoard({ parcelas, anexos, comprovantes, contas, hoje }: { parcelas: Parcela[]; anexos: Record<string, string>; comprovantes: Record<string, string[]>; contas: Array<{ id: string; bank_name: string; nickname: string | null }>; hoje: string }) {
  const router = useRouter();
  const [pendente, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);
  const [conta, setConta] = useState(contas.find((c) => /administrativ|controle\s+pilotos/i.test(`${c.nickname} ${c.bank_name}`))?.id ?? "");
  const [datas, setDatas] = useState<Record<string, string>>({});

  const rodar = (f: () => Promise<{ error: string | null }>) =>
    start(async () => { const r = await f(); setErro(r.error); if (!r.error) router.refresh(); });

  const aguardando = parcelas.filter((p) => p.status === "aguardando_conferencia");
  const fila = parcelas.filter((p) => p.status === "provisionada");
  const contratos = Array.from(new Set(aguardando.map((p) => p.contrato_codigo)));

  return (
    <div className="space-y-8">
      {erro && <p className="text-sm text-red-600">{erro}</p>}

      <section>
        <h2 className="text-sm font-semibold text-ps-ink mb-2">Aguardando conferência ({contratos.length})</h2>
        {contratos.length === 0 && <p className="text-sm text-ps-muted">Nenhum contrato novo.</p>}
        <div className="space-y-3">
          {contratos.map((c) => {
            const ps = aguardando.filter((p) => p.contrato_codigo === c);
            const h = ps[0];
            return (
              <div key={c} className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-4">
                <div className="flex flex-wrap justify-between gap-2">
                  <div>
                    <p className="font-medium text-ps-ink">{h.cliente_nome} <span className={"rounded-full px-2 py-0.5 text-[10px] font-medium mr-1 " + (h.contrato_dados?.tipo === "setup" ? "bg-amber-100 text-amber-800" : "bg-ps-navy/10 text-ps-navy")}>{h.contrato_dados?.tipo === "setup" ? "Setup (fora do BaaS)" : "Contrato BaaS"}</span><span className="text-xs text-ps-muted">· {c}</span></p>
                    <p className="text-xs text-ps-muted">Comercial: {h.comercial}{h.num_conta ? ` · Conta ${h.num_conta}` : ""}</p>
                    {h.observacao && <p className="text-xs text-ps-muted mt-1">{h.observacao}</p>}
                    {anexos[c] && <a href={anexos[c]} target="_blank" rel="noopener noreferrer" className="text-xs text-ps-navy underline">Abrir contrato (PDF)</a>}
                  </div>
                  <div className="flex gap-2 items-start">
                    <button className={btn} disabled={pendente} onClick={() => rodar(() => confirmarContrato(c))}>Confirmar e provisionar</button>
                    <button className={btn} disabled={pendente} onClick={() => confirm("Cancelar este contrato?") && rodar(() => cancelarContrato(c))}>Cancelar</button>
                  </div>
                </div>
                <Resumo d={h.contrato_dados} />
                <ul className="mt-2 text-sm">
                  {ps.map((p) => <li key={p.id}>Parcela {p.parcela_num}/{p.parcelas_total}: {brl(p.valor)} em {dataBR(p.vencimento)}</li>)}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-ps-ink">Fila de débitos ({fila.length})</h2>
          <label className="text-xs text-ps-muted">Conta que recebe:{" "}
            <select value={conta} onChange={(e) => setConta(e.target.value)} className="rounded-ps-sm border border-ps-navy/15 px-2 py-1 text-xs">
              <option value="">—</option>
              {contas.map((c) => <option key={c.id} value={c.id}>{c.nickname ?? c.bank_name}</option>)}
            </select>
          </label>
        </div>
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide">
              <tr><th className="text-left px-4 py-3">Vencimento</th><th className="text-left px-4 py-3">Cliente</th><th className="text-left px-4 py-3">Conta</th><th className="text-left px-4 py-3">Parcela</th><th className="text-right px-4 py-3">Valor</th><th className="px-4 py-3"></th></tr>
            </thead>
            <tbody>
              {fila.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-ps-muted">Nenhuma parcela a debitar.</td></tr>}
              {fila.map((p) => {
                const atrasada = p.vencimento < hoje;
                const hojeVence = p.vencimento === hoje;
                return (
                  <tr key={p.id} className="border-t border-ps-navy/5">
                    <td className={`px-4 py-3 ${atrasada ? "text-red-600 font-medium" : hojeVence ? "font-medium" : ""}`}>{dataBR(p.vencimento)}{atrasada ? " · atrasada" : hojeVence ? " · hoje" : ""}</td>
                    <td className="px-4 py-3">{p.cliente_nome}</td>
                    <td className="px-4 py-3">{p.num_conta ?? (p.contrato_dados?.pagamento?.tipo === "pix" ? "Pix" : "—")}</td>
                    <td className="px-4 py-3">{p.parcela_num}/{p.parcelas_total}{p.contrato_dados?.pagamento?.tipo === "pix" && (
                      <div className="text-xs">{comprovantes[p.id]?.length ? <>Comprovante enviado: {comprovantes[p.id].map((u, i) => <a key={i} href={u} target="_blank" rel="noopener noreferrer" className="text-ps-navy underline ml-1">{i + 1}</a>)}</> : <span className="text-ps-muted">Comprovante pendente</span>}</div>
                    )}</td>
                    <td className="px-4 py-3 text-right">{brl(p.valor)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <input type="date" value={datas[p.id] ?? ""} onChange={(e) => setDatas({ ...datas, [p.id]: e.target.value })} className="rounded-ps-sm border border-ps-navy/15 px-2 py-1 text-xs mr-2" />
                      <button className={btn} disabled={pendente} onClick={() => rodar(() => debitarParcela(p.id, datas[p.id] || hoje, conta || null))}>{p.contrato_dados?.pagamento?.tipo === "pix" ? "Recebido" : "Debitado"}</button>{" "}
                      <button className={btn} disabled={pendente || !datas[p.id]} onClick={() => rodar(() => reagendarParcela(p.id, datas[p.id]))}>Reagendar</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-ps-muted mt-2">A data ao lado vale para "Debitado" (vazia = hoje) e para "Reagendar" (novo vencimento).</p>
      </section>
    </div>
  );
}

const TRAT: Record<string, string> = { cobrar: "cobrar", isento: "isento", depois: "cobrar depois", ja_cobrado: "já cobrado" };
const PROD: Record<string, string> = { mensalidade_master: "mensalidade Master", mensalidade_sub: "mensalidade subcontas", taxa_abertura: "taxa de abertura", pix_ted: "PIX e TED" };
function Resumo({ d }: { d?: any }) {
  if (!d) return null;
  const fx = (l: any[]) => (l ?? []).map((f) => `mês ${f.de}${f.ate ? "–" + f.ate : "+"}: ${brl(f.valor)}`).join(" · ") || "—";
  return (
    <div className="mt-2 text-xs text-ps-muted space-y-0.5">
      <p>Setup: {d.pagamento?.tipo === "pix" ? `cliente sem conta, vai pagar via Pix em ${d.pagamento.destino_rotulo ?? "conta da PagSmile"} (comprovante será anexado pelo comercial depois)` : "débito na conta do cliente"}</p>
      {d.tipo !== "setup" && <>
        <p>Início da cobrança: {String(d.inicio_cobranca).split("-").reverse().join("/")}</p>
        <p>Mensalidade Master: {fx(d.master)}</p>
        <p>Mensalidade subcontas: {fx(d.sub)}</p>
        {Number(d.taxa_abertura ?? 0) > 0 && <p>Taxa de abertura: {brl(d.taxa_abertura)}</p>}
      </>}
      {d.taxas && <p>Taxas por transação: {([["pix_in", "Pix entrada"], ["pix_out", "Pix saída"], ["ted", "TED"]] as const).map(([k, l]) => { const t = d.taxas[k]; return t ? l + " " + brl(t.valor) + " (" + (TRAT[t.trat] ?? t.trat) + (t.mes ? " a partir de " + t.mes.split("-").reverse().join("/") : "") + ")" : null; }).filter(Boolean).join(" · ")}</p>}
      <p>Introducer: {d.introducer ? `${d.introducer.nome} — ${d.introducer.repasses.map((r: any) => `${r.perc}% ${PROD[r.produto] ?? r.produto}`).join(", ")}` : "não"}</p>
    </div>
  );
}
