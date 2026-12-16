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
    <nav aria-label="Você está em" className="flex items-center gap-1.5 text-xs text-white/70 print:hidden">
      <ol className="flex min-w-0 items-center gap-1.5">
        {itens.map((m, i) => (
          <li key={`${m.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <Icon name="chevR" className="h-3 w-3 text-white/40" />}
            {m.href ? (
              <Link href={m.href} className="truncate rounded hover:text-[#86EDC0] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EDC0]">
                {m.label}
              </Link>
            ) : (
              <span className={`truncate ${i === itens.length - 1 ? "font-medium text-white/90" : ""}`} aria-current={i === itens.length - 1 ? "page" : undefined}>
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
          className={`ml-1 grid h-6 w-6 place-items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#86EDC0] ${fav ? "text-[#86EDC0]" : "text-white/50 hover:text-[#86EDC0]"}`}
        >
          <Icon name="star" className="h-4 w-4" fill={fav} />
        </button>
      )}
    </nav>
  );
}
