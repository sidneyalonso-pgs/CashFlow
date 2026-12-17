import Link from "next/link";

export function FpaTabs({ ativa }: { ativa: "visao" | "dre" | "provisao" }) {
  const cls = (on: boolean) =>
    `px-4 py-2 text-sm font-medium border-b-2 -mb-px ${on ? "border-ps-green text-ps-ink" : "border-transparent text-ps-muted hover:text-ps-ink"}`;
  return (
    <div className="flex gap-2 border-b border-ps-navy/[0.08] mb-6">
      {/* "Visão geral" (/fpa) e "DRE Gerencial" (/fpa/dre) estão ocultas por decisão do negócio, como no menu; as rotas continuam existindo */}
      <Link href="/fpa/provisao" className={cls(ativa === "provisao")}>Provisão de receitas</Link>
    </div>
  );
}
