import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";
import { carregaFluxoCaixa } from "@/lib/calculations/fluxoCaixaRelatorio";
import { montaFluxoSemanal, type LinhaSemanal } from "@/lib/calculations/fluxoSemanal";
import { hojeBR } from "@/lib/calculations/centralPiloto";
import { formatBRL } from "@/lib/calculations/money";
import { DATA_CORTE } from "@/lib/corte";
import { BotaoPowerPoint, type LinhaSlide } from "./BotaoPowerPoint";

const MES = /^\d{4}-\d{2}$/;

/** Semanas do mês; no mês do corte, a partir da 1ª segunda-feira (07/12/2026). */
function periodoDoMes(mes: string): { de: string; ate: string } {
  const [ano, m] = mes.split("-").map(Number);
  const primeiroDia = new Date(Date.UTC(ano, m - 1, 1, 12)).getUTCDay();
  const segunda = 1 + ((8 - primeiroDia) % 7);
  // Só há coluna antes da 1ª segunda se cair dia útil nela (01/01 é feriado).
  const temDiaUtil = Array.from({ length: segunda - 1 }, (_, i) => i + 1).some((d) => {
    const s = new Date(Date.UTC(ano, m - 1, d, 12)).getUTCDay();
    return s !== 0 && s !== 6 && !(m === 1 && d === 1);
  });
  const inicio = mes === DATA_CORTE.slice(0, 7) || !temDiaUtil ? segunda : 1;
  const fim = new Date(Date.UTC(ano, m, 0)).getUTCDate();
  const dia = (d: number) => `${mes}-${String(d).padStart(2, "0")}`;
  return { de: dia(inicio), ate: dia(fim) };
}

const num = (v: number) => {
  const r = Math.round(v);
  if (r === 0) return "–";
  const t = Math.abs(r).toLocaleString("pt-BR");
  return r < 0 ? `(${t})` : t;
};
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const faixa = (de: string, ate: string) =>
  de.slice(5, 7) === ate.slice(5, 7) ? `${de.slice(8, 10)} a ${dm(ate)}` : `${dm(de)} a ${dm(ate)}`;

