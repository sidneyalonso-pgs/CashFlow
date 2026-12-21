"use client";

import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { enviarContratoBaaS, listarContasRecebimento, prepararUploadContrato } from "./actions";
import { PRODUTOS_REPASSE, TAXAS_ROTULO, TRATAMENTOS, mesesDoCalendario, taxaVazia, type ContaRecebimento, type FaixaMes, type Repasse, type Taxa, type TaxaTrat, type Taxas } from "./produtos";

const campo = "w-full rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm";
const rotulo = "block text-xs font-medium text-ps-muted mb-1";
const secao = "text-sm font-semibold text-ps-ink";
const link = "text-sm text-ps-navy underline";
const vazia = (): FaixaMes => ({ de: "", ate: "", valor: "" });

const NMESES = 24;
const MESES_ABR = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const ymDoMes = (inicio: string, n: number) => { const [y, m] = inicio.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + (n - 1), 1)); return MESES_ABR[d.getUTCMonth()] + "/" + String(d.getUTCFullYear()).slice(2); };

/** Refaz as faixas (de/até/valor) a partir de um mapa mês→valor, juntando meses vizinhos de mesmo valor. */
function compactar(mapa: (number | null)[], abertoDe: number | null, abertoValor: number): FaixaMes[] {
  const out: FaixaMes[] = [];
  let i = 0;
  while (i < NMESES) {
    const n = i + 1;
    if (abertoDe !== null && n >= abertoDe) break;
    const v = mapa[i];
    if (v === null) { i++; continue; }
    let j = i;
    while (j + 1 < NMESES && mapa[j + 1] === v && (abertoDe === null || j + 2 < abertoDe)) j++;
    out.push({ de: String(n), ate: String(j + 1), valor: String(v) });
    i = j + 1;
  }
  if (abertoDe !== null) out.push({ de: String(abertoDe), ate: "", valor: String(abertoValor) });
  return out;
}

