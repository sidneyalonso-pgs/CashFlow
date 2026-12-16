"use client";

import { Icon } from "./icons";
import { useNav } from "./NavProvider";

/** Botão que abre a gaveta do menu no mobile (a busca fica no menu lateral e no Ctrl K). */
export function BotaoMenuMobile() {
  const { abrirMobile } = useNav();
  return (
    <button
      type="button"
      onClick={abrirMobile}
      aria-label="Abrir menu"
      className="absolute left-4 top-[20px] grid h-10 w-10 place-items-center rounded-lg border border-[#E0E8E5] bg-white text-ps-ink hover:bg-ps-bg-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#177750] md:hidden print:hidden"
    >
      <Icon name="menu" className="h-5 w-5" />
    </button>
  );
}
