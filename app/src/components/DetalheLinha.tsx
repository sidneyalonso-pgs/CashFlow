"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";

export type CampoDetalhe = { rotulo: string; valor: string };
export type LinkDetalhe = { href: string; rotulo: string };

/**
 * Painel lateral de leitura: abre sem sair da lista (filtro, página e rolagem ficam como estão).
 * Só exibe dados já carregados na linha; ações vão pelos links para as telas que já existem.
 */
export function DetalheLinha({
  titulo,
  subtitulo,
  campos,
  links,
}: {
  titulo: string;
  subtitulo?: string;
  campos: CampoDetalhe[];
  links: LinkDetalhe[];
}) {
  const [aberto, setAberto] = useState(false);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);

  function fechar() {
    setAberto(false);
    botao.current?.focus();
  }

  useEffect(() => {
    if (!aberto) return;
    painel.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAberto(false);
        botao.current?.focus();
      }
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [aberto]);

  return (
    <>
      <button
        ref={botao}
        type="button"
        onClick={() => setAberto(true)}
        title={titulo}
        className="font-medium text-ps-ink hover:underline text-left max-w-full truncate"
      >
        {titulo}
      </button>
      {aberto &&
        createPortal(
          <div className="fixed inset-0 z-50 print:hidden" role="presentation">
            <div className="absolute inset-0 bg-black/30" onClick={fechar} aria-hidden="true" />
            <div
              ref={painel}
              role="dialog"
              aria-modal="true"
              aria-label={`Detalhe: ${titulo}`}
              tabIndex={-1}
              className="absolute right-0 top-0 h-full w-full max-w-md bg-white shadow-ps border-l border-ps-navy/10 flex flex-col outline-none"
            >
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-ps-navy/10">
                <div className="min-w-0">
                  <p className="text-base font-semibold text-ps-ink break-words">{titulo}</p>
                  {subtitulo && <p className="text-sm text-ps-muted mt-0.5">{subtitulo}</p>}
                </div>
                <button type="button" onClick={fechar} className="text-sm text-ps-muted hover:text-ps-ink border border-ps-navy/15 rounded-ps-sm px-2.5 py-1">
                  Fechar
                </button>
              </div>
              <dl className="flex-1 overflow-auto px-5 py-4 space-y-3">
                {campos.map((c) => (
                  <div key={c.rotulo}>
                    <dt className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">{c.rotulo}</dt>
                    <dd className="text-sm text-ps-ink mt-0.5 break-words tabular-nums">{c.valor || "—"}</dd>
                  </div>
                ))}
              </dl>
              {links.length > 0 && (
                <div className="px-5 py-4 border-t border-ps-navy/10 flex flex-wrap gap-2">
                  {links.map((l, i) => (
                    <Link
                      key={l.href}
                      href={l.href}
                      className={`text-sm rounded-ps-sm px-3 py-2 ${i === 0 ? "bg-ps-navy text-white hover:bg-ps-navy-700" : "border border-ps-navy/15 text-ps-ink hover:bg-ps-bg-2"}`}
                    >
                      {l.rotulo}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
