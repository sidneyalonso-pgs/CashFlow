"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "./icons";
import { useNav } from "./NavProvider";
import { destinoAtivo, migalhas } from "@/lib/navigation/config";

/**
 * Migalhas pelo endereço real + estrela de favorito da página atual. Fica no cabeçalho da página
 * (no lugar do antigo "voltar"), porque é a página quem sabe seu título e suas ações.
 */
export function Breadcrumb() {
  const pathname = usePathname();
  const { ehFavorito, alternarFavorito } = useNav();
  const itens = migalhas(pathname);
  const destino = destinoAtivo(pathname)?.destino;
  // só se fixa a página-raiz de um destino do menu (nunca uma tela de detalhe com ID)
  const fixavel = !!destino && pathname === destino.href;
  const fav = destino ? ehFavorito(destino.id) : false;

  return (
    <nav aria-label="Você está em" className="flex items-center gap-1.5 text-xs text-ps-muted print:hidden">
      <ol className="flex min-w-0 items-center gap-1.5">
        {itens.map((m, i) => (
          <li key={`${m.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <Icon name="chevR" className="h-3 w-3 text-ps-muted/60" />}
            {m.href ? (
              <Link href={m.href} className="truncate rounded hover:text-[#177750] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#177750]">
                {m.label}
              </Link>
            ) : (
              <span className={`truncate ${i === itens.length - 1 ? "font-medium text-ps-ink" : ""}`} aria-current={i === itens.length - 1 ? "page" : undefined}>
                {m.label}
              </span>
            )}
          </li>
        ))}
      </ol>
      {fixavel && destino && (
        <button
          type="button"
          onClick={() => alternarFavorito(destino.id)}
          aria-pressed={fav}
          aria-label={fav ? "Remover dos favoritos" : "Fixar nos favoritos"}
          title={fav ? "Remover dos favoritos" : "Fixar nos favoritos"}
          className={`ml-1 grid h-6 w-6 place-items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#177750] ${fav ? "text-[#177750]" : "text-ps-muted/70 hover:text-[#177750]"}`}
        >
          <Icon name="star" className="h-4 w-4" fill={fav} />
        </button>
      )}
    </nav>
  );
}
