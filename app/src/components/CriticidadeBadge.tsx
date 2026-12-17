import { criticidadePorAtraso, diasDeAtraso, ESTILO_CRITICIDADE, ROTULO_CRITICIDADE } from "@/lib/criticidade";

/** Selo "Vencido há N dias" com faixa de criticidade. Não renderiza nada se não estiver vencido. */
export function CriticidadeBadge({ vencimento }: { vencimento: string | null | undefined }) {
  const dias = diasDeAtraso(vencimento);
  const nivel = criticidadePorAtraso(dias);
  if (nivel === "nenhuma") return null;
  return (
    <span
      className={`mt-1 inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium ${ESTILO_CRITICIDADE[nivel]}`}
      title={`Criticidade ${ROTULO_CRITICIDADE[nivel].toLowerCase()}: ${dias} dia(s) de atraso`}
    >
      {dias} dia{dias > 1 ? "s" : ""} · {ROTULO_CRITICIDADE[nivel]}
    </span>
  );
}
