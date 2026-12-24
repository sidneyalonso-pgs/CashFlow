/**
 * Fonte única da navegação do Treasury: sidebar (aberto e recolhido), flyout, breadcrumb,
 * favoritos e paleta de comandos leem daqui. Não repetir listas de rotas em outro lugar.
 *
 * IDs são estáveis (favoritos e recentes guardam o ID, nunca o rótulo). Os endereços são os reais
 * do app; nenhum foi renomeado para caber no menu.
 *
 * O menu é só UX: quem barra a rota de verdade é o middleware (e as policies do banco). A
 * função `podeVer` espelha as listas do middleware para não oferecer caminho que o servidor nega.
 */

export type IconeNome =
  | "home" | "check" | "chart" | "up" | "down" | "swap" | "bank" | "receipt" | "wallet" | "pie" | "settings";

export type NavLeaf = {
  id: string;
  label: string;
  href: string;
  /** Sinônimos para a pesquisa (sem acento, minúsculo não é obrigatório). */
  keywords?: string[];
  /** Prefixos extras que também destacam este item (telas filhas que não têm item próprio). */
  alias?: string[];
  /** Ação de escrita: não aparece para perfis só de leitura. */
  escrita?: boolean;
  /** Só aparece para perfis restritos (diretoria, piloto, comercial), que não têm a tela de Configurações. */
  soRestritos?: boolean;
  /** Fora do menu, da busca e dos favoritos (a rota continua existindo e destacando o módulo). */
  oculto?: boolean;
};

export type NavItem = {
  id: string;
  label: string;
  icon: IconeNome;
  /** Link direto (sem submenu). */
  href?: string;
  keywords?: string[];
  alias?: string[];
  escrita?: boolean;
  /** Submenu: o item pai só expande; quem navega são os filhos. */
  children?: NavLeaf[];
};

export type NavGroup = { id: string; label: string; items: NavItem[] };

export type NavAction = { id: string; label: string; href: string; modulo: string; keywords?: string[] };

