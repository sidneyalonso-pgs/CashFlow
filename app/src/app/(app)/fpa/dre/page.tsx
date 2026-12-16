import { DATA_CORTE, desdeCorte } from "@/lib/corte";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { todasLinhas } from "@/lib/supabase/paginar";
import { PageHeader } from "@/components/PageHeader";
import { FpaTabs } from "../FpaTabs";
import { DreTable } from "../DreTable";
import { colunasMensais, colunasSemanais, montaDre } from "../dreData";

export default async function DreGerencialPage({
  searchParams,
}: {
  searchParams: { visao?: string; ano?: string; mes?: string; company_id?: string };
}) {
  const supabase = createClient();
  const hoje = new Date().toISOString().slice(0, 10);
  const semanal = searchParams.visao === "semanal";
  const ano = Math.max(2026, Number(searchParams.ano) || Number(hoje.slice(0, 4)));
  // Data de corte: não exibe competências anteriores
  const mes = [/^\d{4}-\d{2}$/.test(searchParams.mes ?? "") ? searchParams.mes! : hoje.slice(0, 7), DATA_CORTE.slice(0, 7)].sort().pop()!;

  const { data: companies } = await supabase.from("companies").select("id, legal_name, trade_name").order("legal_name");
  const padrao = (companies ?? []).find((c) => (c.trade_name ?? "").toLowerCase() === "pagsmile ip") ?? companies?.[0];
  const companyId = searchParams.company_id || padrao?.id || "";

  const cols = (semanal ? colunasSemanais(mes) : colunasMensais(ano)).filter((c) => c.to >= DATA_CORTE);
  const from = cols[0].from;
  const to = cols[cols.length - 1].to;

  const REV_BASE = "status, realized_amount, realized_date, expected_amount, expected_date, categories(name, fpa_classification)";
  // competence_date (migration 0032): dia de REFERÊNCIA das receitas da Central Piloto, que a DRE usa no lugar do caixa
  const REV_COMP = `${REV_BASE}, competence_date`;
  const [payRes, revComp, ajustes, auth] = await Promise.all([
    todasLinhas(supabase
      .from("payments")
      .select("status, gross_amount, description, competence_date, categories(name, fpa_classification), suppliers(dre_classification, legal_name)")
      .eq("company_id", companyId)
      .in("status", ["pago", "agendado"])
      .is("deleted_at", null)
      .gte("competence_date", from)
      .lte("competence_date", to)),
    todasLinhas(supabase
      .from("revenues")
      .select(REV_COMP)
      .eq("company_id", companyId)
      .in("status", ["recebida", "estimada"])
      .is("deleted_at", null)),
    supabase.from("dre_ajustes_manuais").select("periodo, valor").eq("company_id", companyId).eq("linha", "pdd"),
    supabase.auth.getUser(),
  ]);
  // antes da migration 0033 a classificação DRE do fornecedor não existe: cai para a leitura sem ela
  let payments: any[] = (payRes.data ?? []) as any[];
  if (payRes.error) {
    const { data: semClasse } = await todasLinhas(supabase
      .from("payments")
      .select("status, gross_amount, description, competence_date, categories(name, fpa_classification), suppliers(legal_name)")
      .eq("company_id", companyId)
      .in("status", ["pago", "agendado"])
      .is("deleted_at", null)
      .gte("competence_date", from)
      .lte("competence_date", to));
    payments = (semClasse ?? []) as any[];
  }
  // antes da migration 0032 a coluna de competência não existe: cai para a leitura simples
  let revenues: any[] = (revComp.data ?? []) as any[];
  if (revComp.error) {
    const { data: simples } = await todasLinhas(supabase
      .from("revenues")
      .select(REV_BASE)
      .eq("company_id", companyId)
      .in("status", ["recebida", "estimada"])
      .is("deleted_at", null));
    revenues = (simples ?? []) as any[];
  }
  const user = auth.data.user;
  const { data: prof } = user ? await supabase.from("profiles").select("role").eq("id", user.id).single() : { data: null };
  const editaPdd = !semanal && ["administrador", "tesouraria"].includes(prof?.role ?? "");

  // a DRE é por competência: receita da Central Piloto entra no dia de REFERÊNCIA; o caixa (apuração)
  // fica no Cash Flow. As demais receitas continuam pela data de recebimento ou de previsão.
  const comCompetencia = revenues.map((r: any) =>
    r.competence_date ? { ...r, realized_date: r.competence_date, expected_date: r.competence_date } : r
  );
  const revs = comCompetencia.filter((r: any) => {
    const d = r.status === "recebida" ? r.realized_date : r.expected_date;
    return d && d >= from && d <= to;
  });
  const pdd: Record<string, number> = {};
  for (const a of (ajustes.data ?? []) as any[]) pdd[String(a.periodo).slice(0, 7)] = Number(a.valor);

  const rows = montaDre(cols, payments, revs, pdd);

  const link = (p: Record<string, string>) => {
    const q = new URLSearchParams({ visao: semanal ? "semanal" : "mensal", ano: String(ano), mes, company_id: companyId, ...p });
    return `/fpa/dre?${q.toString()}`;
  };
  const pill = (on: boolean) =>
    `px-3 py-1.5 text-sm rounded-full border ${on ? "bg-ps-navy text-white border-ps-navy" : "border-ps-navy/15 text-ps-ink hover:bg-ps-navy/[0.04]"}`;

  return (
    <div>
      <PageHeader title="FP&A" subtitle="DRE gerencial — realizado × projetado, por categoria" />
      <FpaTabs ativa="dre" />

      <form className="flex flex-wrap items-center gap-3 mb-5">
        <input type="hidden" name="visao" value={semanal ? "semanal" : "mensal"} />
        <select name="company_id" defaultValue={companyId} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
          {(companies ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.trade_name || c.legal_name}
            </option>
          ))}
        </select>
        {semanal ? (
          <input type="month" name="mes" min={DATA_CORTE.slice(0, 7)} defaultValue={mes} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm" />
        ) : (
          <input type="number" name="ano" defaultValue={ano} min={2026} max={2035} className="w-24 rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm" />
        )}
        <button className="text-sm text-ps-navy underline" type="submit">
          Atualizar
        </button>
        <div className="flex gap-2 ml-auto">
          <Link href={link({ visao: "mensal" })} className={pill(!semanal)}>
            Mensal
          </Link>
          <Link href={link({ visao: "semanal" })} className={pill(semanal)}>
            Semanal
          </Link>
        </div>
      </form>

      <p className="text-xs text-ps-muted mb-3">
        Real = pagamentos pagos e receitas recebidas. Projetado = pagamentos agendados e receitas estimadas. Competência pela data do lançamento.
        Despesas aparecem negativas. {semanal ? "Semanas de segunda a domingo, cortadas nos limites do mês." : "A PDD é lançada à mão, em cada mês."}
      </p>

      <DreTable cols={cols} rows={rows} companyId={companyId} editaPdd={editaPdd} />
    </div>
  );
}
