"use client";

import { useState, useTransition } from "react";
import { enviarContratoBaaS } from "./actions";

const campo = "w-full rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm";
const rotulo = "block text-xs font-medium text-ps-muted mb-1";

export function NovoBaasForm({ k }: { k: string }) {
  const [parcelas, setParcelas] = useState([{ valor: "", vencimento: "" }]);
  const [erro, setErro] = useState<string | null>(null);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [pendente, start] = useTransition();

  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (n: string) => String(f.get(n) ?? "");
    start(async () => {
      const r = await enviarContratoBaaS({
        k, site: v("site"), comercial: v("comercial"), cliente_nome: v("cliente_nome"), cliente_cnpj: v("cliente_cnpj"),
        num_conta: v("num_conta"), anexo_url: v("anexo_url"), observacao: v("observacao"), parcelas,
      });
      if (r.error) setErro(r.error);
      else { setErro(null); setCodigo(r.codigo ?? "ok"); }
    });
  }

  if (codigo)
    return (
      <div className="text-sm text-ps-ink space-y-3">
        <p className="font-medium">Enviado. O financeiro vai conferir e provisionar.</p>
        {codigo !== "ok" && <p className="text-ps-muted">Código do contrato: {codigo}</p>}
        <button className="text-ps-navy underline" onClick={() => { setCodigo(null); setParcelas([{ valor: "", vencimento: "" }]); }}>Enviar outro contrato</button>
      </div>
    );

  return (
    <form onSubmit={enviar} className="space-y-4">
      <input name="site" tabIndex={-1} autoComplete="off" aria-hidden className="hidden" />
      <div><label className={rotulo}>Seu nome (comercial)</label><input name="comercial" required className={campo} /></div>
      <div className="grid sm:grid-cols-2 gap-4">
        <div><label className={rotulo}>Cliente (razão social)</label><input name="cliente_nome" required className={campo} /></div>
        <div><label className={rotulo}>CNPJ</label><input name="cliente_cnpj" className={campo} /></div>
      </div>
      <div><label className={rotulo}>Nº da conta a debitar (se já existir)</label><input name="num_conta" className={campo} /></div>

      <fieldset className="space-y-2">
        <legend className={rotulo}>Parcelas de setup</legend>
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
        {parcelas.length < 24 && <button type="button" className="text-sm text-ps-navy underline" onClick={() => setParcelas([...parcelas, { valor: "", vencimento: "" }])}>+ Adicionar parcela</button>}
      </fieldset>

      <div><label className={rotulo}>Link do contrato ou do e-mail de alinhamento (opcional)</label><input name="anexo_url" type="url" placeholder="https://" className={campo} /></div>
      <div><label className={rotulo}>Observações</label><textarea name="observacao" rows={3} className={campo} /></div>
      {erro && <p className="text-sm text-red-600">{erro}</p>}
      <button disabled={pendente} className="rounded-full bg-ps-navy text-white px-5 py-2 text-sm disabled:opacity-60">{pendente ? "Enviando…" : "Enviar para o financeiro"}</button>
    </form>
  );
}
