"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Contexto de empresa compartilhado entre telas (Pagamentos, Receitas, Agenda).
 * - Quando o filtro de empresa é usado, a escolha fica guardada neste navegador.
 * - Quem entra na tela sem nenhum filtro na URL volta com a empresa escolhida por último.
 * - "Todas as empresas" também é lembrada (limpa a escolha).
 * Só afeta o filtro exibido; o filtro continua visível no seletor da tela e pode ser trocado a qualquer momento.
 */
const CHAVE = "ps-empresa:v1";

export function EmpresaLembrada({ param }: { param: string }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    try {
      if (p.has(param)) {
        localStorage.setItem(CHAVE, p.get(param) ?? "");
        return;
      }
      // só aplica quando a URL está limpa (links com filtros vindos de outras telas não são alterados)
      if ([...p.keys()].length === 0) {
        const guardada = localStorage.getItem(CHAVE);
        if (guardada && /^[0-9a-f-]{36}$/i.test(guardada)) {
          router.replace(`${pathname}?${param}=${guardada}`);
        }
      }
    } catch {
      /* navegador sem localStorage: segue sem lembrar */
    }
  }, [param, pathname, router]);

  return null;
}