export const NAV: NavGroup[] = [
  {
    id: "visao-geral",
    label: "Visão geral",
    items: [
      { id: "visao-executiva", label: "Visão Executiva", icon: "home", href: "/", keywords: ["inicio", "dashboard", "posicao", "executiva"] },
      { id: "minha-operacao", label: "Minha Operação", icon: "check", href: "/operacao", keywords: ["pendencias", "hoje", "fila", "vencidos"] },
    ],
  },
  {
    id: "operacao-financeira",
    label: "Operação financeira",
    items: [
      {
        id: "cash-flow",
        label: "Cash Flow",
        icon: "chart",
        keywords: ["caixa", "fluxo", "saldo"],
        children: [
          { id: "cash-flow-caixa", label: "Visão geral do caixa", href: "/cash-flow", keywords: ["fluxo de caixa", "saldo", "saldo administrativo"] },
          { id: "cash-flow-detalhado", label: "Cash Flow detalhado", href: "/cash-flow/detalhado", keywords: ["detalhe", "dia a dia"] },
          { id: "cash-flow-semanal", label: "Fluxo de caixa semanal", href: "/cash-flow/semanal", keywords: ["semana", "semanal", "resultado da semana"] },
          { id: "cash-flow-resumo", label: "Resumo do dia", href: "/cash-flow/resumo", keywords: ["slack", "resumo", "aviso", "fechamento"] },
        ],
      },
      {
        id: "pagamentos",
        label: "Pagamentos",
        icon: "up",
        keywords: ["contas a pagar", "despesas", "pix"],
        children: [
          { id: "pagamentos-todos", label: "Todos os pagamentos", href: "/pagamentos", keywords: ["pagamento", "contas a pagar", "pix", "ted"], alias: ["/importacao/pagamentos"] },
          { id: "pagamentos-agenda", label: "Agenda de pagamentos", href: "/pagamentos/agenda", keywords: ["agenda", "calendario", "repasse", "repasses", "vencimentos", "datas"] },
          { id: "pagamentos-recorrencias", label: "Recorrências", href: "/pagamentos/recorrentes", keywords: ["recorrente", "mensal"] },
          { id: "pagamentos-baixa", label: "Baixa em massa", href: "/pagamentos/baixa-em-massa", keywords: ["baixa", "baixar", "vencidos", "liquidar"], escrita: true },
        ],
      },
      { id: "receitas", label: "Receitas", icon: "down", href: "/receitas", keywords: ["receita", "recebimento", "entrada", "fee"] },
      {
        id: "conciliacao",
        label: "Conciliação",
        icon: "swap",
        keywords: ["banco", "extrato"],
        children: [
          { id: "conciliacao-bancaria", label: "Conciliação bancária", href: "/conciliacao", keywords: ["conciliar", "extrato", "banco"] },
          { id: "conciliacao-importar", label: "Importar extrato", href: "/conciliacao/importar", keywords: ["extrato", "ofx", "importacao", "upload"], escrita: true },
          { id: "conciliacao-intercompany", label: "Intercompany", href: "/conciliacao/intercompany", keywords: ["entre empresas", "intragrupo"] },
        ],
      },
      { id: "central-piloto", label: "Central Piloto", icon: "bank", href: "/operacoes/central-piloto", keywords: ["piloto", "apuracao", "salva guarda", "fee pix", "ccme", "spi"] },
      {
        id: "faturamento",
        label: "Faturamento",
        icon: "receipt",
        keywords: ["fatura", "baas", "cobranca"],
        children: [
          { id: "faturamento-painel", label: "Painel de faturamento", href: "/faturamento", keywords: ["fatura", "ciclo"] },
          { id: "faturamento-clientes", label: "Clientes", href: "/faturamento/clientes", keywords: ["cliente", "introducer", "conta"] },
          { id: "faturamento-tarifas", label: "Tarifas", href: "/faturamento/tarifas", keywords: ["tarifa", "preco", "taxa"] },
          { id: "faturamento-demonstrativos", label: "Demonstrativos", href: "/faturamento/faturas", keywords: ["fatura", "demonstrativo", "emitir"], alias: ["/faturamento/emitir", "/faturamento/relatorio"] },
          { id: "faturamento-novo-baas", label: "Novo contrato BaaS / Setup", href: "/novo-baas", keywords: ["contrato", "baas", "setup", "novo", "solicitação"], escrita: true },
          { id: "faturamento-meus-contratos", label: "Meus contratos", href: "/novo-baas/meus", keywords: ["contrato", "baas"] },
          { id: "faturamento-setup", label: "Débitos de setup", href: "/faturamento/setup", keywords: ["setup", "debito"] },
          { id: "faturamento-saldos", label: "Remuneração de saldos", href: "/faturamento/saldos", keywords: ["saldo", "remuneracao", "rendimento"] },
          { id: "faturamento-notas-debito", label: "Notas de débito", href: "/faturamento/notas-debito", keywords: ["nota", "debito"] },
        ],
      },
      {
        id: "movimentacoes",
        label: "Movimentações",
        icon: "wallet",
        keywords: ["extrato", "transferencia"],
        children: [
          { id: "movimentacoes-extrato", label: "Extrato geral", href: "/movimentacoes", keywords: ["extrato", "movimentacao", "lancamentos"] },
          { id: "movimentacoes-transferencias", label: "Transferências", href: "/transferencias", keywords: ["transferencia", "entre contas", "pix recebido"] },
          { id: "movimentacoes-investimentos", label: "Investimentos", href: "/investimentos", keywords: ["aplicacao", "resgate", "cdb"] },
        ],
      },
    ],
  },
  {
    id: "gestao",
    label: "Gestão",
    items: [
      {
        id: "fpa",
        label: "FP&A e Relatórios",
        icon: "pie",
        keywords: ["fpa", "dre", "relatorio", "analise"],
        children: [
          { id: "fpa-visao", label: "Visão geral FP&A", href: "/fpa", keywords: ["fpa", "orcamento", "resultado"], oculto: true },
          { id: "fpa-dre", label: "DRE Gerencial", href: "/fpa/dre", keywords: ["dre", "resultado", "demonstracao"], oculto: true },
          { id: "fpa-provisao", label: "Provisão de receitas", href: "/fpa/provisao", keywords: ["projecao", "projecoes", "provisao", "previsto"] },
          { id: "fpa-relatorios", label: "Relatórios", href: "/relatorios", keywords: ["relatorio", "exportar", "fluxo de caixa"] },
        ],
      },
      {
        id: "administracao",
        label: "Administração",
        icon: "settings",
        keywords: ["admin", "sistema", "configuracao"],
        children: [
          { id: "admin-cadastros", label: "Cadastros", href: "/cadastros", keywords: ["fornecedor", "categoria", "centro de custo", "empresa", "conta bancaria", "plano de contas"] },
          { id: "admin-usuarios", label: "Usuários", href: "/configuracoes/usuarios", keywords: ["usuario", "perfil", "acesso", "papel"] },
          { id: "admin-configuracoes", label: "Configurações", href: "/configuracoes", keywords: ["senha", "2fa", "seguranca", "preferencias"] },
          { id: "admin-auditoria", label: "Auditoria", href: "/configuracoes/auditoria", keywords: ["log", "historico", "trilha"] },
          { id: "admin-senha", label: "Minha senha", href: "/configuracoes/senha", keywords: ["senha", "seguranca"], soRestritos: true },
          { id: "admin-2fa", label: "Segundo fator (2FA)", href: "/configuracoes/2fa", keywords: ["2fa", "autenticador", "mfa", "seguranca"], soRestritos: true },
        ],
      },
    ],
  },
];

