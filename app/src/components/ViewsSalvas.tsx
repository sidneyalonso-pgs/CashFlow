"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Visões salvas: guarda no navegador (localStorage) o conjunto de filtros/abas/busca da tela, com um nome,
 * para reaplicar depois. Só preferências de visualização; nada vai para o banco e nenhum dado é alterado.
 * As visões são do navegador de quem salvou (não são compartilhadas entre usuários).
 */
type Visao = { nome: string; qs: string };
const chave = (modulo: string) => `ps-views:v1:${modulo}`;
const MAX = 12;

function ler(modulo: string): Visao[] {
  try {
    const v = JSON.parse(localStorage.getItem(chave(modulo)) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.nome === "string" && typeof x.qs === "string") : [];
  } catch {
    return [];
  }
}

export function ViewsSalvas({ modulo }: { modulo: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [aberto, setAberto] = useState(false);
  const [visoes, setVisoes] = useState<Visao[]>([]);
  const [nome, setNome] = useState("");
  const [msg, setMsg] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => setVisoes(ler(modulo)), [modulo]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setAberto(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const persistir = (l: Visao[]) => {
    setVisoes(l);
    try {
      localStorage.setItem(chave(modulo), JSON.stringify(l));
    } catch {
      setMsg("Não foi possível salvar neste navegador.");
    }
  };

  const salvar = () => {
    const n = nome.trim().slice(0, 40);
    if (!n) return setMsg("Dê um nome à visão.");
    // não guarda a página (paginação): a visão volta sempre para a primeira
    const p = new URLSearchParams(window.location.search);
    p.delete("page");
    const qs = p.toString();
    if (visoes.length >= MAX && !visoes.some((v) => v.nome === n)) return setMsg(`Limite de ${MAX} visões. Exclua uma antes.`);
    persistir([...visoes.filter((v) => v.nome !== n), { nome: n, qs }]);
    setNome("");
    setMsg(`Visão "${n}" salva.`);
  };

  return (
    <div ref={ref} className="relative inline-block print:hidden">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        aria-haspopup="dialog"
        className="rounded-ps-sm border border-ps-navy/15 bg-white px-3 py-1.5 text-sm text-ps-ink hover:bg-ps-bg-2"
      >
        Visões salvas{visoes.length ? ` (${visoes.length})` : ""}
      </button>
      {aberto && (
        <div role="dialog" aria-label="Visões salvas" className="absolute right-0 z-30 mt-1 w-72 rounded-ps border border-ps-navy/10 bg-white p-3 shadow-ps">
          {visoes.length === 0 ? (
            <p className="text-sm text-ps-muted">Nenhuma visão salva. Ajuste filtros, abas e busca e salve abaixo.</p>
          ) : (
            <ul className="mb-3 space-y-1">
              {visoes.map((v) => (
                <li key={v.nome} className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAberto(false);
                      router.push(v.qs ? `${pathname}?${v.qs}` : pathname);
                    }}
                    className="flex-1 truncate rounded-ps-sm px-2 py-1 text-left text-sm hover:bg-ps-bg-2"
                    title={v.nome}
                  >
                    {v.nome}
                  </button>
                  <button
                    type="button"
                    onClick={() => persistir(visoes.filter((x) => x.nome !== v.nome))}
                    aria-label={`Excluir a visão ${v.nome}`}
                    className="px-2 text-ps-muted hover:text-red-700"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2 border-t border-ps-navy/10 pt-3">
            <input
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), salvar())}
              placeholder="Nome da visão atual"
              aria-label="Nome da visão atual"
              maxLength={40}
              className="min-w-0 flex-1 rounded-ps-sm border border-ps-navy/15 px-2 py-1.5 text-sm"
            />
            <button type="button" onClick={salvar} className="rounded-ps-sm bg-ps-navy px-3 py-1.5 text-sm text-white">Salvar</button>
          </div>
          {msg && <p role="status" className="mt-2 text-xs text-ps-muted">{msg}</p>}
        </div>
      )}
    </div>
  );
}
