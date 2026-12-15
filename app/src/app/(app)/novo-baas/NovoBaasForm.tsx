"use client";

import { useEffect, useState, useTransition } from "react";
import { createClient } from "@/lib/supabase/client";
import { enviarContratoBaaS, listarContasRecebimento, prepararUploadContrato } from "./actions";
import { PRODUTOS_REPASSE, type ContaRecebimento, type FaixaMes, type Repasse } from "./produtos";

const campo = "w-full rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm";
const rotulo = "block text-xs font-medium text-ps-muted mb-1";
const secao = "text-sm font-semibold text-ps-ink";
const link = "text-sm text-ps-navy underline";
const vazia = (): FaixaMes => ({ de: "", ate: "", valor: "" });

function Faixas({ faixas, onChange }: { faixas: FaixaMes[]; onChange: (f: FaixaMes[]) => void }) {
  const set = (i: number, k: keyof FaixaMes, v: string) => onChange(faixas.map((f, j) => (j === i ? { ...f, [k]: v } : f)));
  return (
    <div className="space-y-2">
      {faixas.map((f, i) => (
        <div key={i} className="flex flex-wrap gap-2 items-center text-sm">
          <span className="text-ps-muted">Do mês</span>
          <input type="number" min="1" className={campo + " !w-20"} value={f.de} onChange={(e) => set(i, "de", e.target.value)} />
          <span className="text-ps-muted">ao mês</span>
          <input type="number" min="1" className={campo + " !w-20"} placeholder="em diante" value={f.ate} onChange={(e) => set(i, "ate", e.target.value)} />
          <span className="text-ps-muted">R$</span>
          <input type="number" step="0.01" min="0" className={campo + " !w-28"} value={f.valor} onChange={(e) => set(i, "valor", e.target.value)} />
          {faixas.length > 1 && <button type="button" className="text-xs text-ps-muted" onClick={() => onChange(faixas.filter((_, j) => j !== i))}>remover</button>}
        </div>
      ))}
      <button type="button" className={link} onClick={() => onChange([...faixas, vazia()])}>+ Adicionar faixa</button>
      <p className="text-xs text-ps-muted">Deixe "ao mês" em branco na última faixa para valer daí em diante. Mês 1 é o mês de início da cobrança.</p>
    </div>
  );
}

