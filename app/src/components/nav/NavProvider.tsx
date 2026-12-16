"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { arvoreVisivel, acoesVisiveis, destinoAtivo, destinoPorId, type Destino, type GrupoVisivel, type NavAction } from "@/lib/navigation/config";

/**
 * Estado de interface da navegação: menu aberto/recolhido, favoritos, páginas recentes, paleta de
 * comandos e gaveta mobile. Preferência local por usuário e por navegador (localStorage, chave
 * versionada com o ID do usuário) — não há tabela nem chamada ao banco para isso, e nada
 * financeiro é guardado, só IDs estáveis de navegação.
 */

type Prefs = { collapsed: boolean | null; favs: string[]; recent: string[] };
const VAZIO: Prefs = { collapsed: null, favs: [], recent: [] };
const MAX_RECENTES = 6;
const CHAVE_ANTIGA = "ps-sidebar-collapsed";

type Ctx = {
  role?: string | null;
  grupos: GrupoVisivel[];
  acoes: NavAction[];
  collapsed: boolean;
  toggleCollapsed: () => void;
  pronto: boolean;
  mobileOpen: boolean;
  abrirMobile: () => void;
  fecharMobile: () => void;
  paletaAberta: boolean;
  abrirPaleta: () => void;
  fecharPaleta: () => void;
  favoritos: Destino[];
  ehFavorito: (id: string) => boolean;
  alternarFavorito: (id: string) => void;
  recentes: Destino[];
};

const NavCtx = createContext<Ctx | null>(null);
export function useNav() {
  const c = useContext(NavCtx);
  if (!c) throw new Error("useNav fora do NavProvider");
  return c;
}

const useIso = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function ler(chave: string): Prefs {
  try {
    const bruto = localStorage.getItem(chave);
    if (bruto) {
      const j = JSON.parse(bruto);
      const lista = (v: unknown) => (Array.isArray(v) ? Array.from(new Set(v.filter((x): x is string => typeof x === "string"))) : []);
      return { collapsed: typeof j?.collapsed === "boolean" ? j.collapsed : null, favs: lista(j?.favs), recent: lista(j?.recent) };
    }
    // migra a preferência do menu antigo uma única vez
    const antigo = localStorage.getItem(CHAVE_ANTIGA);
    if (antigo === "1" || antigo === "0") return { ...VAZIO, collapsed: antigo === "1" };
  } catch {
    /* localStorage indisponível ou JSON inválido: segue com o padrão */
  }
  return VAZIO;
}

export function NavProvider({ role, userId, children }: { role?: string | null; userId: string; children: React.ReactNode }) {
  const chave = `ps-nav:v1:${userId}`;
  const pathname = usePathname();
  const [prefs, setPrefs] = useState<Prefs>(VAZIO);
  const [pronto, setPronto] = useState(false);
  const [estreito, setEstreito] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletaAberta, setPaletaAberta] = useState(false);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const grupos = useMemo(() => arvoreVisivel(role), [role]);
  const acoes = useMemo(() => acoesVisiveis(role), [role]);

  // lê a preferência antes da primeira pintura do cliente (evita o menu "pulando" de aberto para fechado)
  useIso(() => {
    setPrefs(ler(chave));
    setEstreito(window.innerWidth < 1024);
    setPronto(true);
  }, [chave]);

  // abaixo de 1024px o menu começa recolhido, sem sobrescrever a escolha explícita do usuário
  useEffect(() => {
    const aoRedimensionar = () => setEstreito(window.innerWidth < 1024);
    window.addEventListener("resize", aoRedimensionar);
    return () => window.removeEventListener("resize", aoRedimensionar);
  }, []);

  const salvar = useCallback(
    (prox: Prefs) => {
      setPrefs(prox);
      try {
        localStorage.setItem(chave, JSON.stringify(prox));
      } catch {
        /* sem armazenamento: a preferência vale só nesta sessão */
      }
    },
    [chave]
  );

  const collapsed = prefs.collapsed ?? estreito;
  const toggleCollapsed = useCallback(() => salvar({ ...prefsRef.current, collapsed: !(prefsRef.current.collapsed ?? window.innerWidth < 1024) }), [salvar]);

  // páginas recentes: só IDs de destinos do menu (nunca endereço com parâmetros ou dados)
  useEffect(() => {
    const d = destinoAtivo(pathname)?.destino;
    if (!d || !pronto) return;
    const atual = prefsRef.current;
    if (atual.recent[0] === d.id) return;
    salvar({ ...atual, recent: [d.id, ...atual.recent.filter((x) => x !== d.id)].slice(0, MAX_RECENTES) });
  }, [pathname, pronto, salvar]);

  // navegar fecha a gaveta mobile e a paleta
  useEffect(() => {
    setMobileOpen(false);
    setPaletaAberta(false);
  }, [pathname]);

  // um destino só vale se estiver na árvore já filtrada para o perfil atual (mesmo filtro do menu e da paleta)
  const idsVisiveis = useMemo(() => new Set(grupos.flatMap((g) => g.items.flatMap((it) => (it.children ? it.children.map((c) => c.id) : [it.id])))), [grupos]);
  const permitido = useCallback((d: Destino) => idsVisiveis.has(d.id), [idsVisiveis]);

  // favoritos e recentes são sempre refiltrados pelo que o perfil atual pode ver
  const favoritos = useMemo(() => prefs.favs.map(destinoPorId).filter((d): d is Destino => !!d && permitido(d)), [prefs.favs, permitido]);
  const recentes = useMemo(() => prefs.recent.map(destinoPorId).filter((d): d is Destino => !!d && permitido(d)), [prefs.recent, permitido]);
  const ehFavorito = useCallback((id: string) => favoritos.some((d) => d.id === id), [favoritos]);
  const alternarFavorito = useCallback(
    (id: string) => {
      const d = destinoPorId(id);
      if (!d || !permitido(d)) return;
      const atual = prefsRef.current;
      salvar({ ...atual, favs: atual.favs.includes(id) ? atual.favs.filter((x) => x !== id) : [...atual.favs, id] });
    },
    [salvar, permitido]
  );

  // Ctrl/Cmd + K abre (e fecha) a paleta, sem roubar o atalho de outro diálogo já aberto
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      const outro = document.querySelector('[role="dialog"][aria-modal="true"]:not([data-paleta])');
      if (outro) return;
      e.preventDefault();
      setMobileOpen(false);
      setPaletaAberta((a) => !a);
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, []);

  const valor: Ctx = {
    role,
    grupos,
    acoes,
    collapsed,
    toggleCollapsed,
    pronto,
    mobileOpen,
    abrirMobile: () => setMobileOpen(true),
    fecharMobile: () => setMobileOpen(false),
    paletaAberta,
    abrirPaleta: () => {
      setMobileOpen(false);
      setPaletaAberta(true);
    },
    fecharPaleta: () => setPaletaAberta(false),
    favoritos,
    ehFavorito,
    alternarFavorito,
    recentes,
  };
  return <NavCtx.Provider value={valor}>{children}</NavCtx.Provider>;
}
