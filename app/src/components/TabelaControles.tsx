"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

export type ColunaOpcional = { id: string; rotulo: string };

/**
 * Controles de apresentação de uma tabela: colunas visíveis e densidade.
 * Só guarda preferências visuais (nada financeiro) no navegador, por módulo e versionadas.
 * As células opcionais levam a classe `col-<id>`; o CSS em globals.css esconde conforme data-hide.
 */
export function TabelaControles({
  modulo,
  colunas,
  children,
}: {
  modulo: string;
  colunas: ColunaOpcional[];
  children: ReactNode;
}) {
  const chave = `ps-tbl:v1:${modulo}`;
  const [ocultas, setOcultas] = useState<string[]>([]);
  const [compacta, setCompacta] = useState(false);
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem(chave) ?? "null");
      if (salvo && Array.isArray(salvo.ocultas)) setOcultas(salvo.ocultas.filter((i: unknown) => colunas.some((c) => c.id === i)));
      if (salvo && typeof salvo.compacta === "boolean") setCompacta(salvo.compacta);
    } catch {
      /* preferência inválida: segue o padrão */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);

  function gravar(o: string[], c: boolean) {
    setOcultas(o);
    setCompacta(c);
    try {
      localStorage.setItem(chave, JSON.stringify({ ocultas: o, compacta: c }));
    } catch {
      /* sem armazenamento: vale só nesta sessão */
    }
  }

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  const personalizado = ocultas.length > 0 || compacta;

  return (
    <div data-hide={ocultas.join(" ")} data-dens={compacta ? "compacta" : "confortavel"}>
      <div className="flex justify-end mb-2 print:hidden" ref={caixa}>
        <div className="relative">
          <button
            type="button"
            onClick={() => setAberto((v) => !v)}
            aria-expanded={aberto}
            aria-haspopup="true"
            className="text-sm text-ps-ink border border-ps-navy/15 bg-white rounded-ps-sm px-3 py-1.5 hover:bg-ps-bg-2 transition-colors"
          >
            Exibição{personalizado ? " ·  personalizada" : ""}
          </button>
          {aberto && (
            <div className="absolute right-0 top-full mt-1 z-30 w-60 rounded-ps border border-ps-navy/10 bg-white shadow-ps p-3 text-sm">
              <p className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium mb-2">Colunas</p>
              <ul className="space-y-1.5 mb-3">
                {colunas.map((c) => (
                  <li key={c.id}>
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!ocultas.includes(c.id)}
                        onChange={(e) => gravar(e.target.checked ? ocultas.filter((i) => i !== c.id) : [...ocultas, c.id], compacta)}
                      />
                      {c.rotulo}
                    </label>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium mb-2">Densidade</p>
              <div className="flex gap-1 mb-3" role="group" aria-label="Densidade das linhas">
                {([["Confortável", false], ["Compacta", true]] as const).map(([r, v]) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={compacta === v}
                    onClick={() => gravar(ocultas, v)}
                    className={`flex-1 rounded-ps-sm border px-2 py-1 ${compacta === v ? "bg-ps-navy text-white border-ps-navy" : "border-ps-navy/15 hover:bg-ps-bg-2"}`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => gravar([], false)} className="text-ps-muted underline">
                Restaurar padrão
              </button>
            </div>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}
