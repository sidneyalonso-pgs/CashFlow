"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { anexarComprovante, prepararUploadContrato } from "../actions";

type Item = { id: string; contrato_codigo: string; cliente_nome: string; parcela_num: number; parcelas_total: number; valor: number; vencimento: string; status: string; comprovante_em: string | null };
const brl = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

export function MeusLancamentos({ itens }: { itens: Item[] }) {
  const router = useRouter();
  const [pendente, start] = useTransition();
  const [arquivos, setArquivos] = useState<Record<string, File[]>>({});
  const [erro, setErro] = useState<Record<string, string>>({});

  function enviar(id: string) {
    const files = arquivos[id] ?? [];
    if (!files.length || files.length > 5) return setErro({ ...erro, [id]: "Selecione de 1 a 5 comprovantes." });
    if (files.some((c) => !["application/pdf", "image/png", "image/jpeg"].includes(c.type) || c.size > 15 * 1024 * 1024))
      return setErro({ ...erro, [id]: "Use PDF, PNG ou JPG de até 15 MB." });
    start(async () => {
      const paths: string[] = [];
      for (const c of files) {
        const ext = c.type === "application/pdf" ? "pdf" : c.type === "image/png" ? "png" : "jpg";
        const pr = await prepararUploadContrato(ext);
        if (pr.error || !pr.path || !pr.token) return setErro({ ...erro, [id]: pr.error ?? "Falha ao preparar o envio." });
        const { error } = await createClient().storage.from("contratos-baas").uploadToSignedUrl(pr.path, pr.token, c, { contentType: c.type });
        if (error) return setErro({ ...erro, [id]: "Não foi possível enviar o arquivo. Tente novamente." });
        paths.push(pr.path);
      }
      const r = await anexarComprovante(id, paths);
      if (r.error) return setErro({ ...erro, [id]: r.error });
      setErro({ ...erro, [id]: "" });
      setArquivos({ ...arquivos, [id]: [] });
      router.refresh();
    });
  }

  if (itens.length === 0) return <p className="text-sm text-ps-muted">Nenhum pagamento via Pix em aberto.</p>;
  return (
    <div className="space-y-3 max-w-2xl">
      {itens.map((p) => (
        <div key={p.id} className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-4">
          <p className="font-medium text-ps-ink">{p.cliente_nome} <span className="text-xs text-ps-muted">· parcela {p.parcela_num}/{p.parcelas_total} · {p.contrato_codigo}</span></p>
          <p className="text-sm">{brl(p.valor)} · pagamento previsto para {dataBR(p.vencimento)}</p>
          <p className="text-xs text-ps-muted mt-1">
            {p.status === "aguardando_conferencia" ? "Aguardando aprovação do financeiro" : "Aprovado pelo financeiro"}
            {p.comprovante_em ? ` · comprovante enviado em ${dataBR(p.comprovante_em)}` : " · comprovante pendente"}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input type="file" multiple accept="application/pdf,image/png,image/jpeg" className="text-sm"
              onChange={(e) => setArquivos({ ...arquivos, [p.id]: Array.from(e.target.files ?? []) })} />
            <button disabled={pendente} onClick={() => enviar(p.id)} className="rounded-full border border-ps-navy/20 px-3 py-1 text-xs hover:bg-ps-bg-2 disabled:opacity-50">
              {p.comprovante_em ? "Substituir comprovante" : "Enviar comprovante"}
            </button>
          </div>
          {erro[p.id] && <p className="text-sm text-red-600 mt-2">{erro[p.id]}</p>}
        </div>
      ))}
    </div>
  );
}
