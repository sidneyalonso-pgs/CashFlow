import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { CriticidadeBadge } from "@/components/CriticidadeBadge";
import { formatBRL } from "@/lib/calculations/money";
import { DATA_CORTE } from "@/lib/corte";
import { companyLabel } from "@/lib/format";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";
import { EmpresaLembrada } from "@/components/EmpresaLembrada";

/**
 * Agenda de pagamentos e repasses (calendário mensal). Somente leitura: não baixa, não edita,
 * não altera nenhum valor. Usa os mesmos lançamentos da tela Pagamentos, posicionados pelo vencimento
 * (ou pela data de pagamento, quando já pagos). Repasse = pagamento ligado a uma fatura de faturamento.
 */

const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const DIAS_SEMANA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MES_MIN = DATA_CORTE.slice(0, 7); // histórico anterior ao corte não é exibido

type Item = {
  id: string;
  dia: string; // data usada na agenda
  descricao: string;
  fornecedor: string;
  empresa: string;
  valor: number;
  situacao: "pago" | "vencido" | "a_vencer";
  repasse: boolean;
};

const dataBR = (iso: string) => iso.split("-").reverse().join("/");
const pad = (n: number) => String(n).padStart(2, "0");

/** Hoje no horário de Brasília (UTC-3), no formato AAAA-MM-DD. */
function hojeBrasilia() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function somaMes(ym: string, delta: number) {
  const [a, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

const ESTILO: Record<Item["situacao"], { chip: string; ponto: string; rotulo: string }> = {
  vencido: { chip: "bg-red-50 text-red-700 border-red-200", ponto: "bg-red-500", rotulo: "Vencido" },
  a_vencer: { chip: "bg-blue-50 text-blue-700 border-blue-200", ponto: "bg-blue-500", rotulo: "A vencer" },
  pago: { chip: "bg-ps-green-200 text-ps-green-700 border-ps-green-200", ponto: "bg-ps-green", rotulo: "Pago" },
};

export default async function AgendaPagamentosPage({
  searchParams,
}: {
  searchParams: { mes?: string; dia?: string; tipo?: string; empresa?: string };
}) {
  const supabase = createClient();
  const hoje = hojeBrasilia();

  // mês pedido (validado) e nunca anterior ao corte
  let mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(searchParams.mes ?? "") ? (searchParams.mes as string) : hoje.slice(0, 7);
  if (mes < MES_MIN) mes = MES_MIN;
  const tipo = searchParams.tipo === "repasses" || searchParams.tipo === "pagamentos" ? searchParams.tipo : "todos";

  // empresa: só aceita um UUID existente na lista (qualquer outro valor vira "todas")
  const { data: empresas } = await supabase.from("companies").select("id, legal_name, trade_name").order("legal_name");
  const empresa = (empresas ?? []).some((c: any) => c.id === searchParams.empresa) ? (searchParams.empresa as string) : "";

  const [ano, mesNum] = mes.split("-").map(Number);
  const diasNoMes = new Date(Date.UTC(ano, mesNum, 0)).getUTCDate();
  const primeiro = `${mes}-01`;
  const ultimo = `${mes}-${pad(diasNoMes)}`;
  const offsetInicio = new Date(Date.UTC(ano, mesNum - 1, 1)).getUTCDay(); // 0 = domingo

  // pagamentos do mês pelo vencimento (pagina para passar do limite de 1000 linhas do PostgREST)
  const linhas: any[] = [];
  for (let de = 0; de < 5000; de += 1000) {
    let q = supabase
      .from("payments")
      .select("id, description, gross_amount, due_date, status, effective_payment_date, companies(trade_name, legal_name), suppliers(legal_name)")
      .is("deleted_at", null)
      .neq("status", "cancelado")
      .gte("due_date", primeiro)
      .lte("due_date", ultimo);
    if (empresa) q = q.eq("company_id", empresa);
    const { data } = await q
      .order("due_date", { ascending: true })
      .order("id", { ascending: true })
      .range(de, de + 999);
    linhas.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }

  // quais desses pagamentos são repasses (ligados a uma fatura)
  const ids = linhas.map((p) => p.id as string);
  const repasseIds = new Set<string>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await supabase.from("billing_invoices").select("payment_id").in("payment_id", ids.slice(i, i + 150));
    (data ?? []).forEach((r: any) => r.payment_id && repasseIds.add(r.payment_id));
  }

  // vencidos em aberto (qualquer mês): aviso no topo, sem entrar no calendário
  let qv = supabase
    .from("payments")
    .select("id", { count: "exact", head: true })
    .is("deleted_at", null)
    .neq("status", "pago")
    .neq("status", "cancelado")
    .lt("due_date", hoje);
  if (empresa) qv = qv.eq("company_id", empresa);
  const { count: vencidosTotal } = await qv;

  const todos: Item[] = linhas.map((p) => {
    const pago = p.status === "pago";
    const situacao: Item["situacao"] = pago ? "pago" : p.due_date < hoje ? "vencido" : "a_vencer";
    return {
      id: p.id,
      dia: p.due_date,
      descricao: p.description ?? "",
      fornecedor: p.suppliers?.legal_name ?? "—",
      empresa: p.companies?.trade_name ?? p.companies?.legal_name ?? "—",
      valor: Number(p.gross_amount ?? 0),
      situacao,
      repasse: repasseIds.has(p.id),
    };
  });
  const itens = todos.filter((i) => (tipo === "repasses" ? i.repasse : tipo === "pagamentos" ? !i.repasse : true));

  const porDia = new Map<string, Item[]>();
  for (const i of itens) {
    const l = porDia.get(i.dia) ?? [];
    l.push(i);
    porDia.set(i.dia, l);
  }

  const soma = (l: Item[]) => l.reduce((s, i) => s + i.valor, 0);
  const abertos = itens.filter((i) => i.situacao !== "pago");
  const resumo = {
    aPagar: soma(abertos),
    qtdAbertos: abertos.length,
    repasses: soma(abertos.filter((i) => i.repasse)),
    pagos: soma(itens.filter((i) => i.situacao === "pago")),
    vencidos: soma(itens.filter((i) => i.situacao === "vencido")),
  };

  const diaSel = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.dia ?? "") && (searchParams.dia as string).startsWith(mes) ? (searchParams.dia as string) : null;
  const listaDia = diaSel ? (porDia.get(diaSel) ?? []) : [];

  const href = (over: { mes?: string; dia?: string | null; tipo?: string }) => {
    const p = new URLSearchParams();
    const m = over.mes ?? mes;
    const t = over.tipo ?? tipo;
    p.set("mes", m);
    if (t !== "todos") p.set("tipo", t);
    if (empresa) p.set("empresa", empresa);
    if (over.dia) p.set("dia", over.dia);
    return `/pagamentos/agenda?${p.toString()}`;
  };

  const mesAnterior = somaMes(mes, -1);
  const mesSeguinte = somaMes(mes, 1);
  const podeVoltar = mesAnterior >= MES_MIN;

  const celulas: Array<string | null> = [
    ...Array(offsetInicio).fill(null),
    ...Array.from({ length: diasNoMes }, (_, k) => `${mes}-${pad(k + 1)}`),
  ];
  while (celulas.length % 7 !== 0) celulas.push(null);

  const abas = [
    { v: "todos", r: "Pagamentos e repasses" },
    { v: "pagamentos", r: "Só pagamentos" },
    { v: "repasses", r: "Só repasses" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Agenda de pagamentos"
        subtitle="Calendário de vencimentos e repasses. Somente leitura."
      />

      <EmpresaLembrada param="empresa" />

      {/* navegação do mês + tipo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {podeVoltar ? (
            <Link href={href({ mes: mesAnterior, dia: null })} aria-label="Mês anterior" className="h-9 w-9 inline-flex items-center justify-center rounded-ps-sm border border-ps-navy/15 bg-white hover:bg-ps-bg-2">‹</Link>
          ) : (
            <span aria-hidden className="h-9 w-9 inline-flex items-center justify-center rounded-ps-sm border border-ps-navy/10 bg-white text-ps-muted/40">‹</span>
          )}
          <h2 className="min-w-[170px] text-center text-lg font-semibold text-ps-ink">{MESES[mesNum - 1]} de {ano}</h2>
          <Link href={href({ mes: mesSeguinte, dia: null })} aria-label="Próximo mês" className="h-9 w-9 inline-flex items-center justify-center rounded-ps-sm border border-ps-navy/15 bg-white hover:bg-ps-bg-2">›</Link>
          {mes !== hoje.slice(0, 7) && (
            <Link href={href({ mes: hoje.slice(0, 7), dia: null })} className="ml-1 text-sm text-ps-green hover:underline">Ir para hoje</Link>
          )}
        </div>
        <AutoSubmitForm className="flex items-center gap-2">
          <input type="hidden" name="mes" value={mes} />
          {tipo !== "todos" && <input type="hidden" name="tipo" value={tipo} />}
          <label htmlFor="agenda-empresa" className="text-sm text-ps-muted">Empresa</label>
          <select
            id="agenda-empresa"
            name="empresa"
            defaultValue={empresa}
            className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
          >
            <option value="">Todas as empresas</option>
            {(empresas ?? []).map((c: any) => (
              <option key={c.id} value={c.id}>{companyLabel(c)}</option>
            ))}
          </select>
        </AutoSubmitForm>
        <nav aria-label="Tipo de lançamento" className="flex flex-wrap gap-1 rounded-ps-sm border border-ps-navy/10 bg-white p-1">
          {abas.map((a) => (
            <Link
              key={a.v}
              href={href({ tipo: a.v, dia: diaSel })}
              aria-current={tipo === a.v ? "page" : undefined}
              className={`px-3 py-1.5 rounded-ps-sm text-sm ${tipo === a.v ? "bg-ps-navy text-white" : "text-ps-muted hover:text-ps-ink"}`}
            >
              {a.r}
            </Link>
          ))}
        </nav>
      </div>

      {/* resumo do mês */}
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-px rounded-ps overflow-hidden bg-ps-navy/10 shadow-ps-sm">
        {[
          { r: "A pagar no mês", v: formatBRL(resumo.aPagar), s: `${resumo.qtdAbertos} lançamento(s) em aberto` },
          { r: "Repasses a pagar", v: formatBRL(resumo.repasses), s: "Faturas com repasse em aberto" },
          { r: "Vencidos no mês", v: formatBRL(resumo.vencidos), s: "Em aberto com data anterior a hoje" },
          { r: "Pago no mês", v: formatBRL(resumo.pagos), s: "Lançamentos com baixa" },
        ].map((c) => (
          <div key={c.r} className="bg-white px-4 py-3">
            <dt className="text-xs text-ps-muted">{c.r}</dt>
            <dd className="mt-0.5 text-[20px] font-semibold tabular-nums whitespace-nowrap text-ps-ink">{c.v}</dd>
            <p className="text-xs text-ps-muted">{c.s}</p>
          </div>
        ))}
      </dl>

      {!!vencidosTotal && vencidosTotal > 0 && (
        <p className="text-sm text-ps-muted">
          Há <strong className="text-red-700">{vencidosTotal}</strong> lançamento(s) vencido(s) e em aberto no total (todos os meses).{" "}
          <Link href="/pagamentos?status=em_aberto" className="text-ps-green hover:underline">Ver em Pagamentos</Link>
        </p>
      )}

      {/* calendário */}
      <div className="rounded-ps bg-white shadow-ps-sm overflow-hidden">
        <div className="grid grid-cols-7 border-b border-ps-navy/10 bg-ps-bg-2 text-xs font-medium text-ps-muted">
          {DIAS_SEMANA.map((d) => (
            <div key={d} className="px-2 py-2 text-center">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {celulas.map((dia, idx) => {
            if (!dia) return <div key={`v${idx}`} className="min-h-[56px] sm:min-h-[104px] bg-ps-bg-2/40 border-b border-r border-ps-navy/5" />;
            const lista = porDia.get(dia) ?? [];
            const ehHoje = dia === hoje;
            const sel = dia === diaSel;
            const fimDeSemana = idx % 7 === 0 || idx % 7 === 6;
            const total = soma(lista);
            const temVencido = lista.some((i) => i.situacao === "vencido");
            const temRepasse = lista.some((i) => i.repasse);
            const cell = (
              <div className={`h-full min-h-[56px] sm:min-h-[104px] p-1.5 border-b border-r border-ps-navy/5 ${fimDeSemana ? "bg-ps-bg-2/40" : "bg-white"} ${sel ? "ring-2 ring-inset ring-ps-green" : ""} ${lista.length ? "hover:bg-ps-bg-2" : ""}`}>
                <div className="flex items-center justify-between">
                  <span className={`text-xs tabular-nums ${ehHoje ? "inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-ps-navy px-1 text-white font-semibold" : "text-ps-muted"}`}>
                    {Number(dia.slice(8))}
                  </span>
                  {lista.length > 0 && (
                    <span className="flex items-center gap-1 text-[10px] text-ps-muted">
                      {temRepasse && <span title="Tem repasse" className="rounded px-1 bg-purple-100 text-purple-700">R</span>}
                      {temVencido && <span className="h-1.5 w-1.5 rounded-full bg-red-500" title="Tem vencido" />}
                      {lista.length}
                    </span>
                  )}
                </div>
                {lista.length > 0 && (
                  <>
                    <p className="mt-1 text-[11px] font-medium tabular-nums text-ps-ink sm:hidden">{formatBRL(total)}</p>
                    <ul className="mt-1 hidden sm:block space-y-0.5">
                      {lista.slice(0, 3).map((i) => (
                        <li key={i.id} className={`truncate rounded border px-1 py-0.5 text-[11px] leading-tight ${ESTILO[i.situacao].chip}`} title={`${i.fornecedor} · ${formatBRL(i.valor)}`}>
                          {i.repasse && <span className="font-semibold">R · </span>}
                          {i.fornecedor}
                        </li>
                      ))}
                      {lista.length > 3 && <li className="text-[11px] text-ps-muted">+{lista.length - 3} · {formatBRL(total)}</li>}
                      {lista.length <= 3 && <li className="text-[11px] font-medium tabular-nums text-ps-ink pt-0.5">{formatBRL(total)}</li>}
                    </ul>
                  </>
                )}
              </div>
            );
            return lista.length ? (
              <Link key={dia} href={href({ dia })} aria-label={`${dataBR(dia)}: ${lista.length} lançamento(s), ${formatBRL(total)}`} className="block">
                {cell}
              </Link>
            ) : (
              <div key={dia}>{cell}</div>
            );
          })}
        </div>
      </div>

      {/* legenda */}
      <div className="flex flex-wrap items-center gap-4 text-xs text-ps-muted">
        {(Object.keys(ESTILO) as Array<keyof typeof ESTILO>).map((k) => (
          <span key={k} className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${ESTILO[k].ponto}`} />{ESTILO[k].rotulo}</span>
        ))}
        <span className="inline-flex items-center gap-1.5"><span className="rounded px-1 bg-purple-100 text-purple-700 text-[10px]">R</span>Repasse (ligado a fatura)</span>
        <span>Os valores do dia somam todos os lançamentos, pagos ou não.</span>
      </div>

      {/* lista do dia */}
      {diaSel && (
        <section aria-label={`Lançamentos de ${dataBR(diaSel)}`} className="rounded-ps bg-white shadow-ps-sm">
          <header className="flex items-center justify-between gap-3 px-4 py-3 border-b border-ps-navy/10">
            <h3 className="text-base font-semibold text-ps-ink">
              {dataBR(diaSel)} · {listaDia.length} lançamento(s) · {formatBRL(soma(listaDia))}
            </h3>
            <Link href={href({ dia: null })} className="text-sm text-ps-muted hover:text-ps-ink">Fechar</Link>
          </header>
          {listaDia.length === 0 ? (
            <p className="px-4 py-6 text-sm text-ps-muted">Nenhum lançamento neste dia com o filtro atual.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-ps-muted border-b border-ps-navy/10">
                    <th className="px-4 py-2 font-medium">Fornecedor</th>
                    <th className="px-4 py-2 font-medium">Descrição</th>
                    <th className="px-4 py-2 font-medium">Empresa</th>
                    <th className="px-4 py-2 font-medium">Tipo</th>
                    <th className="px-4 py-2 font-medium">Situação</th>
                    <th className="px-4 py-2 font-medium text-right">Valor</th>
                  </tr>
                </thead>
                <tbody>
                  {listaDia.map((i) => (
                    <tr key={i.id} className="border-b border-ps-navy/5 last:border-0">
                      <td className="px-4 py-2.5 max-w-[220px] truncate" title={i.fornecedor}>
                        <Link href={`/pagamentos/${i.id}`} className="text-ps-ink hover:underline">{i.fornecedor}</Link>
                      </td>
                      <td className="px-4 py-2.5 max-w-[280px] truncate text-ps-muted" title={i.descricao}>{i.descricao || "—"}</td>
                      <td className="px-4 py-2.5 text-ps-muted">{i.empresa}</td>
                      <td className="px-4 py-2.5">{i.repasse ? <span className="rounded px-1.5 py-0.5 text-xs bg-purple-100 text-purple-700">Repasse</span> : <span className="text-ps-muted">Pagamento</span>}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-col items-start">
                          <StatusBadge status={i.situacao === "pago" ? "pago" : i.situacao === "vencido" ? "em_aberto" : "provisionado"} />
                          {i.situacao === "vencido" && <CriticidadeBadge vencimento={i.dia} />}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatBRL(i.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {itens.length === 0 && (
        <p className="text-sm text-ps-muted">Nenhum lançamento em {MESES[mesNum - 1].toLowerCase()} de {ano} com este filtro.</p>
      )}
    </div>
  );
}