export default async function FluxoSemanalPage({ searchParams }: { searchParams: { mes?: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const hoje = hojeBR();
  const mesMinimo = DATA_CORTE.slice(0, 7);
  const pedido = searchParams.mes && MES.test(searchParams.mes) ? searchParams.mes : hoje.slice(0, 7);
  const mes = pedido < mesMinimo ? mesMinimo : pedido;
  const { de, ate } = periodoDoMes(mes);

  const { data: empresas } = await supabase.from("companies").select("*");
  const empresa = (empresas ?? []).find((e: any) =>
    /pagsmile\s*ip/i.test(`${e.trade_name ?? ""} ${e.legal_name ?? ""} ${e.name ?? ""}`)
  );
  if (!empresa) return <p className="p-6 text-sm">Empresa PagSmile IP não encontrada para o seu acesso.</p>;

  const rel = await carregaFluxoCaixa(supabase, { companyId: empresa.id, from: de, to: ate, hoje });
  // Período que ainda não começou: o saldo de partida inclui o que está em aberto até lá.
  const saldoDePartida = de > hoje ? rel.saldoInicial + rel.anteriorProj : rel.saldoInicial;
  const q = montaFluxoSemanal(rel.movimentos, saldoDePartida, de, ate);
  const n = q.semanas.length;

  const linha = (l: LinhaSemanal, classe = "", rotuloClasse = "pl-8") => (
    <tr key={l.rotulo} className={`border-b border-slate-300 ${classe}`}>
      <td className={`py-1.5 pr-2 text-left ${rotuloClasse}`}>{l.rotulo}</td>
      {l.valores.map((v, i) => (
        <td key={i} className="px-3 py-1.5 text-center tabular-nums">{num(v)}</td>
      ))}
      <td className="px-3 py-1.5 text-center tabular-nums">{num(l.total)}</td>
    </tr>
  );

  // mesmas linhas do quadro, para o PowerPoint
  const slide = (l: LinhaSemanal, estilo: LinhaSlide["estilo"]): LinhaSlide => ({
    celulas: [l.rotulo, ...l.valores.map(num), num(l.total)],
    estilo,
  });
  const linhasSlide: LinhaSlide[] = [
    { celulas: ["Saldo inicial", ...q.saldoInicial.map(num), num(q.saldoInicial[0] ?? 0)], estilo: "saldo" },
    slide(q.entradas, "entradas"),
    ...q.linhasEntrada.map((l) => slide(l, "item")),
    slide(q.despesas, "despesas"),
    ...q.linhasDespesa.map((l) => slide(l, l.projetada ? "projetada" : "item")),
    ...(q.movimentacoes ? [slide(q.movimentacoes, "item")] : []),
    slide(q.resultado, "resultado"),
    { celulas: ["Saldo final", ...q.saldoFinal.map(num), num(q.saldoFinal[n - 1] ?? 0)], estilo: "final" },
  ];
  const titulo = `Fluxo de caixa semanal | ${faixa(de, ate)} – PagSmile IP`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <AutoSubmitForm className="flex items-center gap-2 text-sm">
          <label htmlFor="mes">Mês</label>
          <input id="mes" name="mes" type="month" min={mesMinimo} defaultValue={mes} className="rounded-md border border-slate-300 px-2 py-1" />
        </AutoSubmitForm>
        <BotaoPowerPoint
          titulo={titulo}
          cabecalho={["Descrição", ...q.semanas.map((s, i) => `Semana ${i + 1}\n${faixa(s.de, s.ate)}`), `Total\n${faixa(de, ate)}`]}
          linhas={linhasSlide}
          rodape="Valores em R$. Inclui o realizado e o previsto ainda em aberto."
          arquivo={`Fluxo_de_caixa_semanal_PagSmile_IP_${mes}.pptx`}
        />
      </div>

      <div className="relative isolate overflow-hidden rounded-lg bg-white p-6 text-slate-900">
        {/* timbre: símbolo da PagSmile em cinza, atrás do quadro */}
        <img
          src="/logos/pagsmile-ip-logo.png"
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute -left-16 top-1/2 -z-10 w-[420px] max-w-[60%] -translate-y-1/2 opacity-[0.07] grayscale [print-color-adjust:exact]"
        />
        <div className="relative mb-6 flex min-h-[56px] items-center justify-center">
          <h1 className="px-16 text-center text-xl font-bold uppercase text-[#1f4e43]">
            Fluxo de caixa semanal | {faixa(de, ate)} – PagSmile IP
          </h1>
          <img src="/logos/pagsmile-ip-logo.png" alt="PagSmile IP" className="absolute right-0 h-14 w-14 object-contain" />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-[13px]">
            <thead>
              <tr className="bg-[#1f4e43] text-white">
                <th className="w-[31%] bg-[#90eeb4] py-2 text-center text-[#1f4e43]">Descrição</th>
                {q.semanas.map((s, i) => (
                  <th key={s.de} className="border-l border-white/20 px-3 py-2 text-center">
                    Semana {i + 1}
                    <br />
                    {faixa(s.de, s.ate)}
                  </th>
                ))}
                <th className="border-l border-white/20 px-3 py-2 text-center">
                  Total
                  <br />
                  {faixa(de, ate)}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-300 bg-[#e6fbee] font-bold">
                <td className="py-1.5 pl-2">Saldo inicial</td>
                {q.saldoInicial.map((v, i) => (
                  <td key={i} className="px-3 text-center tabular-nums">{num(v)}</td>
                ))}
                <td className="px-3 text-center tabular-nums">{num(q.saldoInicial[0] ?? 0)}</td>
              </tr>
              {linha(q.entradas, "font-bold text-emerald-700", "pl-2")}
              {q.linhasEntrada.map((l) => linha(l))}
              {linha(q.despesas, "font-bold text-red-700", "pl-2")}
              {q.linhasDespesa.map((l) => linha(l, l.projetada ? "italic text-slate-500" : ""))}
              {q.movimentacoes && linha(q.movimentacoes, "", "pl-2")}
              <tr className="border-b border-slate-300 font-bold">
                <td className="py-1.5 pl-2">Resultado</td>
                {[...q.resultado.valores, q.resultado.total].map((v, i) => (
                  <td key={i} className={`px-3 text-center tabular-nums ${Math.round(v) < 0 ? "text-red-700" : ""}`}>{num(v)}</td>
                ))}
              </tr>
              <tr className="bg-[#1f4e43] font-bold text-white">
                <td className="py-2 pl-2">Saldo final</td>
                {q.saldoFinal.map((v, i) => (
                  <td key={i} className="px-3 text-center tabular-nums">{num(v)}</td>
                ))}
                <td className="px-3 text-center tabular-nums">{num(q.saldoFinal[n - 1] ?? 0)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Valores em R$. Inclui o realizado e o previsto ainda em aberto.
          {(q.atrasado.entradas > 0 || q.atrasado.saidas > 0) &&
            ` Há vencidos sem baixa dentro do quadro: ${formatBRL(q.atrasado.entradas)} a receber e ${formatBRL(q.atrasado.saidas)} a pagar.`}
        </p>
      </div>
    </div>
  );
}
