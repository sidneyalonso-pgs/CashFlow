"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Portal } from "../Portal";
import { Icon, type IconeId } from "./icons";
import { useNav } from "./NavProvider";
import { DESTINOS, destinoAtivo, pontuar } from "@/lib/navigation/config";

/**
 * Paleta de comandos (Ctrl/Cmd + K). Pesquisa só no índice local de páginas e ações que o perfil
 * pode ver — nenhuma consulta ao banco, nenhuma busca em registros. Escolher um resultado apenas
 * abre a tela; nada é gravado, baixado ou confirmado daqui.
 */

type Resultado = { chave: string; label: string; contexto: string; href: string; icon: IconeId; secao: "Recentes" | "Ações rápidas" | "Navegação" };

export function CommandPalette() {
  const { paletaAberta, fecharPaleta, grupos, acoes, recentes } = useNav();
  if (!paletaAberta) return null;
  return <Paleta grupos={grupos} acoes={acoes} recentes={recentes} fechar={fecharPaleta} />;
}

function Paleta({ grupos, acoes, recentes, fechar }: { grupos: ReturnType<typeof useNav>["grupos"]; acoes: ReturnType<typeof useNav>["acoes"]; recentes: ReturnType<typeof useNav>["recentes"]; fechar: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const idAtual = destinoAtivo(pathname)?.destino.id;
  const [consulta, setConsulta] = useState("");
  const [sel, setSel] = useState(0);
  const entrada = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLDivElement>(null);

  // devolve o foco a quem abriu a paleta
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    entrada.current?.focus();
    return () => anterior?.focus?.();
  }, []);

  const resultados = useMemo<Resultado[]>(() => {
    const idsVisiveis = new Set(grupos.flatMap((g) => g.items.flatMap((it) => (it.children ? it.children.map((c) => c.id) : [it.id]))));
    const visiveis = DESTINOS.filter((d) => idsVisiveis.has(d.id));
    const q = consulta.trim();
    const dest = (d: (typeof visiveis)[number], secao: Resultado["secao"]): Resultado => ({ chave: `${secao}-${d.id}`, label: d.label, contexto: d.contexto, href: d.href, icon: d.icon, secao });
    const acao = (a: (typeof acoes)[number]): Resultado => ({ chave: a.id, label: a.label, contexto: a.modulo, href: a.href, icon: "plus", secao: "Ações rápidas" });

    if (!q) {
      return [...recentes.filter((d) => d.id !== idAtual).slice(0, 5).map((d) => dest(d, "Recentes")), ...acoes.map(acao)];
    }
    const nav = visiveis
      .map((d) => ({ d, p: pontuar(q, d.label, `${d.contexto} ${d.keywords.join(" ")}`) }))
      .filter((x) => x.p > 0)
      .sort((a, b) => b.p - a.p)
      .map((x) => dest(x.d, "Navegação"));
    const ac = acoes
      .map((a) => ({ a, p: pontuar(q, a.label, `${a.modulo} ${(a.keywords ?? []).join(" ")}`) }))
      .filter((x) => x.p > 0)
      .sort((a, b) => b.p - a.p)
      .map((x) => acao(x.a));
    // sem duplicar a mesma rota: se a ação já aponta para uma página listada, mantém só a ação
    const hrefsAcao = new Set(ac.map((r) => r.href));
    return [...ac, ...nav.filter((r) => !hrefsAcao.has(r.href))];
  }, [consulta, grupos, acoes, recentes, idAtual]);

  useEffect(() => setSel(0), [consulta]);
  useEffect(() => {
    lista.current?.querySelector<HTMLElement>(`[data-i="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  function aoTeclar(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      fechar();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(resultados.length - 1, s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Enter") {
      const r = resultados[sel];
      if (r) {
        e.preventDefault();
        fechar();
        router.push(r.href);
      }
    } else if (e.key === "Tab") {
      e.preventDefault(); // o foco fica no campo; a navegação é pelas setas
    }
  }

  const secoes = (["Recentes", "Ações rápidas", "Navegação"] as const).filter((s) => resultados.some((r) => r.secao === s));
  const idAtivo = resultados[sel] ? `cmd-opt-${sel}` : undefined;

  return (
    <Portal>
      <div className="fixed inset-0 z-[100] flex items-start justify-center bg-[#102c29]/60 px-3 pt-[12vh] print:hidden" onMouseDown={(e) => e.target === e.currentTarget && fechar()}>
        <div role="dialog" aria-modal="true" aria-label="Pesquisa no Treasury" data-paleta="" onKeyDown={aoTeclar} className="w-full max-w-[580px] overflow-hidden rounded-xl border border-[#E0E8E5] bg-white text-[#18352F] shadow-[0_24px_70px_rgba(0,0,0,0.25)]">
          <div className="flex items-center gap-3 border-b border-[#E0E8E5] px-4 py-3.5">
            <Icon name="search" className="h-5 w-5 text-[#657A74]" />
            <input
              ref={entrada}
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              role="combobox"
              aria-expanded="true"
              aria-controls="cmd-lista"
              aria-activedescendant={idAtivo}
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
              placeholder="Buscar página ou ação…"
              className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#8DA19A]"
            />
            <kbd className="rounded border border-[#E0E8E5] px-1.5 py-0.5 font-sans text-[11px] text-[#657A74]">Esc</kbd>
          </div>
          <div ref={lista} id="cmd-lista" role="listbox" aria-label="Resultados" className="max-h-[48vh] overflow-y-auto p-2">
            {resultados.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-[#657A74]">
                Nenhuma página ou ação encontrada para “{consulta.trim()}”.
                <span className="mt-1 block text-xs">A busca cobre páginas e ações do menu, não lançamentos nem cadastros.</span>
              </p>
            ) : (
              secoes.map((s) => (
                <div key={s} role="presentation">
                  <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#657A74]">{s}</p>
                  {resultados.map((r, i) =>
                    r.secao !== s ? null : (
                      <Link
                        key={r.chave}
                        id={`cmd-opt-${i}`}
                        data-i={i}
                        role="option"
                        aria-selected={i === sel}
                        href={r.href}
                        prefetch={false}
                        tabIndex={-1}
                        onClick={fechar}
                        onMouseMove={() => i !== sel && setSel(i)}
                        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${i === sel ? "bg-[#E8F4EF]" : ""}`}
                      >
                        <Icon name={r.icon} className="h-[17px] w-[17px] text-[#528173]" />
                        <span className="min-w-0 flex-1 truncate">{r.label}</span>
                        <span className="shrink-0 text-xs text-[#657A74]">{r.contexto}</span>
                      </Link>
                    )
                  )}
                </div>
              ))
            )}
          </div>
          <div className="border-t border-[#E0E8E5] px-4 py-2.5 text-[11px] text-[#657A74]">↑ ↓ navegar · Enter abrir · Esc fechar</div>
        </div>
      </div>
    </Portal>
  );
}