/** Seletor em calendário: o comercial clica no primeiro e no último mês do período e informa o valor. */
function CalendarioFaixas({ inicio, faixas, onChange }: { inicio: string; faixas: FaixaMes[]; onChange: (f: FaixaMes[]) => void }) {
  const [a, setA] = useState<number | null>(null);
  const [b, setB] = useState<number | null>(null);
  const [valor, setValor] = useState("");
  const [diante, setDiante] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  if (!/^\d{4}-\d{2}$/.test(inicio)) return <p className="text-xs text-ps-muted">Escolha primeiro o início da cobrança (mês 1) para abrir o calendário.</p>;

  const reais = faixas.filter((f) => f.de !== "" && f.valor !== "");
  const aberta = reais.find((f) => f.ate === "");
  const mapa: (number | null)[] = Array.from({ length: NMESES }, () => null);
  for (const f of reais) if (f.ate !== "") for (let n = Number(f.de); n <= Math.min(Number(f.ate), NMESES); n++) mapa[n - 1] = Number(f.valor);
  const valorDo = (n: number) => (aberta && n >= Number(aberta.de) ? Number(aberta.valor) : mapa[n - 1]);
  const lo = a === null ? null : Math.min(a, b ?? a), hi = a === null ? null : Math.max(a, b ?? a);
  const clicar = (n: number) => {
    setAviso(null);
    if (a === null || b !== null) { setA(n); setB(null); }
    else setB(n);
  };
  const limpar = () => { setA(null); setB(null); setValor(""); setDiante(false); setAviso(null); };
  const aplicar = () => {
    const v = Number(String(valor).replace(",", "."));
    if (lo === null || hi === null) return setAviso("Clique no primeiro mês do período.");
    if (!Number.isFinite(v) || v < 0 || valor === "") return setAviso("Informe o valor da mensalidade.");
    const novoMapa = [...mapa];
    let abertoDe = aberta ? Number(aberta.de) : null, abertoValor = aberta ? Number(aberta.valor) : 0;
    if (diante) {
      for (let n = lo; n <= NMESES; n++) novoMapa[n - 1] = null;
      abertoDe = lo; abertoValor = v;
    } else {
      for (let n = lo; n <= hi; n++) novoMapa[n - 1] = v;
      // o período novo corta a faixa "em diante" que o cobria: ela passa a valer só depois dele
      if (abertoDe !== null && hi >= abertoDe) { for (let n = hi + 1; n <= NMESES; n++) if (novoMapa[n - 1] === null) novoMapa[n - 1] = abertoValor; abertoDe = null; }
    }
    onChange(compactar(novoMapa, abertoDe, abertoValor));
    limpar();
  };

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-1.5">
        {Array.from({ length: NMESES }, (_, i) => i + 1).map((n) => {
          const v = valorDo(n);
          const sel = lo !== null && hi !== null && n >= lo && n <= hi;
          return (
            <button type="button" key={n} onClick={() => clicar(n)}
              className={"rounded-ps-sm border px-1.5 py-1.5 text-center transition-colors " + (sel ? "border-ps-navy bg-ps-navy text-white" : v !== null ? "border-ps-navy/25 bg-ps-bg-2 text-ps-ink hover:border-ps-navy/50" : "border-ps-navy/10 text-ps-muted hover:border-ps-navy/40")}>
              <div className="text-[11px] font-medium">{ymDoMes(inicio, n)}</div>
              <div className={"text-[10px] " + (sel ? "text-white/80" : "text-ps-muted")}>mês {n}</div>
              <div className="text-[11px] tabular-nums">{v === null ? "—" : brlC(v)}</div>
            </button>
          );
        })}
      </div>
      {lo === null ? (
        <p className="text-xs text-ps-muted">Clique no primeiro e no último mês do período para definir o valor. Meses sem valor ficam sem cobrança.</p>
      ) : (
        <div className="flex flex-wrap items-end gap-2 rounded-ps-sm border border-ps-navy/15 p-2">
          <p className="text-xs text-ps-ink self-center">
            {b === null ? "Início: " + ymDoMes(inicio, lo) + " — clique no último mês (ou marque “em diante”)" : "Período: " + ymDoMes(inicio, lo) + " a " + ymDoMes(inicio, hi!) + " (" + (hi! - lo + 1) + " meses)"}
          </p>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={diante} onChange={(e) => setDiante(e.target.checked)} /> em diante</label>
          <div><label className={rotulo}>Valor mensal (R$)</label><input type="number" step="0.01" min="0" className={campo + " !w-32"} value={valor} onChange={(e) => setValor(e.target.value)} /></div>
          <button type="button" className="rounded-full bg-ps-navy text-white px-3 py-1.5 text-xs" onClick={aplicar}>Aplicar ao período</button>
          <button type="button" className="text-xs text-ps-muted" onClick={limpar}>cancelar</button>
        </div>
      )}
      {aviso && <p className="text-xs text-red-600">{aviso}</p>}
      {reais.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {reais.map((f, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded-full border border-ps-navy/20 px-2 py-0.5 text-xs">
              {ymDoMes(inicio, Number(f.de))}{f.ate === "" ? " em diante" : " a " + ymDoMes(inicio, Number(f.ate))}: {brlC(Number(f.valor))}
              <button type="button" aria-label="remover período" className="text-ps-muted" onClick={() => onChange(reais.filter((_, j) => j !== i))}>×</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
const brlC = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const rotuloMes = (ym: string) => MESES[Number(ym.slice(5)) - 1] + "/" + ym.slice(2, 4);
const faixasNum = (fs: FaixaMes[]) => fs.filter((f) => f.de !== "" && f.valor !== "" && Number(f.de) >= 1).map((f) => ({ de: Number(f.de), ate: f.ate === "" ? null : Number(f.ate), valor: Number(String(f.valor).replace(",", ".")) }));

/** Calendário de mensalidade: cada mês real com o valor combinado, a partir do início da cobrança. */
function Calendario({ titulo, inicio, faixas }: { titulo: string; inicio: string; faixas: FaixaMes[] }) {
  const fx = faixasNum(faixas);
  const meses = mesesDoCalendario(inicio, fx);
  return (
    <div>
      <p className="text-xs font-medium text-ps-ink mb-1">{titulo}</p>
      {!meses.length || !fx.length ? <p className="text-xs text-ps-muted">Informe o início da cobrança e ao menos uma faixa.</p> : (
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
          {meses.map((m, i) => (
            <div key={m.ym} className={"rounded-ps-sm border px-1.5 py-1 text-center " + (m.valor === null ? "border-ps-navy/10 text-ps-muted" : "border-ps-navy/20 bg-ps-bg-2 text-ps-ink")}>
              <div className="text-[10px] uppercase tracking-wide text-ps-muted">{rotuloMes(m.ym)} · mês {i + 1}</div>
              <div className="text-xs tabular-nums">{m.valor === null ? "—" : brl(m.valor)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CampoTaxa({ rotuloTxt, t, onChange }: { rotuloTxt: string; t: Taxa; onChange: (t: Taxa) => void }) {
  return (
    <div className="grid sm:grid-cols-[minmax(0,1fr)_9rem_minmax(0,1.3fr)_9rem] gap-3 items-end">
      <p className="text-sm text-ps-ink self-center">{rotuloTxt}</p>
      <div><label className={rotulo}>Valor (R$)</label><input type="number" step="0.01" min="0" className={campo} value={t.valor} onChange={(e) => onChange({ ...t, valor: e.target.value })} /></div>
      <div><label className={rotulo}>O que fazer com essa taxa</label>
        <select className={campo} value={t.trat} onChange={(e) => onChange({ ...t, trat: e.target.value as TaxaTrat })}>
          {Object.entries(TRATAMENTOS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
      </div>
      <div>{t.trat === "depois" && <><label className={rotulo}>A partir de</label><input type="month" className={campo} value={t.mes} onChange={(e) => onChange({ ...t, mes: e.target.value })} /></>}</div>
    </div>
  );
}

export function NovoBaasForm() {
  const [tipo, setTipo] = useState<"baas" | "setup">("baas");
  const ehBaas = tipo === "baas";
  const [taxas, setTaxas] = useState<Taxas>({ pix_in: taxaVazia(), pix_out: taxaVazia(), ted: taxaVazia() });
  const [inicio, setInicio] = useState("");
  const [parcelas, setParcelas] = useState([{ valor: "", vencimento: "" }]);
  const [master, setMaster] = useState<FaixaMes[]>([vazia()]);
  const [sub, setSub] = useState<FaixaMes[]>([vazia()]);
  const [temIntro, setTemIntro] = useState(false);
  const [repasses, setRepasses] = useState<Repasse[]>([{ produto: "", perc: "" }]);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [tipoPg, setTipoPg] = useState<"conta" | "pix">("conta");
  const [destino, setDestino] = useState("");
  const [contasPix, setContasPix] = useState<ContaRecebimento[]>([]);
  useEffect(() => { listarContasRecebimento().then(setContasPix); }, []);
  const [contaPix, setContaPix] = useState<ContaRecebimento | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [pendente, start] = useTransition();

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (n: string) => String(f.get(n) ?? "");
    if (!arquivo) return setErro("Anexe o PDF do contrato.");
    if (arquivo.type !== "application/pdf" || arquivo.size > 15 * 1024 * 1024) return setErro("O contrato deve ser um PDF de até 15 MB.");
    if (tipoPg === "pix" && !destino) return setErro("Escolha a conta da PagSmile que vai receber o Pix.");
    setErro(null);
    start(async () => {
      const prep = await prepararUploadContrato();
      if (prep.error || !prep.path || !prep.token) return setErro(prep.error ?? "Falha ao preparar o envio.");
      const { error: upErr } = await createClient().storage.from("contratos-baas").uploadToSignedUrl(prep.path, prep.token, arquivo, { contentType: "application/pdf" });
      if (upErr) return setErro("Não foi possível enviar o PDF. Tente novamente.");
      const r = await enviarContratoBaaS({
        tipo, cliente_nome: v("cliente_nome"), cliente_cnpj: v("cliente_cnpj"), num_conta: v("num_conta"), observacao: v("observacao"),
        anexo_path: prep.path, inicio_cobranca: ehBaas ? v("inicio_cobranca") : "", master, sub, taxa_abertura: v("taxa_abertura"), taxas,
        pagamento: { tipo: tipoPg, destino },
        tem_introducer: temIntro, introducer_nome: v("introducer_nome"), introducer_cnpj: v("introducer_cnpj"), repasses, parcelas,
      });
      if (r.error) setErro(r.error);
      else { setCodigo(r.codigo ?? "ok"); setContaPix(r.conta ?? null); }
    });
  }

  const totalSetup = parcelas.reduce((s, p) => s + (Number(p.valor) || 0), 0);
  if (codigo)
    return (
      <div className="max-w-2xl bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-6 text-sm text-ps-ink space-y-3">
        <p className="font-medium">Enviado. O financeiro vai conferir e cadastrar no Faturamento.</p>
        {contaPix && (
          <div className="rounded-ps-sm border border-ps-navy/10 p-3 space-y-1">
            <p className="font-medium">Passe estes dados ao cliente para o Pix</p>
            <p className="text-xs text-ps-muted">{contaPix.rotulo} · {contaPix.banco} · Ag {contaPix.agencia} · Conta {contaPix.conta} · CNPJ {contaPix.cnpj}</p>
            <p className="text-xs">Chave Pix: <span className="select-all font-medium">{contaPix.chave_pix}</span></p>
            <p className="text-xs text-ps-muted">Depois que o cliente pagar, anexe o comprovante em Meus contratos (menu).</p>
          </div>
        )}
        <p className="text-ps-muted">Código do contrato: {codigo}</p>
        <button className={link} onClick={() => { setCodigo(null); setContaPix(null); setArquivo(null); setParcelas([{ valor: "", vencimento: "" }]); setMaster([vazia()]); setSub([vazia()]); setTemIntro(false); setRepasses([{ produto: "", perc: "" }]); setTaxas({ pix_in: taxaVazia(), pix_out: taxaVazia(), ted: taxaVazia() }); setInicio(""); }}>Enviar outro contrato</button>
      </div>
    );

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_26rem] gap-6 items-start">
    <form onSubmit={enviar} className="space-y-6 bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-6">
      <div className="space-y-2">
        <h2 className={secao}>Tipo de solicitação</h2>
        <div className="inline-flex rounded-full border border-ps-navy/15 p-0.5 text-sm" role="radiogroup" aria-label="Tipo de solicitação">
          {([["baas", "Contrato BaaS"], ["setup", "Setup (cliente fora do BaaS)"]] as const).map(([k, l]) => (
            <button type="button" key={k} role="radio" aria-checked={tipo === k} onClick={() => setTipo(k)}
              className={"rounded-full px-4 py-1.5 " + (tipo === k ? "bg-ps-navy text-white" : "text-ps-muted hover:text-ps-ink")}>{l}</button>
          ))}
        </div>
        <p className="text-xs text-ps-muted">{ehBaas ? "Contrato BaaS: setup, mensalidades, taxas e introducer." : "Setup avulso: só a cobrança do setup (e taxas/introducer), sem mensalidade."}</p>
      </div>
      <div className="space-y-3">
        <h2 className={secao}>Cliente</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={rotulo}>Razão social</label><input name="cliente_nome" required className={campo} /></div>
          <div><label className={rotulo}>CNPJ</label><input name="cliente_cnpj" required className={campo} /></div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={rotulo}>Nº da conta a debitar{tipoPg === "pix" ? " (cliente sem conta)" : ""}</label><input name="num_conta" className={campo} disabled={tipoPg === "pix"} /></div>
          {ehBaas ? <div><label className={rotulo}>Início da cobrança (mês 1)</label><input name="inicio_cobranca" type="month" required className={campo} value={inicio} onChange={(e) => setInicio(e.target.value)} /></div> : <div />}
        </div>
        <div>
          <label className={rotulo}>Contrato assinado (PDF, até 15 MB)</label>
          <input type="file" accept="application/pdf" required className="text-sm" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} />
        </div>
      </div>

      <div className="space-y-3">
        <h2 className={secao}>Setup</h2>
        <div className="flex flex-col gap-2 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={tipoPg === "conta"} onChange={() => setTipoPg("conta")} /> Debitar das parcelas na conta do cliente</label>
          <label className="flex items-center gap-2"><input type="radio" checked={tipoPg === "pix"} onChange={() => setTipoPg("pix")} /> Cliente não tem conta cadastrada — paga via Pix para a PagSmile</label>
        </div>
        {tipoPg === "pix" && (
          <div className="space-y-3 rounded-ps-sm border border-ps-navy/10 p-3">
            <p className="text-xs text-ps-muted">Escolha a conta que vai receber o Pix. Depois de enviar, os dados da conta aparecem para você passar ao cliente. O comprovante é anexado depois, em Meus contratos.</p>
            {contasPix.length === 0 && <p className="text-xs text-ps-muted">Nenhuma conta de recebimento cadastrada. Avise o financeiro.</p>}
            {contasPix.map((c) => (
              <label key={c.id} className="flex gap-2 items-start text-sm">
                <input type="radio" name="destino" className="mt-1" checked={destino === c.id} onChange={() => setDestino(c.id)} />
                <span><span className="font-medium">{c.rotulo}</span><br /><span className="text-xs text-ps-muted">{c.banco} · Ag {c.agencia} · Conta {c.conta} · CNPJ {c.cnpj}<br />Chave Pix: <span className="select-all">{c.chave_pix}</span></span></span>
              </label>
            ))}
          </div>
        )}
        <p className="text-xs text-ps-muted">{tipoPg === "pix" ? "Informe cada parcela com a data prevista do pagamento." : "Parcelas a debitar, com o vencimento combinado."}</p>
        {parcelas.map((p, i) => (
          <div key={i} className="flex gap-2 items-center">
            <span className="text-xs text-ps-muted w-6">{i + 1}.</span>
            <input type="number" step="0.01" min="0" required placeholder="Valor (R$)" value={p.valor} className={campo}
              onChange={(e) => setParcelas(parcelas.map((x, j) => (j === i ? { ...x, valor: e.target.value } : x)))} />
            <input type="date" required value={p.vencimento} className={campo}
              onChange={(e) => setParcelas(parcelas.map((x, j) => (j === i ? { ...x, vencimento: e.target.value } : x)))} />
            {parcelas.length > 1 && <button type="button" className="text-xs text-ps-muted" onClick={() => setParcelas(parcelas.filter((_, j) => j !== i))}>remover</button>}
          </div>
        ))}
        {parcelas.length < 24 && <button type="button" className={link} onClick={() => setParcelas([...parcelas, { valor: "", vencimento: "" }])}>+ Adicionar parcela</button>}
      </div>

      {ehBaas && (
        <div className="space-y-4">
          <h2 className={secao}>Mensalidades</h2>
          <div><label className={rotulo}>Conta Master</label><CalendarioFaixas inicio={inicio} faixas={master} onChange={setMaster} /></div>
          <div><label className={rotulo}>Subcontas (valor por subconta)</label><CalendarioFaixas inicio={inicio} faixas={sub} onChange={setSub} /></div>
        </div>
      )}

      <div className="space-y-3">
        <h2 className={secao}>Taxas por transação</h2>
        <p className="text-xs text-ps-muted">Quanto vamos cobrar do cliente por Pix e TED. Se o valor estiver zerado, diga se é isenção, se será cobrado depois ou se já foi cobrado — assim o financeiro não fatura duas vezes. Onboarding e TEF seguem a cobrança do dia a dia.</p>
        {(Object.keys(TAXAS_ROTULO) as (keyof Taxas)[]).map((k) => (
          <CampoTaxa key={k} rotuloTxt={TAXAS_ROTULO[k]} t={taxas[k]} onChange={(t) => setTaxas({ ...taxas, [k]: t })} />
        ))}
      </div>

      <div className="space-y-3">
        <h2 className={secao}>Introducer</h2>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="radio" checked={!temIntro} onChange={() => setTemIntro(false)} /> Não tem</label>
          <label className="flex items-center gap-2"><input type="radio" checked={temIntro} onChange={() => setTemIntro(true)} /> Tem introducer</label>
        </div>
        {temIntro && (
          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-4">
              <div><label className={rotulo}>Nome do introducer</label><input name="introducer_nome" className={campo} /></div>
              <div><label className={rotulo}>CNPJ do introducer</label><input name="introducer_cnpj" className={campo} /></div>
            </div>
            <label className={rotulo}>% de repasse e sobre qual produto</label>
            {repasses.map((r, i) => (
              <div key={i} className="flex gap-2 items-center">
                <input type="number" step="0.01" min="0" max="100" placeholder="%" className={campo + " !w-24"} value={r.perc}
                  onChange={(e) => setRepasses(repasses.map((x, j) => (j === i ? { ...x, perc: e.target.value } : x)))} />
                <select className={campo} value={r.produto} onChange={(e) => setRepasses(repasses.map((x, j) => (j === i ? { ...x, produto: e.target.value } : x)))}>
                  <option value="">Selecione o produto</option>
                  {Object.entries(PRODUTOS_REPASSE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                {repasses.length > 1 && <button type="button" className="text-xs text-ps-muted" onClick={() => setRepasses(repasses.filter((_, j) => j !== i))}>remover</button>}
              </div>
            ))}
            <button type="button" className={link} onClick={() => setRepasses([...repasses, { produto: "", perc: "" }])}>+ Adicionar produto</button>
          </div>
        )}
      </div>

      <div><label className={rotulo}>Observações</label><textarea name="observacao" rows={3} className={campo} /></div>
      {erro && <p className="text-sm text-red-600">{erro}</p>}
      <button disabled={pendente} className="rounded-full bg-ps-navy text-white px-5 py-2 text-sm disabled:opacity-60">{pendente ? "Enviando…" : "Enviar para o financeiro"}</button>
    </form>

    <aside className="space-y-4 bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 xl:sticky xl:top-4">
      <h2 className={secao}>{ehBaas ? "Resumo do contrato" : "Resumo da solicitação"}</h2>
      <div className="text-sm space-y-0.5">
        <p className="text-xs text-ps-muted">Setup</p>
        <p className="tabular-nums">{brl(totalSetup)} em {parcelas.length} parcela(s)</p>
      </div>
      {ehBaas && <Calendario titulo="Mensalidade — conta Master" inicio={inicio} faixas={master} />}
      {ehBaas && <Calendario titulo="Mensalidade — por subconta" inicio={inicio} faixas={sub} />}
      <div className="space-y-1">
        <p className="text-xs text-ps-muted">Taxas por transação</p>
        {(Object.keys(TAXAS_ROTULO) as (keyof Taxas)[]).map((k) => {
          const t = taxas[k];
          const extra = t.trat === "depois" && t.mes ? " (a partir de " + rotuloMes(t.mes) + ")" : "";
          return <p key={k} className="text-xs"><span className="text-ps-ink">{TAXAS_ROTULO[k].split(" (")[0]}:</span> {t.valor === "" ? "—" : brl(Number(t.valor) || 0)} · <span className={t.trat === "cobrar" ? "text-ps-ink" : "text-amber-700"}>{TRATAMENTOS[t.trat] + extra}</span></p>;
        })}
      </div>
      {temIntro && <p className="text-xs"><span className="text-ps-muted">Introducer:</span> {repasses.filter((r) => r.produto && r.perc).map((r) => r.perc + "% " + PRODUTOS_REPASSE[r.produto]).join(", ") || "—"}</p>}
    </aside>
    </div>
  );
}
