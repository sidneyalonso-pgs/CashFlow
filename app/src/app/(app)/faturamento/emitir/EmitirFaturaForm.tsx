"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { emitirFatura, atualizaCdiSaldos } from "../actions";
import { calculaRemuneracaoSaldos, diasUteis, ehDiaUtil } from "@/lib/calculations/remuneracaoSaldos";

type Client = {
  id: string; razao: string; cnpj?: string | null; num_conta?: string | null; modelo: string;
  in_tipo: string; in_val: number; out_tipo: string; out_val: number;
  rep_in: number; rep_out: number; faixas_mens: any;
};
type Company = { id: string; legal_name: string; trade_name: string | null };
type Subconta = {
  id: string; client_id: string; razao: string; cnpj?: string; num_conta?: string;
  in_tipo: string; in_val: number; out_tipo: string; out_val: number;
  rep_in: number; rep_out: number; status?: string;
};
type RowState = {
  qtdIn: number; volIn: number; qtdOut: number; volOut: number;
  repIn: number; repOut: number;
  repPercIn: number; repPercOut: number;
  feeInOverride: number | null; feeOutOverride: number | null;
};

function fmt(n: number) {
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function roundUp2(n: number) { return Math.ceil(n * 100) / 100; }

function calcSubFee(sub: Subconta, row: RowState) {
  const feeIn = row.feeInOverride != null ? row.feeInOverride : (sub.in_tipo === "fixo" ? row.qtdIn * sub.in_val : roundUp2(row.volIn * (sub.in_val / 100)));
  const feeOut = row.feeOutOverride != null ? row.feeOutOverride : (sub.out_tipo === "fixo" ? row.qtdOut * sub.out_val : roundUp2(row.volOut * (sub.out_val / 100)));
  // For perc subcontas, repasse is calculated from the % field; for fixo, it's a fixed R$ amount
  const repIn = sub.in_tipo === "perc" ? (sub.in_val > 0 ? feeIn * (row.repPercIn / sub.in_val) : 0) : row.qtdIn * row.repIn;
  const repOut = sub.out_tipo === "perc" ? (sub.out_val > 0 ? feeOut * (row.repPercOut / sub.out_val) : 0) : row.qtdOut * row.repOut;
  return { feeIn, feeOut, repIn, repOut };
}

function calcMensalidade(faixas: any[], numContas: number): { faixa: string; val: number } {
  if (!faixas || !faixas.length) return { faixa: "—", val: 0 };
  const sorted = [...faixas].sort((a, b) => a.ate - b.ate);
  for (const f of sorted) {
    if (numContas <= f.ate) return { faixa: `Até ${f.ate} contas`, val: f.val };
  }
  return { faixa: `Acima de ${sorted[sorted.length - 1]?.ate} contas`, val: sorted[sorted.length - 1]?.val ?? 0 };
}

const defaultRow: RowState = { qtdIn: 0, volIn: 0, qtdOut: 0, volOut: 0, repIn: 0, repOut: 0, repPercIn: 0, repPercOut: 0, feeInOverride: null, feeOutOverride: null };

export function EmitirFaturaForm({
  clients, companies, subcontaCounts, subcontasMap, subcontasAtivas,
}: {
  clients: Client[]; companies: Company[];
  subcontaCounts: Record<string, number>;
  subcontasAtivas: Record<string, number>;
  subcontasMap: Record<string, Subconta[]>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [clientId, setClientId] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [competencia, setCompetencia] = useState(() => new Date().toISOString().slice(0, 7));
  const [inicio, setInicio] = useState("");
  const [fim, setFim] = useState("");
  const [qtdIn, setQtdIn] = useState(0);
  const [qtdOut, setQtdOut] = useState(0);
  const [volumeIn, setVolumeIn] = useState(0);
  const [volumeOut, setVolumeOut] = useState(0);
  const [feeInOverride, setFeeInOverride] = useState<number | null>(null);
  const [feeOutOverride, setFeeOutOverride] = useState<number | null>(null);
  const [repInOverride, setRepInOverride] = useState<number | null>(null);
  const [repOutOverride, setRepOutOverride] = useState<number | null>(null);
  const [numContas, setNumContas] = useState(0);
  // desconto em % ou em R$: vale o último campo editado, o outro é calculado a partir dele
  const [descontoPercIn, setDescontoPercIn] = useState(0);
  const [descontoValIn, setDescontoValIn] = useState(0);
  const [descontoModo, setDescontoModo] = useState<"perc" | "val">("perc");
  const [dataVencimento, setDataVencimento] = useState("");
  const [dataRepasse, setDataRepasse] = useState("");
  const [obs, setObs] = useState("");
  const [rows, setRows] = useState<Record<string, RowState>>({});
  // Bets-specific state
  const [bQtdPixIn, setBQtdPixIn] = useState(0);
  const [bQtdOpenBank, setBQtdOpenBank] = useState(0);
  const [bQtdBankTransfer, setBQtdBankTransfer] = useState(0);
  const [bQtdPixOut, setBQtdPixOut] = useState(0);
  const [bQtdNegadas, setBQtdNegadas] = useState(0);
  const [bQtdRefund, setBQtdRefund] = useState(0);
  const [bRemessaPerc, setBRemessaPerc] = useState(0);
  const [fpFeeManual, setFpFee] = useState(0);
  const [fpRows, setFpRows] = useState<Record<string, { fee: number; qtd: number }>>({});
  const [fpPerc, setFpPerc] = useState<number | null>(null);
  // % de repasse próprio de uma conta (sobrepõe o % do cliente); vazio = usa o cadastro da conta ou o % geral
  const [fpPercConta, setFpPercConta] = useState<Record<string, number | null>>({});
  const [fpQtdManual, setFpQtd] = useState(0);
  // Combo de contas (EVNO): master + subcontas + PIX/TED
  const [cSubPj, setCSubPj] = useState(0);
  const [cPaPf, setCPaPf] = useState(0);
  const [cSubAtivas, setCSubAtivas] = useState(0);
  // Remuneração de saldos: CDI diário (% ao dia, o mesmo no período todo) e saldo de fim de dia por dia útil
  const [sCdi, setSCdi] = useState(0);
  const [sSaldos, setSSaldos] = useState<Record<string, number>>({});
  const [sSaldoUnico, setSSaldoUnico] = useState(0);
  // Repasse informado à mão (mensal + anual): quando preenchido, substitui a parte do cliente calculada pelo CDI
  const [sRepMensal, setSRepMensal] = useState(0);
  const [sRepAnual, setSRepAnual] = useState(0);
  const [sAviso, setSAviso] = useState<string | null>(null);
  const [cPixIn, setCPixIn] = useState(0);
  // Fee Pix já cobrado em outra fatura: não soma no total do cliente, mas continua na base do repasse ao parceiro
  const [pixJaCobrado, setPixJaCobrado] = useState(false);
  // Combo por conta: PIX de cada conta e, por conta, se o Fee Pix já foi cobrado (some do total do cliente, fica no repasse)
  const [cContas, setCContas] = useState<Record<string, { pixIn: number; pixOut: number; jaCobrado: boolean }>>({});
  const [cPixOut, setCPixOut] = useState(0);
  const [cTedIn, setCTedIn] = useState(0);
  const [cTedOut, setCTedOut] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const client = clients.find(c => c.id === clientId);
  const isCombo = client?.modelo === "combo";
  // Fee informado + % de divisão: informamos o fee do período e o % que vai para o parceiro
  const isFeePerc = client?.modelo === "fee_perc";
  const isSaldos = client?.modelo === "saldos";
  const sCfg = (isSaldos && client?.faixas_mens && !Array.isArray(client.faixas_mens) ? client.faixas_mens : {}) as any;
  const sPerc = Number(sCfg.perc_repasse ?? 50);
  const sPercCdi = Number(sCfg.perc_cdi ?? 100);
  const sDias = isSaldos ? diasUteis(inicio, fim) : [];
  const sRes = isSaldos ? calculaRemuneracaoSaldos(sDias.map(d => ({ data: d, saldo: sSaldos[d] ?? 0 })), sCdi, sPercCdi, sPerc) : null;
  const sSemSaldo = sDias.filter(d => !(sSaldos[d] > 0));
  const feePercPadrao = Number((client?.faixas_mens as any)?.perc_repasse ?? 0);
  const fpPercEfetivo = fpPerc ?? feePercPadrao;
  // custo por transação (opcional): sai do fee antes da divisão e fica com a PagSmile
  // com contas cadastradas, fee e quantidade são informados conta a conta e somados
  const fpContas = isFeePerc ? (subcontasMap[clientId] ?? []).filter(s => s.status !== "inativa") : [];
  const fpPorConta = fpContas.length > 0;
  const fpFee = fpPorConta ? Math.round(fpContas.reduce((s, c) => s + (fpRows[c.id]?.fee ?? 0), 0) * 100) / 100 : fpFeeManual;
  const fpQtd = fpPorConta ? fpContas.reduce((s, c) => s + (fpRows[c.id]?.qtd ?? 0), 0) : fpQtdManual;
  const fpCustoTx = Number((client?.faixas_mens as any)?.custo_tx ?? 0);
  const fpCusto = Math.round(fpQtd * fpCustoTx * 100) / 100;
  const fpBase = Math.round((fpFee - fpCusto) * 100) / 100;
  const percCadastroContas = ((client?.faixas_mens as any)?.perc_contas ?? {}) as Record<string, number>;
  const percDaConta = (id: string) => fpPercConta[id] ?? percCadastroContas[id] ?? fpPercEfetivo;
  // com contas: cada uma divide (fee − custo da conta) pelo seu próprio %
  const fpRepasse = fpPorConta
    ? Math.round(fpContas.reduce((s, c) => s + (((fpRows[c.id]?.fee ?? 0) - (fpRows[c.id]?.qtd ?? 0) * fpCustoTx) * percDaConta(c.id)) / 100, 0) * 100) / 100
    : Math.round(fpBase * fpPercEfetivo) / 100;
  const cfg = (isCombo && client?.faixas_mens && !Array.isArray(client.faixas_mens) ? client.faixas_mens : {}) as any;
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const sRepManual = isSaldos && (sRepMensal > 0 || sRepAnual > 0);
  const sCliente = sRes ? (sRepManual ? round2(sRepMensal + sRepAnual) : sRes.cliente) : 0;
  const sPagsmile = sRes ? (sRepManual ? round2(sRes.bruta - sCliente) : sRes.pagsmile) : 0;
  const contasCombo = isCombo ? (subcontasMap[clientId] ?? []).filter(s => s.status === "ativa") : [];
  const comboPorConta = contasCombo.length > 0;
  const cc = (id: string) => cContas[id] ?? { pixIn: 0, pixOut: 0, jaCobrado: false };
  const pixInTot = comboPorConta ? contasCombo.reduce((t, c) => t + cc(c.id).pixIn, 0) : cPixIn;
  const pixOutTot = comboPorConta ? contasCombo.reduce((t, c) => t + cc(c.id).pixOut, 0) : cPixOut;
  const pixInCob = comboPorConta ? contasCombo.reduce((t, c) => t + (cc(c.id).jaCobrado ? 0 : cc(c.id).pixIn), 0) : pixJaCobrado ? 0 : cPixIn;
  const pixOutCob = comboPorConta ? contasCombo.reduce((t, c) => t + (cc(c.id).jaCobrado ? 0 : cc(c.id).pixOut), 0) : pixJaCobrado ? 0 : cPixOut;
  const comboItens = isCombo ? [
    { descricao: "Manutenção da conta Master (mensal)", qtd: 1, valUnit: Number(cfg.master ?? 0) },
    { descricao: "Criação de subconta PJ", qtd: cSubPj, valUnit: Number(cfg.sub_pj ?? 0) },
    { descricao: "Manutenção de subconta", qtd: cSubAtivas, valUnit: Number(cfg.manut_sub ?? 0) },
    { descricao: "Criação de conta PA – PF", qtd: cPaPf, valUnit: Number(cfg.conta_pa_pf ?? 0) },
    { descricao: "PIX IN", qtd: pixInTot, qtdCob: pixInCob, valUnit: Number(cfg.pix_in ?? cfg.pix ?? 0) },
    { descricao: "PIX OUT", qtd: pixOutTot, qtdCob: pixOutCob, valUnit: Number(cfg.pix_out ?? cfg.pix ?? 0) },
    { descricao: "TED IN", qtd: cTedIn, valUnit: Number(cfg.ted ?? 0) },
    { descricao: "TED OUT", qtd: cTedOut, valUnit: Number(cfg.ted ?? 0) },
  ].map(({ qtdCob, ...i }: { descricao: string; qtd: number; qtdCob?: number; valUnit: number }) => ({ ...i, qtdCobrada: qtdCob ?? i.qtd, total: round2(i.qtd * i.valUnit), totalCobrado: round2((qtdCob ?? i.qtd) * i.valUnit) })) : [];
  // o cliente paga só o que ainda não foi cobrado; a base do repasse (abaixo) usa o total de todas as contas
  const comboBruto = round2(comboItens.reduce((s, i) => s + i.totalCobrado, 0));
  // o repasse incide só sobre as tarifas transacionais (PIX e TED), não sobre mensalidade nem criação/manutenção de contas
  const comboBaseRepasse = round2(comboItens.filter(i => /^(PIX|TED)\b/.test(i.descricao)).reduce((s, i) => s + i.total, 0));
  const comboRepasse = round2(comboBaseRepasse * (Number(cfg.repasse_perc ?? 0) / 100));
  // a mensalidade vence todo dia X (padrão 10) do mês seguinte à competência; a fatura é emitida no começo do mês
  const vencPadrao = (() => {
    if (!isCombo || !/^\d{4}-\d{2}$/.test(competencia)) return "";
    const [a, m] = competencia.split("-").map(Number);
    const dia = String(cfg.dia_venc ?? 10).padStart(2, "0");
    const prox = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
    return `${prox}-${dia}`;
  })();
  const clientSubcontas: Subconta[] = subcontasMap[clientId] ?? [];
  const hasSubcontas = clientSubcontas.length > 0 && client?.modelo === "transacao";
  const isBets = ["bet", "bets"].includes(client?.modelo ?? "");
  const faixas = client?.faixas_mens ? (Array.isArray(client.faixas_mens) ? client.faixas_mens : []) : [];

  function handleClientChange(id: string) {
    setClientId(id);
    setFeeInOverride(null);
    setFeeOutOverride(null);
    setRepInOverride(null);
    setRepOutOverride(null);
    const c = clients.find(x => x.id === id);
    if (c?.modelo === "mensalidade") setNumContas(subcontaCounts[id] ?? 0);
    if (c?.modelo === "combo") setCSubAtivas(subcontasAtivas[id] ?? 0);
    if (c?.modelo === "saldos") {
      setSCdi(Number((c.faixas_mens as any)?.cdi_diario ?? 0));
      setSSaldos({});
      setSRepMensal(0);
      setSRepAnual(0);
      setSAviso(null);
    }
    setFpPerc(null);
    // init subconta rows
    const subs = subcontasMap[id] ?? [];
    const newRows: Record<string, RowState> = {};
    for (const s of subs) newRows[s.id] = {
      ...defaultRow,
      repIn: s.in_tipo === "fixo" ? s.rep_in : 0,
      repOut: s.out_tipo === "fixo" ? s.rep_out : 0,
      repPercIn: s.in_tipo === "perc" ? s.rep_in : 0,
      repPercOut: s.out_tipo === "perc" ? s.rep_out : 0,
    };
    setRows(newRows);
  }

  // Planilha de saldos: usa o cabeçalho (Data/Date, Saldo/Closing, Conta/Account, Nome/Name) quando existe.
  // Se a planilha traz várias contas, só entram as linhas do cliente (pelo nome ou pelo número da conta).
  // Só entram dias úteis dentro do período; fim de semana, feriado e datas fora do período são ignorados.
  async function importaSaldos(file: File) {
    setSAviso(null);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const linhas = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null });
      const aData = (v: any): string | null => {
        if (typeof v === "number" && Number.isInteger(v) && v > 40000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
        const t = String(v ?? "").trim();
        let m = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
        if (m) return `${m[3]}-${m[2]}-${m[1]}`;
        m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
        return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
      };
      const aNum = (v: any): number | null => {
        if (typeof v === "number") return v;
        const t = String(v ?? "").replace(/R\$|\s/g, "");
        if (!/^-?[\d.,]+$/.test(t)) return null;
        const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
        return Number.isFinite(n) ? n : null;
      };
      const norm = (t: any) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const digitos = (t: any) => String(t ?? "").replace(/\D/g, "");
      const cab = (linhas[0] ?? []).map(norm);
      const col = (re: RegExp) => cab.findIndex(c => re.test(c));
      const cData = col(/^(data|date)/), cSaldo = col(/(saldo|closing|balance)/), cConta = col(/(conta|account)/), cNome = col(/(nome|name|razao)/);
      const temCab = cData >= 0 && cSaldo >= 0;
      const nomeCli = norm(client?.razao), contaCli = digitos(client?.num_conta);
      const doCliente = (l: any[]) => {
        if (!temCab || (cConta < 0 && cNome < 0)) return true;
        if (cNome >= 0 && nomeCli && norm(l[cNome]) === nomeCli) return true;
        const conta = cConta >= 0 ? digitos(l[cConta]) : "";
        return !!conta && !!contaCli && (contaCli === conta || contaCli.startsWith(conta) || conta.startsWith(contaCli));
      };
      const novos: Record<string, number> = {};
      let fora = 0, naoUteis = 0, lidos = 0, deOutros = 0;
      for (const l of linhas.slice(temCab ? 1 : 0)) {
        const data = temCab ? aData(l[cData]) : (() => { const i = l.findIndex(c => aData(c) !== null); return i < 0 ? null : aData(l[i]); })();
        if (!data) continue;
        const saldo = temCab ? aNum(l[cSaldo]) : (() => { const i = l.findIndex(c => aData(c) !== null); return l.slice(i + 1).map(aNum).find(n => n !== null) ?? null; })();
        if (saldo == null) continue;
        if (!doCliente(l)) { deOutros++; continue; }
        lidos++;
        if ((inicio && data < inicio) || (fim && data > fim)) { fora++; continue; }
        if (!ehDiaUtil(data)) { naoUteis++; continue; }
        novos[data] = saldo;
      }
      if (temCab && lidos === 0 && deOutros > 0) {
        setSAviso(`Nenhuma linha do cliente na planilha (${deOutros} de outras contas ignoradas). Confira se o nome ou a conta do cliente no cadastro bate com o da planilha.`);
        return;
      }
      setSSaldos(prev => ({ ...prev, ...novos }));
      setSAviso(`${lidos} linha(s) do cliente lidas, ${Object.keys(novos).length} saldo(s) de dia útil aplicados${naoUteis ? `, ${naoUteis} em fim de semana/feriado ignorado(s)` : ""}${fora ? `, ${fora} fora do período ignorado(s)` : ""}${deOutros ? `, ${deOutros} de outras contas ignorada(s)` : ""}.`);
    } catch {
      setSAviso("Não consegui ler a planilha. Use colunas de data e saldo (xlsx ou csv).");
    }
  }

  function updateRow(subId: string, field: keyof RowState, val: number) {
    setRows(prev => ({ ...prev, [subId]: { ...(prev[subId] ?? defaultRow), [field]: val } }));
  }

  // Aggregate totals from subconta rows
  let aggFeeIn = 0, aggFeeOut = 0, aggQtdIn = 0, aggQtdOut = 0, aggRepIn = 0, aggRepOut = 0;
  if (hasSubcontas) {
    for (const sub of clientSubcontas) {
      const row = rows[sub.id] ?? defaultRow;
      const { feeIn, feeOut, repIn, repOut } = calcSubFee(sub, row);
      aggFeeIn += feeIn;
      aggFeeOut += feeOut;
      aggQtdIn += sub.in_tipo === "fixo" ? row.qtdIn : 0;
      aggQtdOut += sub.out_tipo === "fixo" ? row.qtdOut : 0;
      aggRepIn += repIn;
      aggRepOut += repOut;
    }
  }

  const simpleTransacao = client?.modelo === "transacao" && !hasSubcontas;
  const feeIn = hasSubcontas ? aggFeeIn : isBets ? bQtdPixIn * (client?.in_val ?? 0) : simpleTransacao && feeInOverride != null ? feeInOverride : (client ? (client.in_tipo === "fixo" ? qtdIn * client.in_val : volumeIn * (client.in_val / 100)) : 0);
  const feeOut = hasSubcontas ? aggFeeOut : isBets ? bQtdPixOut * (client?.out_val ?? 0) : simpleTransacao && feeOutOverride != null ? feeOutOverride : (client ? (client.out_tipo === "fixo" ? qtdOut * client.out_val : volumeOut * (client.out_val / 100)) : 0);
  const repasseIn = hasSubcontas ? aggRepIn : simpleTransacao && repInOverride != null ? repInOverride : (client ? (client.in_tipo === "perc" ? volumeIn * (client.rep_in / 100) : qtdIn * client.rep_in) : 0);
  const repasseOut = hasSubcontas ? aggRepOut : simpleTransacao && repOutOverride != null ? repOutOverride : (client ? (client.out_tipo === "perc" ? volumeOut * (client.rep_out / 100) : qtdOut * client.rep_out) : 0);

  // Bets-specific totals
  const bFeeNegadas = bQtdNegadas * 0.10;
  const bFeeRefund = bQtdRefund * 5.00;
  const bSubtotalRec = feeIn; // PIX IN + OpenBank (OpenBank = 0)
  const bSubtotalPag = feeOut; // Bank Transfer (0) + PIX OUT
  const bTotalOutras = bFeeNegadas + bFeeRefund;
  const bTotal = bSubtotalRec + bSubtotalPag + bTotalOutras;

  const mens = client?.modelo === "mensalidade" ? calcMensalidade(faixas, numContas) : null;
  const totalFaturado = isSaldos ? (sRes?.bruta ?? 0) : isFeePerc ? fpFee : isCombo ? comboBruto : client?.modelo === "mensalidade" ? (mens?.val ?? 0) : isBets ? bTotal : feeIn + feeOut;
  // base do desconto: o valor cobrado do cliente (no combo, o total da fatura; em fee % não há desconto)
  const baseDesconto = isFeePerc || isSaldos ? 0 : isCombo ? comboBruto : totalFaturado;
  const descontoVal = isFeePerc || isSaldos ? 0 : descontoModo === "perc" ? round2(baseDesconto * (descontoPercIn / 100)) : round2(Math.min(Math.max(descontoValIn, 0), baseDesconto));
  const descontoPerc = isFeePerc || isSaldos ? 0 : descontoModo === "perc" ? descontoPercIn : baseDesconto > 0 ? round2((descontoVal / baseDesconto) * 100) : 0;
  const totalRepasse = isSaldos ? sCliente : isFeePerc ? fpRepasse : isCombo ? comboRepasse : (client?.modelo === "mensalidade" || isBets) ? 0 : repasseIn + repasseOut;
  // total = receita liquida da PagSmile (fee), descontando o repasse que sera devolvido ao cliente.
  // No combo o cliente paga o valor cheio e o repasse ao parceiro sai à parte, então total = valor da fatura.
  const total = isSaldos ? sPagsmile : isCombo ? round2(comboBruto - descontoVal) : totalFaturado - descontoVal - totalRepasse;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!clientId || !companyId || !competencia) { setError("Selecione o merchant, empresa e competência."); return; }
    if (isSaldos) {
      if (!inicio || !fim || inicio > fim) { setError("Informe o período (início e fim)."); return; }
      if (!(sCdi > 0)) { setError("Informe o CDI diário do período."); return; }
      if (sSemSaldo.length > 0) { setError(`Faltam saldos em ${sSemSaldo.length} dia(s) útil(eis): ${sSemSaldo.slice(0, 5).map(d => d.split("-").reverse().join("/")).join(", ")}${sSemSaldo.length > 5 ? "…" : ""}`); return; }
    }
    if (total <= 0 && totalRepasse <= 0) { setError("Valor calculado zerado. Verifique as quantidades."); return; }
    setError(null);

    // Build subcontas_detalhe for per-subconta breakdown
    const betsDetalhe = isBets ? {
      qi: bQtdPixIn, qob: bQtdOpenBank, qbt: bQtdBankTransfer, qo: bQtdPixOut,
      qneg: bQtdNegadas, qr: bQtdRefund,
      tPixIn: feeIn, tOpenBank: 0, tBankTransfer: 0, tPixOut: feeOut,
      tNegadas: bFeeNegadas, tRefund: bFeeRefund, tRemessa: 0,
      val_pix_in: client?.in_val ?? 0, val_pix_out: client?.out_val ?? 0,
      val_open_bank: 0, val_bank_transfer: 0, val_negadas: 0.10, val_refund: 5.00,
      val_remessa_perc: bRemessaPerc,
      subtotal: total,
      dadosBanc: "Banco Inter | Ag. 1 | CC 35635543-8 | CNPJ: 37.753.531/0001-65 | PIX: Pagsmile Instituição de Pagamento LTDA",
      vencimento: dataVencimento || null,
    } : undefined;

    const subcontasDetalhe = hasSubcontas ? {
      subcontas: clientSubcontas
        .filter(sub => {
          const row = rows[sub.id] ?? defaultRow;
          return row.qtdIn > 0 || row.qtdOut > 0 || row.volIn > 0 || row.volOut > 0 ||
            row.feeInOverride != null || row.feeOutOverride != null;
        })
        .map(sub => {
          const row = rows[sub.id] ?? defaultRow;
          const { feeIn: sfi, feeOut: sfo, repIn: sRepIn, repOut: sRepOut } = calcSubFee(sub, row);
          return {
            id: sub.id, razao: sub.razao, cnpj: sub.cnpj, num_conta: sub.num_conta,
            qtdIn: sub.in_tipo === "fixo" ? row.qtdIn : 0,
            qtdOut: sub.out_tipo === "fixo" ? row.qtdOut : 0,
            volIn: sub.in_tipo === "perc" ? row.volIn : 0,
            volOut: sub.out_tipo === "perc" ? row.volOut : 0,
            valIn: sub.in_val, valOut: sub.out_val,
            feeIn: sfi, feeOut: sfo,
            repasse: sRepIn + sRepOut,
          };
        }),
    } : undefined;

    const comboDetalhe = isCombo ? {
      itens: comboItens.filter(i => i.qtd > 0).map(({ qtdCobrada, totalCobrado, ...i }) =>
        totalCobrado === i.total ? i : { ...i, ja_cobrado: qtdCobrada === 0, qtd_cobrada: qtdCobrada, total_cobrado: totalCobrado }),
      ...(comboPorConta ? { contas_pix: contasCombo.map(c => ({ razao: c.razao, num_conta: c.num_conta, pix_in: cc(c.id).pixIn, pix_out: cc(c.id).pixOut, ja_cobrado: cc(c.id).jaCobrado })).filter(c => c.pix_in > 0 || c.pix_out > 0) } : {}),
      repasse_perc: Number(cfg.repasse_perc ?? 0),
      base_repasse: comboBaseRepasse,
      parceiro: cfg.parceiro ?? null,
      subcontas: clientSubcontas
        .filter(s => (s as any).status === "ativa")
        .map(s => ({ razao: s.razao, cnpj: s.cnpj, num_conta: s.num_conta })),
    } : undefined;
    const venc = dataVencimento || vencPadrao;

    startTransition(async () => {
      const res = await emitirFatura({
        client_id: clientId, company_id: companyId, competencia,
        inicio: inicio || undefined, fim: fim || undefined,
        modelo: client?.modelo ?? "transacao",
        qtd_in: isCombo ? cPixIn + cTedIn : hasSubcontas ? aggQtdIn : qtdIn,
        qtd_out: isCombo ? cPixOut + cTedOut : hasSubcontas ? aggQtdOut : qtdOut,
        fee_in: isSaldos ? totalFaturado : isFeePerc ? fpFee : isCombo ? comboBruto : feeIn, fee_out: isCombo || isFeePerc || isSaldos ? 0 : feeOut,
        repasse_in: isSaldos ? totalRepasse : isFeePerc ? fpRepasse : isCombo ? comboRepasse : repasseIn, repasse_out: isCombo || isFeePerc || isSaldos ? 0 : repasseOut,
        num_contas: numContas, faixa_mens: mens?.faixa,
        total_faturado: totalFaturado, desconto_perc: descontoPerc, desconto_val: descontoVal,
        total_repasse: totalRepasse, total,
        obs: obs || undefined, data_vencimento: venc || undefined, data_repasse: dataRepasse || undefined,
        subcontas_detalhe: isSaldos && sRes ? { saldos: { cdi: sCdi, perc_cdi: sPercCdi, perc: sPerc, saldo_atual: sRes.saldoAtual, bruta: sRes.bruta, cliente: sCliente, pagsmile: sPagsmile, ...(sRepManual ? { rep_mensal: sRepMensal, rep_anual: sRepAnual } : {}), dias: sRes.dias } } : isFeePerc ? { fee_perc: { fee: fpFee, perc: fpPercEfetivo, repasse: fpRepasse, ...(fpCustoTx > 0 ? { qtd: fpQtd, custo_tx: fpCustoTx, custo: fpCusto, base: fpBase } : {}),
          ...(fpPorConta ? { contas: fpContas.filter(c => (fpRows[c.id]?.fee ?? 0) > 0 || (fpRows[c.id]?.qtd ?? 0) > 0).map(c => ({ id: c.id, razao: c.razao, num_conta: c.num_conta, fee: fpRows[c.id]?.fee ?? 0, qtd: fpRows[c.id]?.qtd ?? 0, ...(percDaConta(c.id) !== fpPercEfetivo ? { perc: percDaConta(c.id) } : {}) })) } : {}) } } : comboDetalhe ?? betsDetalhe ?? subcontasDetalhe,
      });
      if (res.error) { setError(res.error); return; }
      setSuccess("Demonstrativo emitido! Receita e pagamento criados automaticamente.");
      setTimeout(() => router.push(`/faturamento/${res.id}`), 1200);
    });
  }

  const inputCls = "w-full rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white focus:outline-none focus:border-ps-green";
  const inputSmCls = "w-full rounded-ps-sm border border-ps-navy/15 px-2 py-1.5 text-sm bg-white focus:outline-none focus:border-ps-green tabular-nums";
  const labelCls = "block text-xs font-semibold text-ps-ink mb-1";

  return (
    <form onSubmit={handleSubmit}>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* LEFT */}
        <div className="lg:col-span-2 space-y-4">
          {error && <p className="text-sm text-red-600 bg-red-50 px-4 py-3 rounded-ps-sm">{error}</p>}
          {success && <p className="text-sm text-green-700 bg-green-50 px-4 py-3 rounded-ps-sm">{success}</p>}

          <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
            <h3 className="font-semibold text-ps-ink text-sm border-b border-ps-navy/5 pb-3">Dados da fatura</h3>
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2 md:col-span-1">
                <label className={labelCls}>Merchant *</label>
                <select value={clientId} onChange={e => handleClientChange(e.target.value)} className={inputCls} required>
                  <option value="">-- Selecione --</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.razao}</option>)}
                </select>
              </div>
              <div className="col-span-2 md:col-span-1">
                <label className={labelCls}>Empresa emissora *</label>
                <select value={companyId} onChange={e => setCompanyId(e.target.value)} className={inputCls} required>
                  <option value="">-- Selecione --</option>
                  {companies.map(c => <option key={c.id} value={c.id}>{c.trade_name || c.legal_name}</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>Competência *</label>
                <input type="month" value={competencia} onChange={e => setCompetencia(e.target.value)} className={inputCls} required />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><label className={labelCls}>Início</label><input type="date" value={inicio} onChange={e => { setInicio(e.target.value); if (e.target.value) setCompetencia(e.target.value.slice(0, 7)); }} className={inputCls} /></div>
                <div><label className={labelCls}>Fim</label><input type="date" value={fim} onChange={e => setFim(e.target.value)} className={inputCls} /></div>
              </div>
            </div>
          </div>

          {/* Per-subconta inputs (transacao with subcontas) */}
          {hasSubcontas && (
            <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-hidden">
              <div className="px-5 py-3 border-b border-ps-navy/5">
                <h3 className="font-semibold text-ps-ink text-sm">Volumes por subconta</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-ps-bg-2 text-ps-muted border-b border-ps-navy/5">
                      <th className="text-left px-4 py-2 font-semibold">Subconta</th>
                      <th className="text-center px-2 py-2 font-semibold">Qtd / Vol. IN</th>
                      <th className="text-right px-2 py-2 font-semibold text-ps-green-700">Fee IN</th>
                      <th className="text-center px-2 py-2 font-semibold">Rep. IN</th>
                      <th className="text-center px-2 py-2 font-semibold">Qtd / Vol. OUT</th>
                      <th className="text-right px-2 py-2 font-semibold text-ps-green-700">Fee OUT</th>
                      <th className="text-center px-2 py-2 font-semibold">Rep. OUT</th>
                      <th className="text-right px-3 py-2 font-semibold text-ps-ink bg-ps-navy/5">Total Fee</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientSubcontas.map((sub, i) => {
                      const row = rows[sub.id] ?? defaultRow;
                      const { feeIn: sFeeIn, feeOut: sFeeOut } = calcSubFee(sub, row);
                      return (
                        <tr key={sub.id} className={`border-b border-ps-navy/5 ${i % 2 === 1 ? "bg-ps-bg-2/40" : ""}`}>
                          <td className="px-4 py-2.5">
                            <p className="font-medium text-ps-ink leading-tight">{sub.razao}</p>
                            <p className="text-ps-muted text-[10px]">
                              {sub.cnpj ?? ""}{sub.cnpj && sub.num_conta ? " | " : ""}{sub.num_conta ? `Cta: ${sub.num_conta}` : ""}
                            </p>
                            <p className="text-[10px] text-ps-muted">
                              IN: {sub.in_tipo === "fixo" ? `R$${Number(sub.in_val).toFixed(2).replace(".",",")}` : `${sub.in_val}%`}
                              {" · "}
                              OUT: {sub.out_tipo === "fixo" ? `R$${Number(sub.out_val).toFixed(2).replace(".",",")}` : `${sub.out_val}%`}
                            </p>
                          </td>
                          {/* Qtd / Vol IN */}
                          <td className="px-2 py-2.5">
                            <input
                              type="number" min="0" step={sub.in_tipo === "perc" ? "0.01" : "1"}
                              value={sub.in_tipo === "fixo" ? row.qtdIn : row.volIn}
                              onChange={e => updateRow(sub.id, sub.in_tipo === "fixo" ? "qtdIn" : "volIn", Number(e.target.value))}
                              className={inputSmCls}
                            />
                          </td>
                          {/* Fee IN */}
                          <td className="px-2 py-2.5">
                            <div className="flex flex-col gap-0.5">
                              <input type="number" min="0" step="any"
                                value={row.feeInOverride ?? sFeeIn}
                                onChange={e => updateRow(sub.id, "feeInOverride", Number(e.target.value))}
                                className={inputSmCls + " text-ps-green-700 font-semibold"} />
                              {row.feeInOverride == null && sub.in_tipo === "perc" && <span className="text-[10px] text-ps-muted">estimado</span>}
                            </div>
                          </td>
                          {/* Rep. IN */}
                          <td className="px-2 py-2.5">
                            {sub.in_tipo === "perc" ? (
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center gap-1">
                                  <input type="number" min="0" max="100" step="any" value={row.repPercIn}
                                    onChange={e => updateRow(sub.id, "repPercIn", Number(e.target.value))}
                                    className={inputSmCls + " w-16"} />
                                  <span className="text-ps-muted text-xs font-medium">%</span>
                                </div>
                                <span className="text-[10px] text-ps-muted tabular-nums">{fmt(sub.in_val > 0 ? sFeeIn * (row.repPercIn / sub.in_val) : 0)}</span>
                              </div>
                            ) : (
                              <input type="number" min="0" step="any" value={row.repIn}
                                onChange={e => updateRow(sub.id, "repIn", Number(e.target.value))}
                                className={inputSmCls} />
                            )}
                          </td>
                          {/* Qtd / Vol OUT */}
                          <td className="px-2 py-2.5">
                            <input
                              type="number" min="0" step={sub.out_tipo === "perc" ? "0.01" : "1"}
                              value={sub.out_tipo === "fixo" ? row.qtdOut : row.volOut}
                              onChange={e => updateRow(sub.id, sub.out_tipo === "fixo" ? "qtdOut" : "volOut", Number(e.target.value))}
                              className={inputSmCls}
                            />
                          </td>
                          {/* Fee OUT */}
                          <td className="px-2 py-2.5">
                            <div className="flex flex-col gap-0.5">
                              <input type="number" min="0" step="any"
                                value={row.feeOutOverride ?? sFeeOut}
                                onChange={e => updateRow(sub.id, "feeOutOverride", Number(e.target.value))}
                                className={inputSmCls + " text-ps-green-700 font-semibold"} />
                              {row.feeOutOverride == null && sub.out_tipo === "perc" && <span className="text-[10px] text-ps-muted">estimado</span>}
                            </div>
                          </td>
                          {/* Rep. OUT */}
                          <td className="px-2 py-2.5">
                            {sub.out_tipo === "perc" ? (
                              <div className="flex flex-col gap-0.5">
                                <div className="flex items-center gap-1">
                                  <input type="number" min="0" max="100" step="any" value={row.repPercOut}
                                    onChange={e => updateRow(sub.id, "repPercOut", Number(e.target.value))}
                                    className={inputSmCls + " w-16"} />
                                  <span className="text-ps-muted text-xs font-medium">%</span>
                                </div>
                                <span className="text-[10px] text-ps-muted tabular-nums">{fmt(sub.out_val > 0 ? sFeeOut * (row.repPercOut / sub.out_val) : 0)}</span>
                              </div>
                            ) : (
                              <input type="number" min="0" step="any" value={row.repOut}
                                onChange={e => updateRow(sub.id, "repOut", Number(e.target.value))}
                                className={inputSmCls} />
                            )}
                          </td>
                          {/* Total Fee */}
                          <td className="px-3 py-2.5 text-right tabular-nums font-bold text-ps-ink whitespace-nowrap bg-ps-navy/3">
                            {fmt(sFeeIn + sFeeOut)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-ps-navy/5 font-bold border-t-2 border-ps-navy/15">
                      <td className="px-4 py-2.5 text-xs text-ps-ink">TOTAL</td>
                      <td />
                      <td className="px-2 py-2.5 text-right tabular-nums text-ps-green-700">{fmt(aggFeeIn)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-ps-muted">{fmt(aggRepIn)}</td>
                      <td />
                      <td className="px-2 py-2.5 text-right tabular-nums text-ps-green-700">{fmt(aggFeeOut)}</td>
                      <td className="px-2 py-2.5 text-right tabular-nums text-ps-muted">{fmt(aggRepOut)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-ps-green font-bold">{fmt(aggFeeIn + aggFeeOut)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {/* Bets inputs */}
          {isBets && client && (
            <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-hidden">
              <div className="px-5 py-3 border-b border-ps-navy/5">
                <h3 className="font-semibold text-ps-ink text-sm">Volumes do período</h3>
                <p className="text-xs text-ps-muted mt-0.5">PIX IN: R${Number(client.in_val).toFixed(2).replace(".",",")} /tx · PIX OUT: R${Number(client.out_val).toFixed(2).replace(".",",")} /tx · Negadas: R$0,10/tx · Refund: R$5,00/tx</p>
              </div>
              <div className="p-5 space-y-4">
                {/* Recebimentos */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-ps-muted mb-2">Recebimentos</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelCls}>Qtd PIX IN</label>
                      <input type="number" min="0" value={bQtdPixIn} onChange={e => setBQtdPixIn(Number(e.target.value))} className={inputCls} />
                      <p className="text-xs text-ps-muted mt-1">= {fmt(feeIn)}</p>
                    </div>
                    <div>
                      <label className={labelCls}>Qtd OpenFinance (opcional)</label>
                      <input type="number" min="0" value={bQtdOpenBank} onChange={e => setBQtdOpenBank(Number(e.target.value))} className={inputCls} />
                    </div>
                  </div>
                </div>
                {/* Pagamentos Lote */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-ps-muted mb-2">Pagamentos Lote</p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className={labelCls}>Qtd Bank Transfer (opcional)</label>
                      <input type="number" min="0" value={bQtdBankTransfer} onChange={e => setBQtdBankTransfer(Number(e.target.value))} className={inputCls} />
                    </div>
                    <div>
                      <label className={labelCls}>Qtd PIX OUT</label>
                      <input type="number" min="0" value={bQtdPixOut} onChange={e => setBQtdPixOut(Number(e.target.value))} className={inputCls} />
                      <p className="text-xs text-ps-muted mt-1">= {fmt(feeOut)}</p>
                    </div>
                  </div>
                </div>
                {/* Outras Taxas */}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wide text-ps-muted mb-2">Outras Taxas</p>
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className={labelCls}>Qtd Transações Negadas</label>
                      <input type="number" min="0" value={bQtdNegadas} onChange={e => setBQtdNegadas(Number(e.target.value))} className={inputCls} />
                      <p className="text-xs text-ps-muted mt-1">= {fmt(bFeeNegadas)}</p>
                    </div>
                    <div>
                      <label className={labelCls}>Qtd Refund/Estorno</label>
                      <input type="number" min="0" value={bQtdRefund} onChange={e => setBQtdRefund(Number(e.target.value))} className={inputCls} />
                      <p className="text-xs text-ps-muted mt-1">= {fmt(bFeeRefund)}</p>
                    </div>
                    <div>
                      <label className={labelCls}>Remessas (%)</label>
                      <input type="number" min="0" step="any" value={bRemessaPerc} onChange={e => setBRemessaPerc(Number(e.target.value))} className={inputCls} />
                    </div>
                  </div>
                </div>
                {/* Totais calculados */}
                <div className="bg-ps-bg-2 rounded-ps-sm px-4 py-3 grid grid-cols-3 gap-4 text-xs">
                  <div><p className="text-ps-muted">Subtotal Recebimentos</p><p className="font-bold text-ps-ink">{fmt(bSubtotalRec)}</p></div>
                  <div><p className="text-ps-muted">Subtotal Pagamentos</p><p className="font-bold text-ps-ink">{fmt(bSubtotalPag)}</p></div>
                  <div><p className="text-ps-muted">Outras Taxas</p><p className="font-bold text-ps-ink">{fmt(bTotalOutras)}</p></div>
                </div>
              </div>
            </div>
          )}

          {/* Simple transacao inputs (no subcontas) */}
          {client?.modelo === "transacao" && !hasSubcontas && (
            <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
              <h3 className="font-semibold text-ps-ink text-sm border-b border-ps-navy/5 pb-3">Volumes do período</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Qtd PIX IN</label>
                  <input type="number" min="0" value={qtdIn} onChange={e => setQtdIn(Number(e.target.value))} className={inputCls} />
                  {client.in_tipo !== "fixo" && (
                    <div className="mt-2"><label className={labelCls}>Volume PIX IN (R$)</label><input type="number" min="0" step="any" value={volumeIn} onChange={e => setVolumeIn(Number(e.target.value))} className={inputCls} /></div>
                  )}
                  <p className="text-xs text-ps-muted mt-1">
                    Fee calculado: {fmt(client.in_tipo === "fixo" ? qtdIn * client.in_val : volumeIn * (client.in_val / 100))} | Repasse calculado: {fmt(client.in_tipo === "perc" ? volumeIn * (client.rep_in / 100) : qtdIn * client.rep_in)}
                  </p>
                </div>
                <div>
                  <label className={labelCls}>Qtd PIX OUT</label>
                  <input type="number" min="0" value={qtdOut} onChange={e => setQtdOut(Number(e.target.value))} className={inputCls} />
                  {client.out_tipo !== "fixo" && (
                    <div className="mt-2"><label className={labelCls}>Volume PIX OUT (R$)</label><input type="number" min="0" step="any" value={volumeOut} onChange={e => setVolumeOut(Number(e.target.value))} className={inputCls} /></div>
                  )}
                  <p className="text-xs text-ps-muted mt-1">
                    Fee calculado: {fmt(client.out_tipo === "fixo" ? qtdOut * client.out_val : volumeOut * (client.out_val / 100))} | Repasse calculado: {fmt(client.out_tipo === "perc" ? volumeOut * (client.rep_out / 100) : qtdOut * client.rep_out)}
                  </p>
                </div>
              </div>

              <div className="border-t border-ps-navy/5 pt-3">
                <p className="text-xs font-semibold text-ps-ink mb-2">Ajuste manual (opcional)</p>
                <p className="text-xs text-ps-muted mb-3">
                  Se a tarifa apurada não bater exatamente com o cálculo por %, informe aqui o fee e o repasse reais e eles substituem o valor calculado.
                </p>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Fee IN manual</label>
                    <input type="number" min="0" step="any" placeholder="calculado"
                      value={feeInOverride ?? ""} onChange={e => setFeeInOverride(e.target.value === "" ? null : Number(e.target.value))}
                      className={inputCls + " text-ps-green-700 font-semibold"} />
                    <div className="mt-2">
                      <label className={labelCls}>Repasse IN manual</label>
                      <input type="number" min="0" step="any" placeholder="calculado"
                        value={repInOverride ?? ""} onChange={e => setRepInOverride(e.target.value === "" ? null : Number(e.target.value))}
                        className={inputCls} />
                    </div>
                  </div>
                  <div>
                    <label className={labelCls}>Fee OUT manual</label>
                    <input type="number" min="0" step="any" placeholder="calculado"
                      value={feeOutOverride ?? ""} onChange={e => setFeeOutOverride(e.target.value === "" ? null : Number(e.target.value))}
                      className={inputCls + " text-ps-green-700 font-semibold"} />
                    <div className="mt-2">
                      <label className={labelCls}>Repasse OUT manual</label>
                      <input type="number" min="0" step="any" placeholder="calculado"
                        value={repOutOverride ?? ""} onChange={e => setRepOutOverride(e.target.value === "" ? null : Number(e.target.value))}
                        className={inputCls} />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {isSaldos && (
            <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
              <h3 className="font-semibold text-ps-ink text-sm border-b border-ps-navy/5 pb-3">Remuneração de saldos</h3>
              <p className="text-xs text-ps-muted">
                Informe o período acima, o CDI diário e o saldo de fim de dia de cada dia útil. O CDI não conta em fim de semana nem feriado.
                O cliente recebe {sPerc}% da remuneração ({sPercCdi}% do CDI).
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div><label className={labelCls}>CDI diário do período (% ao dia)</label>
                  <input type="number" step="any" min="0" value={sCdi || ""} placeholder="0,0507880035" onChange={e => setSCdi(Number(e.target.value))} className={inputCls} />
                  <button type="button" onClick={async () => { const r = await atualizaCdiSaldos(sCdi); setSAviso(r.error ? `Não consegui salvar o CDI: ${r.error}` : `CDI de ${sCdi}% ao dia salvo como padrão para ${r.atualizados} cliente(s) de remuneração de saldos.`); }} className="mt-1 text-xs text-ps-green hover:underline">Salvar como padrão (fica fixo até alterar)</button></div>
                <div><label className={labelCls}>Planilha de saldos (xlsx/csv: data e saldo)</label>
                  <input type="file" accept=".xlsx,.xls,.csv" onChange={e => { const f = e.target.files?.[0]; if (f) importaSaldos(f); e.target.value = ""; }} className={inputCls} /></div>
                <div><label className={labelCls}>Mesmo saldo em todos os dias</label>
                  <div className="flex gap-2">
                    <input type="number" step="0.01" min="0" value={sSaldoUnico || ""} onChange={e => setSSaldoUnico(Number(e.target.value))} className={inputCls} />
                    <button type="button" onClick={() => setSSaldos(Object.fromEntries(sDias.map(d => [d, sSaldoUnico])))} className="px-3 text-xs font-medium rounded-ps-sm border border-ps-navy/15 bg-white hover:bg-ps-bg-2 whitespace-nowrap">Aplicar</button>
                  </div></div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div><label className={labelCls}>Repasse mensal (R$)</label>
                  <input type="number" step="0.01" min="0" value={sRepMensal || ""} onChange={e => setSRepMensal(Number(e.target.value))} className={inputCls} /></div>
                <div><label className={labelCls}>Repasse anual (R$)</label>
                  <input type="number" step="0.01" min="0" value={sRepAnual || ""} onChange={e => setSRepAnual(Number(e.target.value))} className={inputCls} /></div>
                <p className="text-xs text-ps-muted self-end">Opcional. Preenchendo, o repasse ao cliente passa a ser mensal + anual, no lugar de {sPerc}% da remuneração.</p>
              </div>
              {sAviso && <p className="text-xs text-ps-muted">{sAviso}</p>}
              {sDias.length === 0 ? (
                <p className="text-xs text-ps-muted">Defina início e fim do período para listar os dias úteis.</p>
              ) : (
                <div className="overflow-x-auto border border-ps-navy/10 rounded-ps-sm max-h-96 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0"><tr className="bg-ps-navy/5 text-left"><th className="px-3 py-2 w-12">Dia</th><th className="px-3 py-2 w-28">Data</th><th className="px-3 py-2">Saldo em conta (R$)</th><th className="px-3 py-2 w-32 text-right">Remuneração</th></tr></thead>
                    <tbody>
                      {sRes?.dias.map((d, k) => (
                        <tr key={d.data} className="border-t border-ps-navy/5">
                          <td className="px-3 py-1.5 text-ps-muted">{k + 1}</td>
                          <td className="px-3 py-1.5">{d.data.split("-").reverse().join("/")}</td>
                          <td className="px-3 py-1.5"><input type="number" step="0.01" min="0" value={sSaldos[d.data] ?? ""} onChange={e => setSSaldos(prev => ({ ...prev, [d.data]: Number(e.target.value) }))} className={`${inputSmCls} ${sSemSaldo.includes(d.data) ? "border-red-300" : ""}`} /></td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{fmt(d.rem)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {sDias.length > 0 && sSemSaldo.length > 0 && <p className="text-xs text-red-600">{sSemSaldo.length} dia(s) útil(eis) sem saldo.</p>}
            </div>
          )}

          {isFeePerc && (
            <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
              <h3 className="font-semibold text-ps-ink text-sm border-b border-ps-navy/5 pb-3">Fee e divisão</h3>
              {fpPorConta && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-ps-bg-2 text-ps-muted border-b border-ps-navy/5">
                        <th className="text-left px-3 py-2 font-semibold">Conta</th>
                        <th className="text-right px-2 py-2 font-semibold w-36">Fee (R$)</th>
                        {fpCustoTx > 0 && <th className="text-right px-2 py-2 font-semibold w-36">Qtd. transações</th>}
                        <th className="text-right px-2 py-2 font-semibold w-28">% repasse</th>
                      </tr>
                    </thead>
                    <tbody>
                      {fpContas.map((c, i) => (
                        <tr key={c.id} className={`border-b border-ps-navy/5 ${i % 2 === 1 ? "bg-ps-bg-2/40" : ""}`}>
                          <td className="px-3 py-1.5"><span className="font-medium text-ps-ink">{c.razao}</span> <span className="text-ps-muted">· {c.num_conta}</span></td>
                          <td className="px-2 py-1.5"><input type="number" min="0" step="any" value={fpRows[c.id]?.fee ?? 0} onChange={e => setFpRows(r => ({ ...r, [c.id]: { fee: Number(e.target.value), qtd: r[c.id]?.qtd ?? 0 } }))} className={inputCls + " text-right"} /></td>
                          {fpCustoTx > 0 && <td className="px-2 py-1.5"><input type="number" min="0" step="1" value={fpRows[c.id]?.qtd ?? 0} onChange={e => setFpRows(r => ({ ...r, [c.id]: { fee: r[c.id]?.fee ?? 0, qtd: Number(e.target.value) } }))} className={inputCls + " text-right"} /></td>}
                          <td className="px-2 py-1.5"><input type="number" min="0" max="100" step="any" value={percDaConta(c.id)} onChange={e => setFpPercConta(p => ({ ...p, [c.id]: e.target.value === "" ? null : Number(e.target.value) }))} className={inputCls + " text-right"} /></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="font-semibold text-ps-ink">
                        <td className="px-3 py-2">Total</td>
                        <td className="px-2 py-2 text-right tabular-nums">{fmt(fpFee)}</td>
                        {fpCustoTx > 0 && <td className="px-2 py-2 text-right tabular-nums">{fpQtd.toLocaleString("pt-BR")}</td>}
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              <div className="grid grid-cols-2 gap-4">
                {!fpPorConta && (
                <div><label className={labelCls}>Fee do período (R$)</label>
                  <input type="number" min="0" step="any" value={fpFeeManual} onChange={e => setFpFee(Number(e.target.value))} className={inputCls} /></div>
                )}
                <div><label className={labelCls}>% dividido com o parceiro</label>
                  <input type="number" min="0" max="100" step="any" value={fpPercEfetivo} onChange={e => setFpPerc(Number(e.target.value))} className={inputCls} />
                  <p className="text-xs text-ps-muted mt-1">Repasse = {fmt(fpRepasse)} · fica com a PagSmile {fmt(fpFee - fpRepasse)}</p></div>
                {fpCustoTx > 0 && (
                  <div><label className={labelCls}>Quantidade de transações</label>
                    {fpPorConta
                      ? <p className="text-sm font-semibold text-ps-ink py-2">{fpQtd.toLocaleString("pt-BR")}</p>
                      : <input type="number" min="0" step="1" value={fpQtdManual} onChange={e => setFpQtd(Number(e.target.value))} className={inputCls} />}
                    <p className="text-xs text-ps-muted mt-1">Custo {fmt(fpCusto)} ({fpQtd.toLocaleString("pt-BR")} × {fmt(fpCustoTx)}) · base de divisão {fmt(fpBase)}</p></div>
                )}
              </div>
            </div>
          )}

          {isCombo && (
            <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
              <h3 className="font-semibold text-ps-ink text-sm border-b border-ps-navy/5 pb-3">Combo de contas</h3>
              <p className="text-xs text-ps-muted">
                A mensalidade da conta Master ({fmt(Number(cfg.master ?? 0))}) entra em toda fatura. Informe o que foi criado e movimentado no período apurado.
                Repasse ao parceiro{cfg.parceiro ? ` (${cfg.parceiro})` : ""}: {Number(cfg.repasse_perc ?? 0)}% das tarifas transacionais (PIX e TED), sem incidir sobre mensalidade e contas.
              </p>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <div><label className={labelCls}>Subcontas PJ criadas ({fmt(Number(cfg.sub_pj ?? 0))})</label>
                  <input type="number" min="0" value={cSubPj} onChange={e => setCSubPj(Number(e.target.value))} className={inputCls} /></div>
                <div><label className={labelCls}>Contas PA – PF criadas ({fmt(Number(cfg.conta_pa_pf ?? 0))})</label>
                  <input type="number" min="0" value={cPaPf} onChange={e => setCPaPf(Number(e.target.value))} className={inputCls} /></div>
                <div><label className={labelCls}>Subcontas ativas ({fmt(Number(cfg.manut_sub ?? 0))})</label>
                  <input type="number" min="0" value={cSubAtivas} onChange={e => setCSubAtivas(Number(e.target.value))} className={inputCls} />
                  <p className="text-xs text-ps-muted mt-1">Carregado do cadastro: {subcontasAtivas[clientId] ?? 0}</p></div>
                {!comboPorConta && (<>
                <div><label className={labelCls}>Qtd PIX IN ({fmt(Number(cfg.pix ?? 0))})</label>
                  <input type="number" min="0" value={cPixIn} onChange={e => setCPixIn(Number(e.target.value))} className={inputCls} /></div>
                <div><label className={labelCls}>Qtd PIX OUT</label>
                  <input type="number" min="0" value={cPixOut} onChange={e => setCPixOut(Number(e.target.value))} className={inputCls} /></div>
                <label className="flex items-center gap-2 text-xs text-ps-ink self-end pb-2"><input type="checkbox" checked={pixJaCobrado} onChange={e => setPixJaCobrado(e.target.checked)} />Fee Pix já cobrado (não soma no total; entra só no repasse)</label>
                </>)}
                <div><label className={labelCls}>Qtd TED IN ({fmt(Number(cfg.ted ?? 0))})</label>
                  <input type="number" min="0" value={cTedIn} onChange={e => setCTedIn(Number(e.target.value))} className={inputCls} /></div>
                <div><label className={labelCls}>Qtd TED OUT</label>
                  <input type="number" min="0" value={cTedOut} onChange={e => setCTedOut(Number(e.target.value))} className={inputCls} /></div>
              </div>
              {comboPorConta && (
                <div>
                  <p className="text-xs font-semibold text-ps-ink mb-1">PIX por conta ({fmt(Number(cfg.pix ?? 0))} por transação)</p>
                  <p className="text-xs text-ps-muted mb-2">Marque "já cobrado" nas contas cujo Fee Pix foi cobrado antes: o valor sai do total do cliente, mas continua na base do repasse.</p>
                  <div className="overflow-x-auto border border-ps-navy/10 rounded-ps-sm">
                    <table className="w-full text-xs">
                      <thead><tr className="bg-ps-navy/5 text-left"><th className="px-3 py-2">Conta</th><th className="px-3 py-2 w-28">PIX IN</th><th className="px-3 py-2 w-28">PIX OUT</th><th className="px-3 py-2 w-24">Já cobrado</th><th className="px-3 py-2 w-28 text-right">A cobrar</th></tr></thead>
                      <tbody>
                        {contasCombo.map(c => {
                          const v = cc(c.id);
                          const set = (patch: Partial<{ pixIn: number; pixOut: number; jaCobrado: boolean }>) => setCContas(prev => ({ ...prev, [c.id]: { ...cc(c.id), ...patch } }));
                          return (
                            <tr key={c.id} className="border-t border-ps-navy/5">
                              <td className="px-3 py-1.5"><span className="font-medium">{c.razao}</span> <span className="text-ps-muted">{c.num_conta}</span></td>
                              <td className="px-3 py-1.5"><input type="number" min="0" value={v.pixIn} onChange={e => set({ pixIn: Number(e.target.value) })} className={inputSmCls} /></td>
                              <td className="px-3 py-1.5"><input type="number" min="0" value={v.pixOut} onChange={e => set({ pixOut: Number(e.target.value) })} className={inputSmCls} /></td>
                              <td className="px-3 py-1.5"><input type="checkbox" checked={v.jaCobrado} onChange={e => set({ jaCobrado: e.target.checked })} /></td>
                              <td className="px-3 py-1.5 text-right tabular-nums">{fmt(v.jaCobrado ? 0 : round2((v.pixIn + v.pixOut) * Number(cfg.pix ?? 0)))}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {client?.modelo === "mensalidade" && (
            <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
              <h3 className="font-semibold text-ps-ink text-sm border-b border-ps-navy/5 pb-3">Mensalidade</h3>
              <div>
                <label className={labelCls}>Nº de contas abertas no mês</label>
                <input type="number" min="0" value={numContas} onChange={e => setNumContas(Number(e.target.value))} className={inputCls} />
                {subcontaCounts[clientId] !== undefined && (
                  <p className="text-xs text-ps-muted mt-1">Carregado automaticamente: {subcontaCounts[clientId]} subconta(s) cadastradas</p>
                )}
              </div>
              {numContas > 0 && mens && (
                <div className="bg-ps-bg-2 rounded-ps-sm px-4 py-3 text-sm">
                  <span className="text-ps-muted">Faixa aplicada: </span>
                  <span className="font-semibold text-ps-ink">{mens.faixa}</span>
                  <span className="mx-3 text-ps-muted">→</span>
                  <span className="font-bold text-ps-green-700">{fmt(mens.val)}/mês</span>
                </div>
              )}
              {faixas.map((f: any, i: number) => (
                <div key={i} className={`flex justify-between text-xs px-3 py-2 rounded ${numContas <= f.ate && (i === 0 || numContas > faixas[i-1]?.ate) ? "bg-ps-green/10 text-ps-green-700 font-semibold" : "bg-ps-bg-2 text-ps-muted"}`}>
                  <span>Até {f.ate} contas</span><span>{fmt(f.val)}/mês</span>
                </div>
              ))}
            </div>
          )}

          <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
            <h3 className="font-semibold text-ps-ink text-sm border-b border-ps-navy/5 pb-3">Ajustes e datas</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div><label className={labelCls}>Desconto (%)</label><input type="number" min="0" max="100" step="any" value={descontoModo === "perc" ? descontoPercIn : descontoPerc} disabled={isFeePerc} onChange={e => { setDescontoModo("perc"); setDescontoPercIn(Number(e.target.value)); }} className={inputCls} /></div>
              <div><label className={labelCls}>Desconto (R$)</label><input type="number" min="0" step="0.01" value={descontoModo === "val" ? descontoValIn : descontoVal} disabled={isFeePerc} onChange={e => { setDescontoModo("val"); setDescontoValIn(Number(e.target.value)); }} className={inputCls} /></div>
              <div><label className={labelCls}>Vencimento</label><input type="date" value={dataVencimento || vencPadrao} onChange={e => setDataVencimento(e.target.value)} className={inputCls} /></div>
              <div><label className={labelCls}>Data de repasse</label><input type="date" value={dataRepasse} onChange={e => setDataRepasse(e.target.value)} className={inputCls} /></div>
            </div>
            <div><label className={labelCls}>Observações</label><textarea value={obs} onChange={e => setObs(e.target.value)} rows={2} className={inputCls + " resize-none"} /></div>
          </div>
        </div>

        {/* RIGHT: preview */}
        <div className="space-y-4">
          <div className="bg-ps-navy text-white rounded-ps p-5 space-y-3 sticky top-4">
            <h3 className="font-semibold text-sm border-b border-white/10 pb-3">Resumo</h3>
            {client ? (
              <>
                <div className="text-xs text-white/60 mb-2">{client.razao}</div>
                {hasSubcontas && (
                  <>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Fee IN total</span><span>{fmt(aggFeeIn)}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Fee OUT total</span><span>{fmt(aggFeeOut)}</span></div>
                    {totalRepasse > 0 && <div className="flex justify-between text-sm"><span className="text-white/70">Repasse total</span><span className="text-red-300">−{fmt(totalRepasse)}</span></div>}
                  </>
                )}
                {isBets && (
                  <>
                    <div className="flex justify-between text-sm"><span className="text-white/70">PIX IN ({bQtdPixIn.toLocaleString("pt-BR")} tx)</span><span>{fmt(feeIn)}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-white/70">PIX OUT ({bQtdPixOut.toLocaleString("pt-BR")} tx)</span><span>{fmt(feeOut)}</span></div>
                    {bFeeNegadas > 0 && <div className="flex justify-between text-sm"><span className="text-white/70">Negadas ({bQtdNegadas.toLocaleString("pt-BR")})</span><span>{fmt(bFeeNegadas)}</span></div>}
                    {bFeeRefund > 0 && <div className="flex justify-between text-sm"><span className="text-white/70">Refund ({bQtdRefund})</span><span>{fmt(bFeeRefund)}</span></div>}
                  </>
                )}
                {client.modelo === "transacao" && !hasSubcontas && (
                  <>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Fee IN ({qtdIn} tx)</span><span>{fmt(feeIn)}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Fee OUT ({qtdOut} tx)</span><span>{fmt(feeOut)}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Repasse IN</span><span className="text-red-300">−{fmt(repasseIn)}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Repasse OUT</span><span className="text-red-300">−{fmt(repasseOut)}</span></div>
                  </>
                )}
                {isSaldos && sRes && (
                  <>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Remuneração total ({sDias.length} dias úteis)</span><span>{fmt(sRes.bruta)}</span></div>
                    <div className="flex justify-between text-sm"><span className="text-white/70">{sRepManual ? "Repasse ao cliente (mensal + anual)" : `Parte do cliente (${sPerc}%)`}</span><span className="text-red-300">−{fmt(sCliente)}</span></div>
                  </>
                )}
                {isFeePerc && (
                  <>
                    <div className="flex justify-between text-sm"><span className="text-white/70">Fee do período</span><span>{fmt(fpFee)}</span></div>
                    {fpCustoTx > 0 && <div className="flex justify-between text-sm"><span className="text-white/70">Custo de transação (fica com a PagSmile)</span><span>{fmt(fpCusto)}</span></div>}
                    <div className="flex justify-between text-sm"><span className="text-white/70">Repasse ({fpPercEfetivo}%{fpCustoTx > 0 ? " do fee − custo" : ""})</span><span className="text-red-300">−{fmt(fpRepasse)}</span></div>
                  </>
                )}
                {isCombo && (
                  <>
                    {comboItens.filter(i => i.qtd > 0).map(i => (
                      <div key={i.descricao} className="flex justify-between text-sm"><span className="text-white/70">{i.descricao}{i.qtd !== 1 ? ` (${i.qtd.toLocaleString("pt-BR")})` : ""}</span><span>{fmt(i.totalCobrado)}{i.totalCobrado !== i.total ? <span className="text-white/40 text-xs"> (de {fmt(i.total)})</span> : null}</span></div>
                    ))}
                    <div className="flex justify-between text-sm"><span className="text-white/70">Repasse parceiro ({Number(cfg.repasse_perc ?? 0)}%)</span><span className="text-red-300">−{fmt(comboRepasse)}</span></div>
                  </>
                )}
                {client.modelo === "mensalidade" && mens && (
                  <div className="flex justify-between text-sm"><span className="text-white/70">Mensalidade ({mens.faixa})</span><span>{fmt(mens.val)}</span></div>
                )}
                {descontoVal > 0 && (
                  <div className="flex justify-between text-sm"><span className="text-white/70">Desconto ({descontoPerc}%)</span><span className="text-amber-300">−{fmt(descontoVal)}</span></div>
                )}
                <div className="border-t border-white/10 pt-3">
                  <div className="flex justify-between text-sm font-semibold"><span>Nossa receita (fee)</span><span className="text-ps-green">{fmt(total)}</span></div>
                  {totalRepasse > 0 && <div className="flex justify-between text-sm mt-1"><span className="text-white/60">Repasse total</span><span className="text-red-300">{fmt(totalRepasse)}</span></div>}
                </div>
              </>
            ) : (
              <p className="text-xs text-white/50">Selecione um merchant para ver o resumo</p>
            )}
            <button type="submit" disabled={isPending || !client} className="w-full mt-2 bg-ps-green text-ps-navy font-bold text-sm py-2.5 rounded-full hover:bg-ps-green/90 disabled:opacity-50 transition-colors">
              {isPending ? "Emitindo..." : "Emitir demonstrativo"}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