export function NovoBaasForm() {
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
  const [comprovantes, setComprovantes] = useState<File[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [pendente, start] = useTransition();

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (n: string) => String(f.get(n) ?? "");
    if (!arquivo) return setErro("Anexe o PDF do contrato.");
    if (arquivo.type !== "application/pdf" || arquivo.size > 15 * 1024 * 1024) return setErro("O contrato deve ser um PDF de até 15 MB.");
    if (tipoPg === "pix") {
      if (!comprovantes.length || comprovantes.length > 5) return setErro("Anexe de 1 a 5 comprovantes do Pix.");
      if (comprovantes.some((c) => !["application/pdf", "image/png", "image/jpeg"].includes(c.type) || c.size > 15 * 1024 * 1024)) return setErro("Os comprovantes devem ser PDF, PNG ou JPG de até 15 MB.");
    }
    setErro(null);
    start(async () => {
      const pathsComp: string[] = [];
      if (tipoPg === "pix") {
        for (const c of comprovantes) {
          const ext = c.type === "application/pdf" ? "pdf" : c.type === "image/png" ? "png" : "jpg";
          const pr = await prepararUploadContrato(ext);
          if (pr.error || !pr.path || !pr.token) return setErro(pr.error ?? "Falha ao preparar o envio do comprovante.");
          const { error: ue } = await createClient().storage.from("contratos-baas").uploadToSignedUrl(pr.path, pr.token, c, { contentType: c.type });
          if (ue) return setErro("Não foi possível enviar o comprovante. Tente novamente.");
          pathsComp.push(pr.path);
        }
      }
      const prep = await prepararUploadContrato();
      if (prep.error || !prep.path || !prep.token) return setErro(prep.error ?? "Falha ao preparar o envio.");
      const { error: upErr } = await createClient().storage.from("contratos-baas").uploadToSignedUrl(prep.path, prep.token, arquivo, { contentType: "application/pdf" });
      if (upErr) return setErro("Não foi possível enviar o PDF. Tente novamente.");
      const r = await enviarContratoBaaS({
        cliente_nome: v("cliente_nome"), cliente_cnpj: v("cliente_cnpj"), num_conta: v("num_conta"), observacao: v("observacao"),
        anexo_path: prep.path, inicio_cobranca: v("inicio_cobranca"), master, sub, taxa_abertura: v("taxa_abertura"),
        pagamento: { tipo: tipoPg, destino, comprovantes: pathsComp },
        tem_introducer: temIntro, introducer_nome: v("introducer_nome"), introducer_cnpj: v("introducer_cnpj"), repasses, parcelas,
      });
      if (r.error) setErro(r.error);
      else setCodigo(r.codigo ?? "ok");
    });
  }

  if (codigo)
    return (
      <div className="text-sm text-ps-ink space-y-3">
        <p className="font-medium">Enviado. O financeiro vai conferir e cadastrar no Faturamento.</p>
        <p className="text-ps-muted">Código do contrato: {codigo}</p>
        <button className={link} onClick={() => { setCodigo(null); setArquivo(null); setParcelas([{ valor: "", vencimento: "" }]); setMaster([vazia()]); setSub([vazia()]); setTemIntro(false); setRepasses([{ produto: "", perc: "" }]); }}>Enviar outro contrato</button>
      </div>
    );

  return (
    <form onSubmit={enviar} className="space-y-6">
      <div className="space-y-3">
        <h2 className={secao}>Cliente</h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={rotulo}>Razão social</label><input name="cliente_nome" required className={campo} /></div>
          <div><label className={rotulo}>CNPJ</label><input name="cliente_cnpj" required className={campo} /></div>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={rotulo}>Nº da conta a debitar{tipoPg === "pix" ? " (cliente sem conta)" : ""}</label><input name="num_conta" className={campo} disabled={tipoPg === "pix"} /></div>
          <div><label className={rotulo}>Início da cobrança (mês 1)</label><input name="inicio_cobranca" type="month" required className={campo} /></div>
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
            <p className="text-xs text-ps-muted">Escolha a conta que recebeu o Pix e anexe o comprovante enviado pelo cliente.</p>
            {contasPix.length === 0 && <p className="text-xs text-ps-muted">Nenhuma conta de recebimento cadastrada. Avise o financeiro.</p>}
            {contasPix.map((c) => (
              <label key={c.id} className="flex gap-2 items-start text-sm">
                <input type="radio" name="destino" className="mt-1" checked={destino === c.id} onChange={() => setDestino(c.id)} />
                <span><span className="font-medium">{c.rotulo}</span><br /><span className="text-xs text-ps-muted">{c.banco} · Ag {c.agencia} · Conta {c.conta} · CNPJ {c.cnpj}<br />Chave Pix: <span className="select-all">{c.chave_pix}</span></span></span>
              </label>
            ))}
            <div><label className={rotulo}>Comprovante(s) do Pix (PDF, PNG ou JPG, até 5)</label><input type="file" multiple accept="application/pdf,image/png,image/jpeg" className="text-sm" onChange={(e) => setComprovantes(Array.from(e.target.files ?? []))} /></div>
          </div>
        )}
        <p className="text-xs text-ps-muted">{tipoPg === "pix" ? "Informe cada parcela paga, com a data do pagamento." : "Parcelas a debitar, com o vencimento combinado."}</p>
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

      <div className="space-y-3">
        <h2 className={secao}>Mensalidades</h2>
        <div><label className={rotulo}>Conta Master</label><Faixas faixas={master} onChange={setMaster} /></div>
        <div><label className={rotulo}>Subcontas (por subconta)</label><Faixas faixas={sub} onChange={setSub} /></div>
        <div className="max-w-xs"><label className={rotulo}>Taxa de abertura de conta (R$)</label><input name="taxa_abertura" type="number" step="0.01" min="0" className={campo} /></div>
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
  );
}
