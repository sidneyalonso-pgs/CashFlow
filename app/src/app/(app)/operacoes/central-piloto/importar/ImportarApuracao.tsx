"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import { importarApuracoes, previaApuracoes, type LinhaImportada, type PreviaLinha } from "../actions";

const norm = (s: unknown) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

type Campo = "data" | "data_apuracao" | "fee_pix" | "fee_ted" | "fee_tef" | "fee_onboarding" | "rem_spi" | "rem_ccme";

/** Descobre a coluna de cada campo pelo título: aceita os nomes do Metabase e da planilha da Cabine. */
function campoDoTitulo(t: string): Campo | null {
  const h = norm(t);
  if (!h) return null;
  if (/ccme/.test(h)) return "rem_ccme";
  if (/spi|conta pi|remuneracao.*\bpi\b/.test(h)) return "rem_spi";
  if (/tef/.test(h)) return "fee_tef";
  if (/\bted\b/.test(h)) return "fee_ted";
  if (/onboard/.test(h)) return "fee_onboarding";
  if (/pix/.test(h)) return "fee_pix";
  if (/apura|caixa/.test(h)) return "data_apuracao";
  if (/refer|^data/.test(h)) return "data";
  return null;
}

function numero(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v).replace(/[R$\s]/g, "");
  if (!s || s === "-") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function dataISO(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) {
    const d = new Date(v.getTime() + 12 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }
  if (typeof v === "number" && v > 20000 && v < 80000) {
    return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

function lerGrade(grade: unknown[][]): { linhas: LinhaImportada[]; aviso: string | null } {
  const iTitulo = grade.findIndex((r) => r.filter((c) => campoDoTitulo(String(c ?? ""))).length >= 2);
  if (iTitulo < 0) return { linhas: [], aviso: "Não achei os títulos das colunas. Use por exemplo: Referência, Apuração, Fee Pix, Fee TED, Fee TEF, Fee Onboarding, SPI, CCME." };
  const col = new Map<Campo, number>();
  grade[iTitulo].forEach((c, i) => {
    const campo = campoDoTitulo(String(c ?? ""));
    if (campo && !col.has(campo)) col.set(campo, i);
  });
  if (!col.has("data")) return { linhas: [], aviso: "Falta a coluna de data de referência (título com 'Data' ou 'Referência')." };
  const linhas: LinhaImportada[] = [];
  for (const r of grade.slice(iTitulo + 1)) {
    const data = dataISO(r[col.get("data")!]);
    if (!data) continue;
    const l: LinhaImportada = { data };
    if (col.has("data_apuracao")) l.data_apuracao = dataISO(r[col.get("data_apuracao")!]);
    let temValor = false;
    for (const k of ["fee_pix", "fee_ted", "fee_tef", "fee_onboarding", "rem_spi", "rem_ccme"] as const) {
      if (col.has(k)) {
        l[k] = numero(r[col.get(k)!]);
        if (l[k] !== null) temValor = true;
      }
    }
    // linha só com data (dias futuros da planilha, por exemplo) não traz informação
    if (temValor) linhas.push(l);
  }
  return { linhas, aviso: null };
}

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (iso: string) => iso.split("-").reverse().join("/");
const STATUS: Record<PreviaLinha["status"], { rotulo: string; cls: string }> = {
  novo: { rotulo: "Novo", cls: "bg-green-50 text-green-700" },
  alterado: { rotulo: "Altera", cls: "bg-amber-50 text-amber-700" },
  igual: { rotulo: "Igual (ignora)", cls: "bg-ps-bg-2 text-ps-muted" },
  erro: { rotulo: "Erro", cls: "bg-red-50 text-red-700" },
};

export function ImportarApuracao({
  companyId,
  bankAccounts,
  bancoPadraoId,
}: {
  companyId: string;
  bankAccounts: Array<{ id: string; nome: string }>;
  bancoPadraoId: string | null;
}) {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [bancoId, setBancoId] = useState(bancoPadraoId ?? bankAccounts[0]?.id ?? "");
  const [linhas, setLinhas] = useState<LinhaImportada[]>([]);
  const [previa, setPrevia] = useState<PreviaLinha[]>([]);
  const [msg, setMsg] = useState<{ tipo: "erro" | "ok"; texto: string } | null>(null);
  const [pend, start] = useTransition();
  // a planilha da Cabine tem o ano todo: por padrão só olha os últimos 30 dias de referência
  const [desde, setDesde] = useState(() => new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));

  function gerarPrevia(grade: unknown[][]) {
    setMsg(null);
    const lido = lerGrade(grade);
    const aviso = lido.aviso;
    const l = lido.linhas.filter((x) => x.data >= desde);
    if (aviso) {
      setLinhas([]);
      setPrevia([]);
      setMsg({ tipo: "erro", texto: aviso });
      return;
    }
    start(async () => {
      const r = await previaApuracoes(companyId, l);
      if (r.error) {
        setMsg({ tipo: "erro", texto: r.error });
        setLinhas([]);
        setPrevia([]);
      } else {
        setLinhas(l);
        setPrevia(r.previa);
      }
    });
  }

  function aoColar() {
    const wb = XLSX.read(texto, { type: "string", raw: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    gerarPrevia(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: "" }) as unknown[][]);
  }

  async function aoEscolherArquivo(f: File | undefined) {
    if (!f) return;
    const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
    // prefere a aba da Cabine; senão, a primeira
    const nome = wb.SheetNames.find((n) => /ccme/i.test(n)) ?? wb.SheetNames[0];
    gerarPrevia(XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: "" }) as unknown[][]);
  }

  function confirmar() {
    start(async () => {
      const r = await importarApuracoes(companyId, bancoId, linhas);
      if (r.error) return setMsg({ tipo: "erro", texto: r.error });
      const partes = [`${r.gravados} dia(s) gravado(s)`, `${r.ignorados} igual(is) ignorado(s)`];
      if (r.erros.length) partes.push(`${r.erros.length} com erro: ${r.erros.slice(0, 3).join("; ")}`);
      setMsg({ tipo: r.erros.length ? "erro" : "ok", texto: partes.join(" · ") + ". A projeção foi refeita." });
      setPrevia([]);
      setLinhas([]);
      setTexto("");
      router.refresh();
    });
  }

  const aGravar = previa.filter((p) => p.status === "novo" || p.status === "alterado").length;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-4 space-y-3">
        <p className="text-sm text-ps-ink">
          Cole as linhas (com os títulos) copiadas do Metabase ou da planilha da Cabine, ou envie o arquivo. Colunas aceitas:{" "}
          <strong>Referência</strong> (ou Data), <strong>Apuração</strong> (opcional: sem ela usa o próximo dia útil), Fee Pix, Fee TED, Fee TEF, Fee Onboarding, SPI e CCME.
          Coluna ou célula vazia <strong>mantém</strong> o que já está lançado; reenviar o mesmo arquivo não duplica nada.
        </p>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={6}
          placeholder={"Referência\tFee Pix\tFee TED\tSPI\tCCME\n15/12/2026\t1.500.000,00\t50,00\t900,00\t160.000,00"}
          className="w-full rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm font-mono"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={pend || !texto.trim()} onClick={aoColar} className="bg-ps-navy text-white text-sm font-medium rounded-full px-4 py-2 disabled:opacity-50">
            Ver prévia do texto colado
          </button>
          <label className="text-sm text-ps-muted">
            ou arquivo:{" "}
            <input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => aoEscolherArquivo(e.target.files?.[0])} className="text-sm" />
          </label>
          <label className="text-sm text-ps-muted">
            Referência a partir de:{" "}
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="rounded-ps-sm border border-ps-navy/15 px-2 py-1.5 text-sm bg-white" />
          </label>
          <label className="text-sm text-ps-muted ml-auto">
            Banco de recebimento:{" "}
            <select value={bancoId} onChange={(e) => setBancoId(e.target.value)} className="rounded-ps-sm border border-ps-navy/15 px-2 py-1.5 text-sm bg-white">
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nome}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {msg && <p className={`text-sm ${msg.tipo === "erro" ? "text-red-600" : "text-green-700"}`}>{msg.texto}</p>}

      {previa.length > 0 && (
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-hidden">
          <div className="px-4 py-3 border-b border-ps-navy/5 flex items-center justify-between gap-3 flex-wrap">
            <p className="text-sm text-ps-ink">
              {previa.length} dia(s) no arquivo · <strong>{aGravar}</strong> a gravar · {previa.filter((p) => p.status === "igual").length} iguais ·{" "}
              {previa.filter((p) => p.status === "erro").length} com erro
            </p>
            <button type="button" disabled={pend || aGravar === 0 || !bancoId} onClick={confirmar} className="bg-ps-green text-ps-navy-900 font-semibold rounded-full px-4 py-2 text-sm disabled:opacity-50">
              {pend ? "Gravando..." : `Confirmar ${aGravar} dia(s)`}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide">
                <tr>
                  <th className="text-left px-4 py-3">Referência</th>
                  <th className="text-left px-4 py-3">Apuração (caixa)</th>
                  <th className="text-left px-4 py-3">Situação</th>
                  <th className="text-left px-4 py-3">O que muda</th>
                </tr>
              </thead>
              <tbody>
                {previa.map((p) => (
                  <tr key={p.data} className="border-t border-ps-navy/5 align-top">
                    <td className="px-4 py-3 tabular-nums">{dataBR(p.data)}</td>
                    <td className="px-4 py-3 tabular-nums">{p.data_apuracao ? dataBR(p.data_apuracao) : "—"}</td>
                    <td className="px-4 py-3">
                      <span className={`text-xs font-medium rounded px-2 py-0.5 ${STATUS[p.status].cls}`}>{STATUS[p.status].rotulo}</span>
                      {p.mensagem && <span className="ml-2 text-xs text-red-600">{p.mensagem}</span>}
                    </td>
                    <td className="px-4 py-3 text-xs text-ps-muted">
                      {p.mudancas.map((m) => (m.campo === "Apuração" ? "Apuração muda" : `${m.campo}: ${brl(m.antes)} → ${brl(m.depois)}`)).join(" · ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
