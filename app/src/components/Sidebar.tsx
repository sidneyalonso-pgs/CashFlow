"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5 shrink-0">
      <path d={path} />
    </svg>
  );
}

type Section = { label: string | null; icon?: string; items: Array<{ href: string; label: string; icon: string }> };

const NAV_SECTIONS: Section[] = [
  {
    label: null,
    items: [
      { href: "/", label: "Visão geral", icon: "M3 11.5 12 4l9 7.5M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9" },
      { href: "/operacao", label: "Minha Operação", icon: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" },
      { href: "/cash-flow", label: "Cash Flow", icon: "M3 17 9 11l4 4 8-8M21 7h-6M21 7v6" },
      { href: "/pagamentos", label: "Pagamentos", icon: "M2 7h20v12H2V7Zm0 4h20M6 15h4" },
      { href: "/receitas", label: "Receitas", icon: "M12 2v20M17 5.5c0-1.5-2-2.5-5-2.5s-5 1.2-5 3 2 2.7 5 3 5 1.3 5 3-2 3-5 3-5-1-5-2.5" },
    ],
  },
  {
    label: "Operações",
    items: [
      { href: "/operacoes/central-piloto", label: "Central Piloto", icon: "M12 2v6m0 8v6m10-10h-6M8 12H2m15.5-7.5-4.2 4.2m-6.6 6.6-4.2 4.2m14.9 0-4.2-4.2M8.9 8.9 4.7 4.7" },
    ],
  },
  {
    label: "Faturamento",
    icon: "M9 7H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M9 7h6M9 12h6M9 16h4",
    items: [
      { href: "/faturamento", label: "Faturamento", icon: "M9 7H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M9 7h6M9 12h6M9 16h4" },
      { href: "/novo-baas", label: "Novo contrato BaaS", icon: "M12 5v14m-7-7h14" },
      { href: "/novo-baas/meus", label: "Meus contratos", icon: "M7 3h7l4 4v14H7V3Zm7 0v4h4M9 12h6M9 16h4" },
      { href: "/faturamento/setup", label: "Débitos de setup", icon: "M12 8v8m-4-4h8M4 6h16v12H4z" },
      { href: "/faturamento/notas-debito", label: "Notas de débito", icon: "M7 3h7l4 4v14H7V3Zm7 0v4h4M9 12h6M9 16h6" },
    ],
  },
  {
    label: "Financeiro",
    icon: "M7 16l-4-4m0 0l4-4m-4 4h18M17 8l4 4m0 0l-4 4m4-4H3",
    items: [
      { href: "/transferencias", label: "Transferências", icon: "M7 16l-4-4m0 0l4-4m-4 4h18M17 8l4 4m0 0l-4 4m4-4H3" },
      { href: "/investimentos", label: "Investimentos", icon: "M4 19h16M7 19v-6m5 6V8m5 11v-9" },
      { href: "/conciliacao", label: "Conciliação", icon: "M4 21V10l8-6 8 6v11M9 21v-6h6v6M4 10h16" },
    ],
  },
  {
    label: "Análise",
    icon: "M4 19h16M7 19v-6m5 6V8m5 11v-9",
    items: [
      { href: "/movimentacoes", label: "Extrato geral", icon: "M7 4v11M7 15 3.5 11.5M7 15l3.5-3.5M17 20V9M17 9l3.5 3.5M17 9l-3.5 3.5" },
      { href: "/fpa", label: "FP&A", icon: "M4 4h16v16H4V4Zm3 4h2m3 0h7M7 12h2m3 0h4m-9 4h2m3 0h7" },
      { href: "/relatorios", label: "Relatórios", icon: "M7 3h7l4 4v14H7V3Zm7 0v4h4M9 12h6M9 16h6" },
    ],
  },
  {
    label: "Sistema",
    icon: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z",
    items: [
      { href: "/cadastros", label: "Cadastros", icon: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" },
      { href: "/configuracoes", label: "Configurações", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm8-3a8 8 0 0 0-.15-1.5l2-1.5-2-3.4-2.3.9a8 8 0 0 0-2.6-1.5L14.5 2h-5l-.45 2.5a8 8 0 0 0-2.6 1.5l-2.3-.9-2 3.4 2 1.5A8 8 0 0 0 4 12a8 8 0 0 0 .15 1.5l-2 1.5 2 3.4 2.3-.9a8 8 0 0 0 2.6 1.5L9.5 22h5l.45-2.5a8 8 0 0 0 2.6-1.5l2.3.9 2-3.4-2-1.5A8 8 0 0 0 20 12Z" },
    ],
  },
];

const STORAGE_KEY = "ps-sidebar-collapsed";
const ALL_HREFS = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.href));

// entre hrefs que compartilham prefixo (ex: /faturamento e /faturamento/notas-debito),
// o match mais especifico e' quem fica ativo
function isActive(pathname: string | null, href: string) {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  if (pathname !== href && !pathname.startsWith(href + "/")) return false;
  const moreSpecific = ALL_HREFS.some(
    (other) => other !== href && other.length > href.length && (pathname === other || pathname.startsWith(other + "/"))
  );
  return !moreSpecific;
}

const BARRA = "before:absolute before:-left-3 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r before:bg-ps-mint";

/**
 * O papel "diretoria" só enxerga a Posição Executiva, e "piloto" só a Central Piloto — não
 * adianta oferecer caminho que o servidor vai barrar. O bloqueio de verdade está no middleware.
 *
 * Grupos com mais de um item viram sanfona: um aberto por vez, e o grupo da tela atual abre sozinho.
 */
export function Sidebar({ role }: { role?: string | null }) {
  const [collapsed, setCollapsed] = useState(false);
  const [aberto, setAberto] = useState<string | null>(null);
  const pathname = usePathname();
  const secoes: Section[] =
    role === "diretoria"
      ? NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.href === "/") })).filter((s) => s.items.length)
      : role === "comercial"
      ? NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.href === "/novo-baas" || i.href === "/novo-baas/meus") })).filter((s) => s.items.length)
      : role === "piloto"
      ? NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.href === "/operacoes/central-piloto") })).filter((s) => s.items.length)
      : NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => i.href !== "/") })).filter((s) => s.items.length);

  const ehGrupo = (s: Section) => !!s.label && s.items.length > 1;
  const grupoAtivo = secoes.find((s) => ehGrupo(s) && s.items.some((i) => isActive(pathname, i.href)))?.label ?? null;

  useEffect(() => {
    setCollapsed(localStorage.getItem(STORAGE_KEY) === "1");
  }, []);
  // ao navegar, abre o grupo da tela atual (e fecha o anterior)
  useEffect(() => {
    if (grupoAtivo) setAberto(grupoAtivo);
  }, [grupoAtivo]);

  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
  }

  const linkPlano = (item: Section["items"][number]) => {
    const active = isActive(pathname, item.href);
    return (
      <Link
        key={item.href}
        href={item.href}
        title={collapsed ? item.label : undefined}
        aria-current={active ? "page" : undefined}
        className={`relative flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[15px] transition-colors ${
          active ? `bg-white/10 text-white font-medium ${BARRA}` : "text-white/70 hover:bg-white/5 hover:text-white"
        } ${collapsed ? "justify-center" : ""}`}
      >
        <Icon path={item.icon} />
        {!collapsed && <span>{item.label}</span>}
      </Link>
    );
  };

  return (
    <aside
      className={`${
        collapsed ? "w-16" : "w-64"
      } shrink-0 sticky top-0 self-start h-screen bg-ps-navy text-white flex flex-col transition-[width] duration-200 overflow-x-hidden overflow-y-auto`}
    >
      <div className="pointer-events-none absolute -top-24 -left-16 w-64 h-64 rounded-full bg-ps-green/10 blur-3xl" />

      <div className="relative px-3 h-[132px] border-b border-white/10 flex items-center justify-center">
        {!collapsed && (
          <div className="inline-flex flex-col items-end">
            <img src="/logos/pagsmile-logo-transparent.png" alt="PagSmile" className="h-10" />
            <p className="-mt-1 text-[13px] text-white/60 font-mono tracking-[0.2em] uppercase">Treasury</p>
          </div>
        )}
        <button
          onClick={toggle}
          title={collapsed ? "Expandir menu" : "Recolher menu"}
          aria-label={collapsed ? "Expandir menu" : "Recolher menu"}
          className={`text-white/60 hover:text-white hover:bg-white/10 rounded-ps-sm p-1.5 transition-colors ${collapsed ? "mx-auto" : "absolute top-2 right-2"}`}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`w-4 h-4 transition-transform ${collapsed ? "rotate-180" : ""}`}>
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
      </div>

      <nav className="relative flex-1 px-3 py-4 space-y-1" aria-label="Menu principal">
        {secoes.map((section, idx) => {
          // menu recolhido, item solto ou grupo de um item só: link direto
          if (collapsed || !ehGrupo(section)) {
            return (
              <div key={section.label ?? `secao-${idx}`} className={`space-y-1 ${idx > 0 && collapsed ? "pt-2 mt-2 border-t border-white/10" : ""}`}>
                {section.items.map(linkPlano)}
              </div>
            );
          }
          const aberta = aberto === section.label;
          const temAtivo = section.label === grupoAtivo;
          const idGrupo = `grupo-${idx}`;
          return (
            <div key={section.label}>
              <button
                type="button"
                aria-expanded={aberta}
                aria-controls={idGrupo}
                onClick={() => setAberto(aberta ? null : section.label)}
                className={`relative flex w-full items-center gap-3 px-3.5 py-2.5 rounded-xl text-[15px] transition-colors ${
                  temAtivo ? `text-white font-medium ${BARRA}` : "text-white/70 hover:bg-white/5 hover:text-white"
                } ${aberta ? "bg-white/5" : ""}`}
              >
                <Icon path={section.icon ?? section.items[0].icon} />
                <span className="flex-1 text-left">{section.label}</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`w-4 h-4 shrink-0 text-white/50 transition-transform motion-reduce:transition-none ${aberta ? "rotate-180" : ""}`} aria-hidden="true">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
              <div id={idGrupo} className={`grid transition-[grid-template-rows] duration-200 motion-reduce:transition-none ${aberta ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                <div className="overflow-hidden">
                  <ul className="ml-[26px] mt-1 mb-1 space-y-0.5 border-l border-white/10 pl-3">
                    {section.items.map((item) => {
                      const active = isActive(pathname, item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            tabIndex={aberta ? 0 : -1}
                            aria-current={active ? "page" : undefined}
                            className={`block rounded-lg px-3 py-2 text-sm transition-colors ${
                              active ? "bg-white/10 text-white font-medium" : "text-white/60 hover:bg-white/5 hover:text-white"
                            }`}
                          >
                            {item.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}
