import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { formatBRL } from "@/lib/calculations/money";
import { hojeBR } from "@/lib/calculations/centralPiloto";

export const dynamic = "force-dynamic";

const dataBR = (iso: string) => iso.split("-").reverse().join("/");
function somaDias(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const soma = (xs: Array<number | string | null | undefined>) => Math.round(xs.reduce<number>((s, x) => s + Number(x ?? 0), 0) * 100) / 100;

type Tom = "critico" | "atencao" | "ok";
const TOM: Record<Tom, string> = {
  critico: "border-l-red-500 bg-red-50/40",
  atencao: "border-l-amber-500 bg-amber-50/40",
  ok: "border-l-green-500",
};

type Linha = { chave: string; titulo: string; detalhe: string; href: string };
type Item = { titulo: string; resumo: string; tom: Tom; href: string; acao: string; linhas: Linha[] };

function Cartao({ item }: { item: Item }) {
  return (
    <div className={`bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 border-l-4 ${TOM[item.tom]} p-4 flex flex-col gap-2`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-ps-ink">{item.titulo}</h3>
          <p className="text-sm text-ps-muted">{item.resumo}</p>
        </div>
        <Link href={item.href} className="shrink-0 text-xs font-medium text-ps-navy underline">
          {item.acao}
        </Link>
      </div>
      {item.linhas.length > 0 && (
        <ul className="divide-y divide-ps-navy/5 text-sm">
          {item.linhas.map((l) => (
            <li key={l.chave} className="py-1.5 flex items-center justify-between gap-3">
              <Link href={l.href} className="truncate text-ps-ink hover:underline">
                {l.titulo}
              </Link>
              <span className="shrink-0 text-xs text-ps-muted tabular-nums">{l.detalhe}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Minha Operação: a fila do dia, montada só com consultas ao que já existe (nada é duplicado).
 * O item sai da fila quando o estado do registro muda (baixa, conciliação, importação...).
 */
export default async function MinhaOperacaoPage() {
  const supabase = createClient();
  const hoje = hojeBR();
  const em7 = somaDias(hoje, 7);

  const [vencidos, proximos, receber, contas, pendentes, setup, piloto] = await Promise.all([
    supabase
      .from("payments")
      .select("id, description, gross_amount, due_date, suppliers(legal_name)")
      .is("deleted_at", null)
      .not("status", "in", '("pago","cancelado")')
      .lt("due_date", hoje)
      .order("due_date")
      .limit(1000),
    supabase
      .from("payments")
      .select("id, description, gross_amount, due_date, suppliers(legal_name)")
      .is("deleted_at", null)
      .not("status", "in", '("pago","cancelado")')
      .gte("due_date", hoje)
      .lte("due_date", em7)
      .order("due_date")
      .limit(1000),
    supabase
      .from("revenues")
      .select("id, description, expected_amount, expected_date")
      .is("deleted_at", null)
      .not("status", "in", '("recebida","cancelada")')
      .or("origem.is.null,origem.not.like.projecao*")
      .lte("expected_date", hoje)
      .order("expected_date")
      .limit(1000),
    supabase.from("bank_accounts").select("id, nickname, bank_name, companies(trade_name, legal_name)").order("bank_name"),
    supabase.from("bank_statement_entries").select("bank_account_id").eq("reconciliation_status", "pendente").limit(1000),
    supabase
      .from("setup_parcelas")
      .select("id, cliente_nome, valor, vencimento, status, parcela_num, parcelas_total")
      .in("status", ["aguardando_conferencia", "provisionada"])
      .order("vencimento")
      .limit(500),
    supabase.from("salva_guarda_diario").select("data").order("data", { ascending: false }).limit(1).maybeSingle(),
  ]);

  const v = (vencidos.data ?? []) as any[];
  const p = (proximos.data ?? []) as any[];
  const r = (receber.data ?? []) as any[];
  const st = (setup.data ?? []) as any[];
  const nomeConta = (c: any) => c.nickname ?? c.bank_name ?? "Conta";

  // extratos: última data importada de cada conta que já teve extrato
  const ultimas = await Promise.all(
    ((contas.data ?? []) as any[]).map(async (c) => {
      const { data } = await supabase
        .from("bank_statement_entries")
        .select("entry_date")
        .eq("bank_account_id", c.id)
        .order("entry_date", { ascending: false })
        .limit(1)
        .maybeSingle();
      return { conta: c, ultima: (data as any)?.entry_date as string | undefined };
    })
  );
  const comExtrato = ultimas.filter((u) => u.ultima);
  // fim de semana e feriado sem movimento: só considera desatualizado depois de 4 dias corridos
  const desatualizados = comExtrato.filter((u) => u.ultima! < somaDias(hoje, -4));

  const pendPorConta = new Map<string, number>();
  for (const e of (pendentes.data ?? []) as any[]) pendPorConta.set(e.bank_account_id, (pendPorConta.get(e.bank_account_id) ?? 0) + 1);
  const totalPend = Array.from(pendPorConta.values()).reduce((s, n) => s + n, 0);
  const contasPorId = new Map(((contas.data ?? []) as any[]).map((c) => [c.id, c]));

  const setupAtrasado = st.filter((x) => x.status === "provisionada" && x.vencimento <= hoje);
  const setupConferir = st.filter((x) => x.status === "aguardando_conferencia");

  const ultimaApuracao: string | null = (piloto.data as any)?.data ?? null;
  const atrasoPiloto = ultimaApuracao ? Math.round((Date.parse(hoje) - Date.parse(ultimaApuracao)) / 86400000) : null;

  const itens: Item[] = [
    {
      titulo: "Pagamentos vencidos",
      resumo: v.length ? `${v.length} em aberto · ${formatBRL(soma(v.map((x) => x.gross_amount)))}` : "Nenhum vencido",
      tom: v.length ? "critico" : "ok",
      href: "/pagamentos?status=em_aberto",
      acao: "Abrir pagamentos",
      linhas: v.slice(0, 5).map((x) => ({
        chave: x.id,
        titulo: `${x.suppliers?.legal_name ?? "—"} · ${x.description ?? ""}`,
        detalhe: `${dataBR(x.due_date)} · ${formatBRL(Number(x.gross_amount))}`,
        href: `/pagamentos/${x.id}`,
      })),
    },
    {
      titulo: "A pagar nos próximos 7 dias",
      resumo: p.length ? `${p.length} lançamentos · ${formatBRL(soma(p.map((x) => x.gross_amount)))}` : "Nada a vencer na semana",
      tom: p.length ? "atencao" : "ok",
      href: `/pagamentos?status=provisionado&date_to=${em7}`,
      acao: "Abrir pagamentos",
      linhas: p.slice(0, 5).map((x) => ({
        chave: x.id,
        titulo: `${x.suppliers?.legal_name ?? "—"} · ${x.description ?? ""}`,
        detalhe: `${dataBR(x.due_date)} · ${formatBRL(Number(x.gross_amount))}`,
        href: `/pagamentos/${x.id}`,
      })),
    },
    {
      titulo: "Recebimentos a confirmar",
      resumo: r.length ? `${r.length} previstos até hoje, sem baixa · ${formatBRL(soma(r.map((x) => x.expected_amount)))}` : "Nenhum recebimento pendente",
      tom: r.length ? "atencao" : "ok",
      href: "/receitas",
      acao: "Abrir receitas",
      linhas: r.slice(0, 5).map((x) => ({
        chave: x.id,
        titulo: x.description ?? "Receita",
        detalhe: `${dataBR(x.expected_date)} · ${formatBRL(Number(x.expected_amount))}`,
        href: "/receitas",
      })),
    },
    {
      titulo: "Débitos de setup",
      resumo:
        setupAtrasado.length || setupConferir.length
          ? `${setupAtrasado.length} vencido(s)/do dia · ${setupConferir.length} parcela(s) a conferir`
          : "Nada pendente",
      tom: setupAtrasado.length ? "critico" : setupConferir.length ? "atencao" : "ok",
      href: "/faturamento/setup",
      acao: "Abrir fila de setup",
      linhas: [...setupAtrasado, ...setupConferir].slice(0, 5).map((x) => ({
        chave: x.id,
        titulo: `${x.cliente_nome} · parcela ${x.parcela_num}/${x.parcelas_total}`,
        detalhe: `${x.status === "provisionada" ? dataBR(x.vencimento) : "a conferir"} · ${formatBRL(Number(x.valor))}`,
        href: "/faturamento/setup",
      })),
    },
    {
      titulo: "Extratos bancários",
      resumo: desatualizados.length
        ? `${desatualizados.length} conta(s) sem extrato recente`
        : comExtrato.length
        ? "Extratos em dia"
        : "Nenhum extrato importado",
      tom: desatualizados.length ? "critico" : "ok",
      href: "/conciliacao/importar",
      acao: "Importar extrato",
      linhas: desatualizados.slice(0, 6).map((u) => ({
        chave: u.conta.id,
        titulo: `${nomeConta(u.conta)} · último lançamento importado`,
        detalhe: dataBR(u.ultima!),
        href: "/conciliacao/importar",
      })),
    },
    {
      titulo: "Conciliação pendente",
      resumo: totalPend ? `${totalPend} lançamentos do extrato sem vínculo` : "Tudo conciliado",
      tom: totalPend ? "atencao" : "ok",
      href: "/conciliacao",
      acao: "Abrir conciliação",
      linhas: Array.from(pendPorConta.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([id, n]) => ({
          chave: id,
          titulo: nomeConta(contasPorId.get(id) ?? {}),
          detalhe: `${n} pendente(s)`,
          href: `/conciliacao?conta=${id}`,
        })),
    },
    {
      titulo: "Central Piloto",
      resumo: ultimaApuracao ? `Última referência lançada: ${dataBR(ultimaApuracao)}` : "Nenhum dia lançado",
      tom: atrasoPiloto === null || atrasoPiloto > 3 ? "critico" : atrasoPiloto > 2 ? "atencao" : "ok",
      href: "/operacoes/central-piloto",
      acao: "Abrir Central Piloto",
      linhas: [],
    },
  ];

  const urgentes = itens.filter((i) => i.tom === "critico").length;

  return (
    <div>
      <PageHeader
        title="Minha Operação"
        subtitle={`Fila do dia · ${dataBR(hoje)} · ${urgentes ? `${urgentes} item(ns) pedem ação` : "nada urgente"}`}
      />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {[...itens.filter((i) => i.tom === "critico"), ...itens.filter((i) => i.tom === "atencao"), ...itens.filter((i) => i.tom === "ok")].map((i) => (
          <Cartao key={i.titulo} item={i} />
        ))}
      </div>
      <p className="text-xs text-ps-muted mt-4">
        Cada item sai da fila sozinho quando o registro muda de estado (baixa, conciliação, importação). Sem checkbox à parte.
      </p>
    </div>
  );
}