export const ACOES: NavAction[] = [
  { id: "acao-novo-pagamento", label: "Novo pagamento", href: "/pagamentos/novo", modulo: "Pagamentos", keywords: ["criar", "lancar", "despesa", "pix"] },
  { id: "acao-nova-receita", label: "Nova receita", href: "/receitas/novo", modulo: "Receitas", keywords: ["criar", "lancar", "recebimento", "entrada"] },
  { id: "acao-importar-extrato", label: "Importar extrato", href: "/conciliacao/importar", modulo: "Conciliação", keywords: ["extrato", "ofx", "upload", "banco"] },
  { id: "acao-emitir-demonstrativo", label: "Emitir demonstrativo", href: "/faturamento/emitir", modulo: "Faturamento", keywords: ["fatura", "emitir", "demonstrativo"] },
];

/* ---------------- acesso ---------------- */

/** Perfis que só enxergam um pedaço do sistema — mesmas listas do middleware. */
const SOMENTE: Record<string, string[]> = {
  diretoria: ["/", "/configuracoes/senha", "/configuracoes/2fa"],
  comercial: ["/novo-baas", "/novo-baas/meus", "/configuracoes/senha", "/configuracoes/2fa"],
  piloto: ["/operacoes/central-piloto", "/configuracoes/senha", "/configuracoes/2fa"],
};
/** Perfis de consulta: não recebem atalhos de escrita no menu nem na paleta. */
const SOMENTE_LEITURA = ["visualizador", "fpa"];

export const ehRestrito = (role?: string | null) => !!role && role in SOMENTE;

export function podeVer(role: string | null | undefined, href: string, escrita = false): boolean {
  if (role && SOMENTE[role]) return SOMENTE[role].includes(href);
  if (href === "/") return false; // a Visão Executiva é da diretoria; os demais perfis entram por Minha Operação
  if (escrita && role && SOMENTE_LEITURA.includes(role)) return false;
  return true;
}

export type GrupoVisivel = { id: string; label: string; items: Array<NavItem & { children?: NavLeaf[] }> };

/** Árvore já filtrada pelo perfil: sidebar, flyout, favoritos e paleta usam este mesmo filtro. */
export function arvoreVisivel(role?: string | null): GrupoVisivel[] {
  const restrito = ehRestrito(role);
  return NAV.map((g) => ({
    ...g,
    items: g.items
      .map((it) => {
        if (it.children) {
          const filhos = it.children.filter((c) => !c.oculto && (c.soRestritos ? restrito : true) && podeVer(role, c.href, c.escrita));
          return filhos.length ? { ...it, children: filhos } : null;
        }
        return it.href && podeVer(role, it.href, it.escrita) ? it : null;
      })
      .filter((x): x is NavItem => !!x),
  })).filter((g) => g.items.length > 0);
}

export function acoesVisiveis(role?: string | null): NavAction[] {
  return ACOES.filter((a) => podeVer(role, a.href, true));
}

/* ---------------- índice e rota ativa ---------------- */

export type Destino = {
  id: string;
  label: string;
  href: string;
  /** Módulo/grupo exibido como contexto (ex.: "Pagamentos"). */
  contexto: string;
  icon: IconeNome;
  keywords: string[];
  item: NavItem;
  alias: string[];
};

