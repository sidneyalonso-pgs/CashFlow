"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatBRL } from "@/lib/calculations/money";
import { settlePayment } from "../pagamentos/actions";

export type FilhoView = {
  chave: string;
  texto: string;
  detalhe: string;
  href: string;
  /** presente nos pagamentos: habilita a baixa dentro do painel */
  pag?: {
    id: string;
    valor: number;
    vencimento: string;
    contaId: string | null;
    fornecedor: string;
    descricao: string;
    empresa: string;
    dica: boolean;
  };
};

const dataBR = (iso: string) => iso.split("-").reverse().join("/");

export function FilhosDrawer({
  filhos,
  contas,
  qtd,
  href,
  motivo,
}: {
  filhos: FilhoView[];
  contas: Array<{ id: string; nome: string }>;
  qtd: number;
  href: string;
  motivo: string;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState<FilhoView | null>(null);
  const [baixados, setBaixados] = useState<Set<string>>(new Set());
  const [valor, setValor] = useState("");
  const [data, setData] = useState("");
  const [conta, setConta] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const fechar = useRef<HTMLButtonElement>(null);
  const origem = useRef<HTMLElement | null>(null);

  function abrir(f: FilhoView, el: HTMLElement) {
    origem.current = el;
    setErro(null);
    setValor(f.pag ? String(f.pag.valor) : "");
    setData(""); // a data nunca é sugerida: a baixa muda o saldo da conta
    setConta(f.pag?.contaId ?? "");
    setAberto(f);
  }
  function encerrar() {
    setAberto(null);
    origem.current?.focus();
  }

  useEffect(() => {
    if (!aberto) return;
    fechar.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && encerrar();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  function baixar() {
    if (!aberto?.pag) return;
    const v = Number(valor.replace(",", "."));
    if (!v || v <= 0) return setErro("Informe um valor maior que zero.");
    if (!data) return setErro("Informe a data real do pagamento.");
    const id = aberto.pag.id;
    startTransition(async () => {
      const r = await settlePayment(id, v, data, conta || null);
      if (r.error) return setErro(r.error);
      setBaixados((prev) => new Set(prev).add(id));
      setAberto(null);
      router.refresh();
    });
  }

  return (
    <>
      <ul className="divide-y divide-ps-navy/5 rounded-ps-sm border border-ps-navy/10 bg-white text-sm">
        {filhos.map((f) => {
          const feito = f.pag && baixados.has(f.pag.id);
          const corpo = (
            <>
              <span className={`truncate text-ps-ink ${feito ? "line-through opacity-60" : ""}`}>{f.texto}</span>
              <span className="shrink-0 text-xs text-ps-muted tabular-nums">{feito ? "baixado" : f.detalhe}</span>
            </>
          );
          return (
            <li key={f.chave}>
              {f.pag ? (
                <button
                  type="button"
                  disabled={feito}
                  onClick={(e) => abrir(f, e.currentTarget)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left hover:bg-ps-bg-2/60 disabled:cursor-default"
                >
                  {corpo}
                </button>
              ) : (
                <Link href={f.href} className="flex items-center justify-between gap-3 px-3 py-1.5 hover:bg-ps-bg-2/60">
                  {corpo}
                </Link>
              )}
            </li>
          );
        })}
        {qtd > filhos.length && (
          <li className="px-3 py-1.5 text-xs text-ps-muted">
            Mostrando {filhos.length} de {qtd}.{" "}
            <Link href={href} className="underline">
              Ver todos
            </Link>
          </li>
        )}
      </ul>

      {aberto && (
        <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
          <div className="absolute inset-0 bg-ps-navy-900/40" onClick={encerrar} aria-hidden="true" />
          <aside role="dialog" aria-modal="true" aria-label="Detalhe do item" className="relative flex h-full w-full max-w-[440px] flex-col bg-white shadow-xl">
            <header className="flex items-start justify-between gap-3 border-b border-ps-navy/10 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">{aberto.pag ? "Pagamento" : "Item"}</p>
                <h3 className="mt-0.5 text-base font-semibold text-ps-ink">{aberto.pag?.fornecedor ?? aberto.texto}</h3>
              </div>
              <button ref={fechar} type="button" onClick={encerrar} className="rounded-full border border-ps-navy/15 px-3 py-1 text-xs hover:bg-ps-bg-2">
                Fechar
              </button>
            </header>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 text-sm">
              {aberto.pag ? (
                <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2">
                  <dt className="text-ps-muted">Descrição</dt>
                  <dd className="text-ps-ink">{aberto.pag.descricao || "—"}</dd>
                  <dt className="text-ps-muted">Empresa</dt>
                  <dd className="text-ps-ink">{aberto.pag.empresa || "—"}</dd>
                  <dt className="text-ps-muted">Vencimento</dt>
                  <dd className="text-ps-ink">{dataBR(aberto.pag.vencimento)}</dd>
                  <dt className="text-ps-muted">Valor previsto</dt>
                  <dd className="font-semibold tabular-nums text-ps-ink">{formatBRL(aberto.pag.valor)}</dd>
                </dl>
              ) : (
                <p className="text-ps-ink">{aberto.detalhe}</p>
              )}

              <p className="rounded-ps-sm bg-ps-bg-2 px-3 py-2 text-xs text-ps-muted">
                <strong className="text-ps-ink">Por que está aqui:</strong> {motivo}
              </p>
              {aberto.pag?.dica && (
                <p className="rounded-ps-sm border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  ⚑ Há uma saída no extrato com este valor, na janela de datas. É só sugestão: confira antes de dar baixa.
                </p>
              )}

              {aberto.pag && (
                <form
                  className="space-y-3 border-t border-ps-navy/10 pt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    baixar();
                  }}
                >
                  <p className="text-xs text-ps-muted">A baixa registra o pagamento no caixa e muda o saldo da conta.</p>
                  <label className="block">
                    <span className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">Valor pago</span>
                    <input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" className="mt-1 w-full rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm" />
                  </label>
                  <label className="block">
                    <span className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">Data do pagamento</span>
                    <input type="date" required value={data} onChange={(e) => setData(e.target.value)} className="mt-1 w-full rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm" />
                  </label>
                  <label className="block">
                    <span className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">Conta</span>
                    <select value={conta} onChange={(e) => setConta(e.target.value)} className="mt-1 w-full rounded-ps-sm border border-ps-navy/15 bg-white px-3 py-2 text-sm">
                      <option value="">Sem conta informada</option>
                      {contas.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                  {erro && (
                    <p role="alert" className="text-sm text-red-700">
                      {erro}
                    </p>
                  )}
                  <button type="submit" disabled={isPending} className="w-full rounded-full bg-ps-green py-2.5 text-sm font-semibold text-ps-navy-900 disabled:opacity-60">
                    {isPending ? "Baixando..." : "Dar baixa"}
                  </button>
                </form>
              )}
            </div>

            <footer className="border-t border-ps-navy/10 px-5 py-3">
              <Link href={aberto.href} className="text-xs text-ps-navy underline">
                Abrir o registro completo
              </Link>
            </footer>
          </aside>
        </div>
      )}
    </>
  );
}
