"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Portal } from "./Portal";
import { Icon } from "./nav/icons";
import { useNav } from "./nav/NavProvider";
import { destinoAtivo, type IconeNome, type NavItem, type NavLeaf } from "@/lib/navigation/config";

/**
 * Sidebar 2.0 (padrão Forja). Lê tudo de lib/navigation/config.ts, já filtrado pelo perfil — o
 * mesmo filtro da paleta de comandos e dos favoritos. Esconder item não é controle de acesso:
 * quem barra a rota é o middleware.
 *
 * Aberto (248px): grupos com título, submenus em sanfona (um aberto por vez; o da rota atual abre
 * sozinho), favoritos, busca. Recolhido (68px): só os módulos, com tooltip; módulo com submenu
 * abre um flyout à direita, fora da área de rolagem.
 */

const FOCO = "outline-none focus-visible:ring-2 focus-visible:ring-[#86EDC0]";
const BARRA = "before:absolute before:left-0 before:top-2.5 before:bottom-2.5 before:w-[3px] before:rounded-full before:bg-[#86EDC0]";

type Tip = { label: string; top: number; left: number };
type Fly = { id: string; top: number; left: number };

function Flyout({ item, pos, ativoId, gatilho, onClose }: { item: NavItem & { children?: NavLeaf[] }; pos: Fly; ativoId?: string; gatilho: HTMLElement | null; onClose: (devolverFoco: boolean) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(pos.top);

  // mantém o flyout inteiro dentro da janela (sem cortar no rodapé)
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    setTop(Math.max(8, Math.min(pos.top, window.innerHeight - h - 8)));
  }, [pos.top, item.id]);

  useEffect(() => {
    ref.current?.querySelector("a")?.focus();
    const fora = (e: MouseEvent) => {
      const alvo = e.target as Node;
      if (!ref.current?.contains(alvo) && !gatilho?.contains(alvo)) onClose(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose(true);
      }
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Portal>
      <div ref={ref} style={{ top, left: pos.left, maxHeight: "calc(100vh - 16px)" }} className="fixed z-[70] min-w-[230px] overflow-y-auto rounded-xl border border-[#E0E8E5] bg-white p-2 text-[#18352F] shadow-[0_12px_36px_rgba(16,47,42,0.18)] print:hidden">
        <nav aria-label={item.label}>
          <p className="px-3 pb-1.5 pt-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-[#657A74]">{item.label}</p>
          <ul>
            {item.children?.map((c) => (
              <li key={c.id}>
                <Link
                  href={c.href}
                  onClick={() => onClose(false)}
                  aria-current={ativoId === c.id ? "page" : undefined}
                  className={`block rounded-lg px-3 py-2.5 text-[13px] transition-colors ${FOCO} focus-visible:ring-[#46aa84] ${ativoId === c.id ? "bg-[#E7F4EE] font-semibold text-[#176448]" : "hover:bg-[#F1F6F4]"}`}
                >
                  {c.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </Portal>
  );
}

function Painel({ compacto, drawer }: { compacto: boolean; drawer?: boolean }) {
  const { grupos, favoritos, toggleCollapsed, abrirPaleta, fecharMobile } = useNav();
  // a marca leva ao início do perfil: Minha Operação para quem a tem, senão o primeiro destino liberado
  const primeiro = grupos[0]?.items[0];
  const inicio = primeiro?.children?.[0]?.href ?? primeiro?.href ?? "/";
  const pathname = usePathname();
  const ativo = destinoAtivo(pathname)?.destino ?? null;
  const [aberto, setAberto] = useState<string | null>(ativo?.item.children ? ativo.item.id : null);
  const [maisFav, setMaisFav] = useState(false);
  const [tip, setTip] = useState<Tip | null>(null);
  const [fly, setFly] = useState<Fly | null>(null);
  const gatilho = useRef<HTMLElement | null>(null);

  // ao navegar, abre o grupo da tela atual (e fecha o anterior)
  useEffect(() => {
    if (ativo?.item.children) setAberto(ativo.item.id);
  }, [ativo?.item.id, ativo?.item.children]);

  // trocar de rota, recolher/expandir ou redimensionar fecha flyout e tooltip
  useEffect(() => {
    setFly(null);
    setTip(null);
  }, [pathname, compacto]);
  useEffect(() => {
    const fechar = () => {
      setFly(null);
      setTip(null);
    };
    window.addEventListener("resize", fechar);
    return () => window.removeEventListener("resize", fechar);
  }, []);

  const mostrarTip = (e: React.SyntheticEvent<HTMLElement>, label: string) => {
    if (!compacto) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 10 });
  };
  const tipProps = (label: string) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => mostrarTip(e, label),
    onFocus: (e: React.FocusEvent<HTMLElement>) => mostrarTip(e, label),
    onMouseLeave: () => setTip(null),
    onBlur: () => setTip(null),
  });

  const dimensao = compacto ? "h-11 justify-center" : "h-10 gap-3 px-3";
  const classeItem = (ativoDireto: boolean, pai = false) =>
    `relative flex w-full items-center rounded-lg text-[13.5px] transition-colors motion-reduce:transition-none ${FOCO} ${dimensao} ${
      ativoDireto ? `bg-[#24594B] font-semibold text-[#86EDC0] ${BARRA}` : pai ? `font-semibold text-[#86EDC0] hover:bg-white/[0.06] ${BARRA}` : "text-[#D3E3DD] hover:bg-white/[0.06]"
    }`;

  const linkSimples = (key: string, href: string, label: string, icon: IconeNome, ehAtivo: boolean, dica?: string) => (
    <Link key={key} href={href} aria-current={ehAtivo ? "page" : undefined} aria-label={compacto ? label : undefined} title={!compacto ? dica : undefined} className={classeItem(ehAtivo)} {...(compacto ? tipProps(label) : {})}>
      <Icon name={icon} />
      {!compacto && <span className="min-w-0 flex-1 truncate">{label}</span>}
    </Link>
  );

  const itemGrupo = (it: NavItem & { children?: NavLeaf[] }) => {
    const temAtivo = ativo?.item.id === it.id;
    const idLista = `sub-${it.id}`;
    if (compacto) {
      const aberta = fly?.id === it.id;
      return (
        <button
          key={it.id}
          type="button"
          aria-label={it.label}
          aria-expanded={aberta}
          aria-controls={undefined}
          className={classeItem(temAtivo)}
          {...tipProps(it.label)}
          onClick={(e) => {
            const el = e.currentTarget;
            gatilho.current = el;
            const r = el.getBoundingClientRect();
            setTip(null);
            setFly(aberta ? null : { id: it.id, top: r.top, left: r.right + 8 });
          }}
        >
          <Icon name={it.icon} />
        </button>
      );
    }
    const aberta = aberto === it.id;
    return (
      <div key={it.id}>
        <button type="button" aria-expanded={aberta} aria-controls={idLista} onClick={() => setAberto(aberta ? null : it.id)} className={classeItem(false, temAtivo)}>
          <Icon name={it.icon} />
          <span className="min-w-0 flex-1 truncate text-left">{it.label}</span>
          <Icon name="chevD" className={`h-3.5 w-3.5 opacity-70 transition-transform motion-reduce:transition-none ${aberta ? "rotate-180" : ""}`} />
        </button>
        <div id={idLista} aria-hidden={!aberta} className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${aberta ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
          <div className="overflow-hidden">
            <ul className="my-1 ml-[21px] space-y-0.5 border-l border-white/15 pl-2.5">
              {it.children?.map((c) => {
                const ehAtivo = ativo?.id === c.id;
                return (
                  <li key={c.id}>
                    <Link
                      href={c.href}
                      tabIndex={aberta ? 0 : -1}
                      aria-current={ehAtivo ? "page" : undefined}
                      className={`flex h-9 items-center rounded-md px-3 text-[13px] transition-colors motion-reduce:transition-none ${FOCO} ${ehAtivo ? "bg-white/10 font-semibold text-[#86EDC0]" : "text-[#B9D0C8] hover:bg-white/[0.06] hover:text-[#D3E3DD]"}`}
                    >
                      <span className="truncate">{c.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    );
  };

  const itemFly = fly ? grupos.flatMap((g) => g.items).find((i) => i.id === fly.id) : null;
  const tituloRecolher = compacto ? "Expandir menu" : "Recolher menu";

  return (
    <>
      {/* marca + controle de recolhimento */}
      <div className={`flex h-[72px] shrink-0 items-center border-b border-white/10 ${compacto ? "justify-center px-0" : "gap-2 px-4"}`}>
        {compacto ? (
          <Link href={inicio} aria-label="Pagsmile Treasury — ir para o início" className={`block h-9 w-9 overflow-hidden rounded ${FOCO}`} {...tipProps("Início")}>
            <img src="/logos/pagsmile-logo-transparent.png" alt="" className="h-9 w-auto max-w-none" />
          </Link>
        ) : (
          <>
            <Link href={inicio} aria-label="Pagsmile Treasury — ir para o início" className={`min-w-0 flex-1 rounded ${FOCO}`}>
              <img src="/logos/pagsmile-logo-transparent.png" alt="Pagsmile" className="h-8 w-auto" />
              <p className="mt-0.5 pl-px font-mono text-[10px] uppercase tracking-[0.3em] text-[#9DBBB1]">Treasury</p>
            </Link>
            <button type="button" onClick={drawer ? fecharMobile : toggleCollapsed} aria-label={drawer ? "Fechar menu" : "Recolher menu"} title={drawer ? "Fechar menu" : "Recolher menu"} className={`grid h-8 w-8 place-items-center rounded-lg text-[#D3E3DD] hover:bg-white/10 ${FOCO}`}>
              <Icon name={drawer ? "x" : "panelLeft"} />
            </button>
          </>
        )}
      </div>

      {/* busca */}
      <div className={`shrink-0 pt-3.5 pb-2 ${compacto ? "px-3" : "px-2.5"}`}>
        {compacto ? (
          <button type="button" onClick={abrirPaleta} aria-label="Buscar no Treasury (Ctrl K)" aria-keyshortcuts="Control+K Meta+K" className={`grid h-11 w-full place-items-center rounded-lg border border-white/15 bg-white/[0.04] text-[#D3E3DD] hover:bg-white/10 ${FOCO}`} {...tipProps("Buscar (Ctrl K)")}>
            <Icon name="search" />
          </button>
        ) : (
          <button type="button" onClick={abrirPaleta} aria-keyshortcuts="Control+K Meta+K" className={`flex h-10 w-full items-center gap-2.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 text-left text-[12.5px] text-[#B9D0C8] hover:bg-white/10 ${FOCO}`}>
            <Icon name="search" className="h-[17px] w-[17px]" />
            <span className="flex-1 truncate">Buscar no Treasury</span>
            <kbd className="rounded border border-white/20 px-1.5 py-0.5 font-sans text-[10px] text-[#9DBBB1]">Ctrl K</kbd>
          </button>
        )}
      </div>

      {/* só esta área rola; marca, busca e rodapé ficam parados */}
      <nav
        aria-label="Menu principal"
        onScroll={() => {
          setTip(null);
          setFly(null);
        }}
        className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-3 [scrollbar-color:#386358_transparent] [scrollbar-width:thin] ${compacto ? "px-3" : "px-2.5"}`}
      >
        {!compacto && favoritos.length > 0 && (
          <div className="mt-3">
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-[#9DBBB1]">Favoritos</p>
            <div className="space-y-0.5">{(maisFav ? favoritos : favoritos.slice(0, 5)).map((d) => linkSimples(`fav-${d.id}`, d.href, d.label, d.icon, ativo?.id === d.id, d.contexto))}</div>
            {favoritos.length > 5 && (
              <button type="button" onClick={() => setMaisFav((v) => !v)} className={`mt-1 w-full rounded-md px-3 py-1.5 text-left text-[12px] text-[#9DBBB1] hover:text-[#D3E3DD] ${FOCO}`}>
                {maisFav ? "Ver menos" : `Ver mais (${favoritos.length - 5})`}
              </button>
            )}
          </div>
        )}

        {grupos.map((g, i) => (
          <div key={g.id} className={compacto ? (i === 0 ? "pt-1" : "mt-2.5 border-t border-white/10 pt-2.5") : "mt-5 first:mt-3"}>
            {!compacto && <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-[#9DBBB1]">{g.label}</p>}
            <div className={compacto ? "space-y-1" : "space-y-0.5"}>
              {g.items.map((it) => (it.children ? itemGrupo(it) : linkSimples(it.id, it.href!, it.label, it.icon, ativo?.id === it.id)))}
            </div>
          </div>
        ))}
      </nav>

      {/* rodapé (não aparece na gaveta mobile) */}
      {!drawer && (
        <div className={`shrink-0 border-t border-white/10 py-2 ${compacto ? "px-3" : "px-2.5"}`}>
          <button type="button" onClick={toggleCollapsed} aria-label={tituloRecolher} className={`flex w-full items-center rounded-lg text-[13px] text-[#B9D0C8] transition-colors hover:bg-white/[0.06] hover:text-[#D3E3DD] ${FOCO} ${compacto ? "h-11 justify-center" : "h-10 gap-3 px-3"}`} {...(compacto ? tipProps(tituloRecolher) : {})}>
            <Icon name={compacto ? "panelRight" : "panelLeft"} />
            {!compacto && <span>Recolher menu</span>}
          </button>
        </div>
      )}

      {tip && compacto && (
        <Portal>
          <div role="tooltip" style={{ top: tip.top, left: tip.left }} className="pointer-events-none fixed z-[80] -translate-y-1/2 whitespace-nowrap rounded-md bg-[#18352F] px-2.5 py-1.5 text-xs text-white shadow-lg print:hidden">
            {tip.label}
          </div>
        </Portal>
      )}
      {fly && itemFly && (
        <Flyout
          item={itemFly}
          pos={fly}
          ativoId={ativo?.id}
          gatilho={gatilho.current}
          onClose={(devolverFoco) => {
            setFly(null);
            if (devolverFoco) gatilho.current?.focus();
          }}
        />
      )}
    </>
  );
}

/** Gaveta do mobile: sobreposição com foco contido, Esc e clique fora fecham. */
function Gaveta() {
  const { fecharMobile } = useNav();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null;
    const focaveis = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])') ?? []).filter((el) => el.offsetParent !== null);
    focaveis()[0]?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        fecharMobile();
        return;
      }
      if (e.key !== "Tab") return;
      const lista = focaveis();
      if (lista.length === 0) return;
      const primeiro = lista[0];
      const ultimo = lista[lista.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    };
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("keydown", tecla);
      anterior?.focus?.();
    };
  }, [fecharMobile]);

  return (
    <div className="fixed inset-0 z-[60] md:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
      <div className="absolute inset-0 bg-[#0a1f1c]/60" onClick={fecharMobile} aria-hidden="true" />
      <aside ref={ref} className="relative flex h-full w-[280px] max-w-[85vw] flex-col bg-[#123A35] text-[#D3E3DD] shadow-2xl">
        <Painel compacto={false} drawer />
      </aside>
    </div>
  );
}

export function Sidebar() {
  const { collapsed, pronto, mobileOpen } = useNav();
  return (
    <>
      <aside
        aria-label="Menu lateral"
        className={`sticky top-0 hidden h-screen shrink-0 flex-col self-start bg-[#123A35] text-[#D3E3DD] md:flex print:hidden ${collapsed ? "w-[68px]" : "w-[248px]"} ${pronto ? "transition-[width] duration-200 motion-reduce:transition-none" : ""} supports-[height:100dvh]:h-[100dvh]`}
      >
        <Painel compacto={collapsed} />
      </aside>
      {mobileOpen && <Gaveta />}
    </>
  );
}