/** Todos os destinos (itens diretos e filhos de grupo), sem filtro de perfil. */
export const DESTINOS: Destino[] = NAV.flatMap((g) =>
  g.items.flatMap((it): Destino[] => {
    if (it.children) {
      return it.children.map((c) => ({
        id: c.id,
        label: c.label,
        href: c.href,
        contexto: it.label,
        icon: it.icon,
        keywords: [...(it.keywords ?? []), ...(c.keywords ?? [])],
        item: it,
        alias: c.alias ?? [],
      }));
    }
    return it.href
      ? [{ id: it.id, label: it.label, href: it.href, contexto: g.label, icon: it.icon, keywords: it.keywords ?? [], item: it, alias: it.alias ?? [] }]
      : [];
  })
);

export const destinoPorId = (id: string) => DESTINOS.find((d) => d.id === id);

const casa = (pathname: string, prefixo: string) =>
  prefixo === "/" ? pathname === "/" : pathname === prefixo || pathname.startsWith(prefixo + "/");

/** Destino que representa o endereço atual: o prefixo mais longo vence; "/" só casa exato. */
export function destinoAtivo(pathname: string | null): { destino: Destino; via: string } | null {
  if (!pathname) return null;
  let melhor: { destino: Destino; via: string } | null = null;
  for (const d of DESTINOS) {
    for (const p of [d.href, ...d.alias]) {
      if (casa(pathname, p) && (!melhor || p.length > melhor.via.length)) melhor = { destino: d, via: p };
    }
  }
  return melhor;
}

/* ---------------- breadcrumb ---------------- */

export type Migalha = { label: string; href?: string };

const SEGMENTOS: Record<string, string> = {
  novo: "Novo",
  nova: "Nova",
  "novo-em-massa": "Novo em massa",
  importar: "Importar",
  emitir: "Emitir",
  relatorio: "Relatório",
  detalhe: "Detalhe",
  detalhado: "Detalhado",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function humanizar(seg: string) {
  if (SEGMENTOS[seg]) return SEGMENTOS[seg];
  if (UUID.test(seg) || /^\d+$/.test(seg)) return "Detalhe";
  return seg
    .split("-")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

/** Migalhas pelo endereço real (não pelo último item clicado). */
export function migalhas(pathname: string | null): Migalha[] {
  const base: Migalha[] = [{ label: "Treasury", href: undefined }];
  const ativo = destinoAtivo(pathname);
  if (!pathname) return base;
  if (!ativo) {
    // rota sem item de menu: usa os segmentos do endereço
    const segs = pathname.split("/").filter(Boolean);
    return [...base, ...segs.map((s, i) => ({ label: humanizar(s), href: i < segs.length - 1 ? "/" + segs.slice(0, i + 1).join("/") : undefined }))];
  }
  const { destino, via } = ativo;
  const resto = pathname.slice(via.length).split("/").filter(Boolean);
  const viaAlias = via !== destino.href;
  const out: Migalha[] = [...base];
  if (destino.item.children) out.push({ label: destino.item.label });
  const ultimoAlias = viaAlias ? humanizar(via.split("/").filter(Boolean).slice(-1)[0] ?? "") : null;
  const caudaTemMais = resto.length > 0 || !!ultimoAlias;
  out.push({ label: destino.label, href: caudaTemMais ? destino.href : undefined });
  if (ultimoAlias) out.push({ label: ultimoAlias, href: resto.length ? via : undefined });
  resto.forEach((s, i) => out.push({ label: humanizar(s), href: i < resto.length - 1 ? via + "/" + resto.slice(0, i + 1).join("/") : undefined }));
  return out;
}

/* ---------------- pesquisa ---------------- */

export function normalizar(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Pontuação de um texto-alvo para a consulta: 0 = não casa. */
export function pontuar(consulta: string, label: string, extra: string): number {
  const q = normalizar(consulta);
  if (!q) return 0;
  const l = normalizar(label);
  if (l === q) return 100;
  if (l.startsWith(q)) return 85;
  if (l.includes(q)) return 70;
  const alvo = `${l} ${normalizar(extra)}`;
  const tokens = q.split(" ");
  if (tokens.every((t) => alvo.includes(t))) return 50;
  return 0;
}
