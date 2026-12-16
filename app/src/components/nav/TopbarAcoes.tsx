"use client";

import { Icon } from "./icons";
import { useNav } from "./NavProvider";

/** Controles de navegação do topo: gaveta no mobile e atalho da pesquisa. */
export function BotaoMenuMobile() {
  const { abrirMobile } = useNav();
  return (
    <button
      type="button"
      onClick={abrirMobile}
      aria-label="Abrir menu"
      className="absolute left-4 top-[16px] grid h-10 w-10 place-items-center rounded-lg bg-white/10 text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EDC0] md:hidden print:hidden"
    >
      <Icon name="menu" className="h-5 w-5" />
    </button>
  );
}

export function BotaoBusca() {
  const { abrirPaleta } = useNav();
  return (
    <button
      type="button"
      onClick={abrirPaleta}
      aria-label="Buscar no Treasury (Ctrl K)"
      aria-keyshortcuts="Control+K Meta+K"
      className="flex h-10 items-center gap-2 rounded-full bg-white/10 px-3.5 text-sm text-white/85 transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EDC0]"
    >
      <Icon name="search" className="h-[17px] w-[17px]" />
      <span className="hidden lg:inline">Buscar</span>
      <kbd className="hidden rounded border border-white/25 px-1.5 py-px font-sans text-[10px] text-white/60 lg:inline">Ctrl K</kbd>
    </button>
  );
}
