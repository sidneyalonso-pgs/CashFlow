import { DATA_CORTE } from "@/lib/corte";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { todasLinhas } from "@/lib/supabase/paginar";
import { PageHeader } from "@/components/PageHeader";
import { ReconcileRow } from "./ReconcileRow";
import { ExportReconciliationButton } from "./ExportReconciliationButton";
import { ExportDeParaButton } from "./ExportDeParaButton";
import { SessionDeleteButton } from "./SessionDeleteButton";
import { companyLabel } from "@/lib/format";
import { AutoMatchPanel, type ProposalView } from "./AutoMatchPanel";
import { DailyBalancePanel, type DailyRow } from "./DailyBalancePanel";
import { buildProposals, entradasDeValorRepetido, type MatchEntry } from "@/lib/reconciliation/autoMatch";
import { getAccountBalanceAsOf, getAccountDailyMovements } from "@/lib/calculations/accountBalance";

/** "Categoria · Centro de custo" (o que existir) */
function catLabel(category?: string | null, costCenter?: string | null): string | null {
  const parts = [category, costCenter].filter(Boolean) as string[];
  return parts.length > 0 ? parts.join(" · ") : null;
}

function addDays(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const BANK_COLORS: Record<string, string> = {
  "Banco Inter": "bg-orange-400",
  "Inter": "bg-orange-400",
  "Itaú": "bg-orange-600",
  "Bradesco": "bg-red-600",
  "Santander": "bg-red-500",
  "Caixa": "bg-blue-700",
  "BB": "bg-yellow-500",
  "Banco do Brasil": "bg-yellow-500",
  "Nubank": "bg-purple-600",
};

const TRANSFER_LABELS: Record<string, string> = {
  pix_enviado: "Pix enviado",
  pix_recebido: "Pix recebido",
  ted_enviado: "TED enviado",
  ted_recebido: "TED recebido",
  reembolso: "Reembolso",
  debito_bancario: "Débito bancário",
  transferencia_interna: "Transferência entre contas",
};

function bankDot(bankName: string | null) {
  const key = Object.keys(BANK_COLORS).find((k) =>
    (bankName ?? "").toLowerCase().includes(k.toLowerCase())
  );
  return key ? BANK_COLORS[key] : "bg-ps-navy/30";
}

function fmtDate(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: { open?: string; conta?: string; vis?: string; q?: string };
}) {
  const supabase = createClient();
  const openImportId = searchParams.open;
  // Visão contínua por conta: junta os lançamentos de todos os arquivos da conta, a partir da data de corte
  const contaAbertaId = openImportId ? undefined : searchParams.conta;

  // Buscar todos os imports com info da conta e empresa
  const { data: imports } = await supabase
    .from("bank_statement_imports")
    .select("id, file_name, created_at, imported_rows, total_rows, bank_account_id, bank_accounts(nickname, bank_name, company_id, companies(legal_name, trade_name))")
    .order("created_at", { ascending: false });

  // Buscar contagem de entradas por status para cada import
  const { data: entryCounts } = await todasLinhas(supabase
    .from("bank_statement_entries")
    .select("import_id, reconciliation_status"));

  // Agrupar contagens por import_id
  const countsByImport: Record<string, { total: number; conciliado: number; pendente: number; ignorado: number }> = {};
  for (const e of entryCounts ?? []) {
    if (!countsByImport[e.import_id]) countsByImport[e.import_id] = { total: 0, conciliado: 0, pendente: 0, ignorado: 0 };
    countsByImport[e.import_id].total++;
    if (e.reconciliation_status === "conciliado_manualmente") countsByImport[e.import_id].conciliado++;
    else if (e.reconciliation_status === "ignorado") countsByImport[e.import_id].ignorado++;
    else countsByImport[e.import_id].pendente++;
  }

  // Cobertura: data da linha mais recente já importada (a taxa só vale até essa data)
  const { data: ultimaLinha } = await supabase
    .from("bank_statement_entries")
    .select("entry_date")
    .order("entry_date", { ascending: false })
    .limit(1);
  const coberturaAte: string | null = ultimaLinha?.[0]?.entry_date ?? null;
  const hojeIso = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const diasDefasagem = coberturaAte ? Math.round((Date.parse(hojeIso) - Date.parse(coberturaAte)) / 86400000) : null;

  // Stats globais
  const totalImports = (imports ?? []).length;
  const globalTotal = Object.values(countsByImport).reduce((s, c) => s + c.total, 0);
  const globalConciliado = Object.values(countsByImport).reduce((s, c) => s + c.conciliado + c.ignorado, 0);
  const globalPct = globalTotal > 0 ? Math.round((globalConciliado / globalTotal) * 100) : 0;
  const globalPendente = globalTotal - globalConciliado;

  // Workspace do import aberto
  let entries: any[] = [];
  let reconciledEntries: any[] = [];
  let reconciledMap: Record<string, { key: string; label: string; amount: number; date: string; category?: string | null }> = {};
  let paymentCandidates: any[] = [];
  let revenueCandidates: any[] = [];
  let investmentApplicationCandidates: any[] = [];
  let investmentRedemptionCandidates: any[] = [];
  let transferOutflowCandidates: any[] = [];
  let transferInflowCandidates: any[] = [];
  let openImport: any = null;
  let proposals: ProposalView[] = [];
  let valorRepetido = new Set<string>();
  let dailyRows: DailyRow[] = [];
  let dailyLabel = "";
  let dailyPeriod = "";

  if (openImportId || contaAbertaId) {
    openImport = openImportId
      ? (imports ?? []).find((i: any) => i.id === openImportId)
      : (imports ?? []).find((i: any) => i.bank_account_id === contaAbertaId);
    const bankAccountId = openImport?.bank_account_id;
    const escopo = (q: any) => (openImportId ? q.eq("import_id", openImportId) : q.eq("bank_account_id", bankAccountId).gte("entry_date", DATA_CORTE));

    // Entradas pendentes deste import
    const { data: pendingData } = await todasLinhas(escopo(supabase
      .from("bank_statement_entries")
      .select("id, entry_date, bank_description, amount, direction, bank_account_id"))
      .eq("reconciliation_status", "pendente")
      .order("entry_date"));

    // Entradas conciliadas deste import.
    // reconciliations.entity_id é polimórfico (sem FK para payments/revenues/...), então o PostgREST não
    // monta esse join: embute só reconciliations (que tem FK para a linha) e busca os lançamentos à parte.
    const { data: reconciledRaw } = await todasLinhas(escopo(supabase
      .from("bank_statement_entries")
      .select("id, entry_date, bank_description, amount, direction, reconciliation_status, reconciliations(entity_type, entity_id)"))
      .in("reconciliation_status", ["conciliado_manualmente", "ignorado"])
      .order("entry_date"));

    const fetchByIds = async (table: string, select: string, ids: string[]) => {
      const out: any[] = [];
      const unique = Array.from(new Set(ids));
      for (let i = 0; i < unique.length; i += 100) {
        const { data } = await supabase.from(table).select(select).in("id", unique.slice(i, i + 100));
        out.push(...(data ?? []));
      }
      return new Map<string, any>(out.map((r: any) => [r.id, r]));
    };
    const idsOfType = (types: string[]) =>
      (reconciledRaw ?? []).flatMap((e: any) =>
        (e.reconciliations ?? []).filter((r: any) => types.includes(r.entity_type)).map((r: any) => r.entity_id)
      );
    const [paymentsById, revenuesById, investmentsById, transfersById] = await Promise.all([
      fetchByIds("payments", "id, description, gross_amount, effective_payment_date, categories(name), cost_centers(name)", idsOfType(["payment"])),
      fetchByIds("revenues", "id, description, realized_amount, realized_date, categories(name)", idsOfType(["revenue"])),
      fetchByIds("investments", "id, institution, product, applied_amount, applied_date, redeemed_amount, redeemed_date", idsOfType(["investment_application", "investment_redemption"])),
      fetchByIds("transfers", "id, tipo, description, counterpart_name, amount, transfer_date", idsOfType(["transfer"])),
    ]);
    const reconciledData = (reconciledRaw ?? []).map((e: any) => ({
      ...e,
      reconciliations: (e.reconciliations ?? []).map((r: any) => ({
        ...r,
        payments: r.entity_type === "payment" ? paymentsById.get(r.entity_id) ?? null : null,
        revenues: r.entity_type === "revenue" ? revenuesById.get(r.entity_id) ?? null : null,
        investments:
          r.entity_type === "investment_application" || r.entity_type === "investment_redemption"
            ? investmentsById.get(r.entity_id) ?? null
            : null,
        transfers: r.entity_type === "transfer" ? transfersById.get(r.entity_id) ?? null : null,
      })),
    }));

    entries = pendingData ?? [];
    reconciledEntries = reconciledData ?? [];

    const companyId: string | null = (openImport?.bank_accounts as any)?.company_id ?? null;

    if (bankAccountId) {
      // Derivar intervalo de datas das entradas
      const allDates = [...(pendingData ?? []), ...(reconciledData ?? [])].map((e: any) => e.entry_date).sort();
      const minDate = allDates[0] ?? new Date().toISOString().slice(0, 7) + "-01";
      const maxDate = allDates[allDates.length - 1] ?? minDate;
      // folga de 3 dias: a baixa no Treasury pode estar alguns dias antes/depois da linha do banco
      const searchFrom = addDays(minDate, -3);
      const searchTo = addDays(maxDate, 3);

      // Busca pagamentos por empresa (não por conta específica) pra não perder lançamentos sem paying_bank_account_id
      let paymentsQuery = supabase
        .from("payments")
        .select("id, description, gross_amount, effective_payment_date, paying_bank_account_id, categories(name), cost_centers(name), suppliers(legal_name)")
        .eq("status", "pago")
        .is("deleted_at", null)
        .eq("reconciliation_status", "pendente")
        .gte("effective_payment_date", searchFrom)
        .lte("effective_payment_date", searchTo);
      if (companyId) paymentsQuery = paymentsQuery.eq("company_id", companyId);

      let revenuesQuery = supabase
        .from("revenues")
        .select("id, description, realized_amount, realized_date, origem, receiving_bank_account_id, categories(name)")
        .eq("status", "recebida")
        .is("deleted_at", null)
        .eq("reconciliation_status", "pendente")
        .gte("realized_date", searchFrom)
        .lte("realized_date", searchTo);
      if (companyId) revenuesQuery = revenuesQuery.eq("company_id", companyId);

      const [{ data: paymentsData }, { data: revenuesData }, { data: investmentsData }, { data: transfersData }, { data: accountsData }] = await Promise.all([
        todasLinhas(paymentsQuery),
        todasLinhas(revenuesQuery),
        supabase
          .from("investments")
          .select("id, institution, product, applied_amount, applied_date, redeemed_amount, redeemed_date, status")
          .eq("bank_account_id", bankAccountId)
          .gte("applied_date", searchFrom)
          .lte("applied_date", searchTo),
        supabase
          .from("transfers")
          .select("id, tipo, description, counterpart_name, amount, transfer_date, from_account_id, to_account_id")
          .gte("transfer_date", searchFrom)
          .lte("transfer_date", searchTo)
          .or(`from_account_id.eq.${bankAccountId},to_account_id.eq.${bankAccountId}`),
        supabase.from("bank_accounts").select("id, nickname, bank_name"),
      ]);
      const accountNameById = new Map<string, string>((accountsData ?? []).map((a: any) => [a.id, a.nickname ?? a.bank_name]));

      const reconciledInvestmentIds = new Set(
        (reconciledData ?? [])
          .flatMap((e: any) => e.reconciliations ?? [])
          .filter((r: any) => r.entity_type === "investment_application" || r.entity_type === "investment_redemption")
          .map((r: any) => r.entity_id)
      );
      const reconciledTransferIds = new Set(
        (reconciledData ?? [])
          .flatMap((e: any) => e.reconciliations ?? [])
          .filter((r: any) => r.entity_type === "transfer")
          .map((r: any) => r.entity_id)
      );

      paymentCandidates = (paymentsData ?? []).map((p) => ({
        key: `payment:${p.id}`,
        entityType: "payment" as const,
        entityId: p.id,
        label: p.description,
        party: (p as any).suppliers?.legal_name ?? null,
        amount: Number(p.gross_amount),
        date: p.effective_payment_date,
        accountId: p.paying_bank_account_id ?? null,
        accountName: p.paying_bank_account_id ? accountNameById.get(p.paying_bank_account_id) ?? null : null,
        categoryName: catLabel((p as any).categories?.name, (p as any).cost_centers?.name),
      }));

      // Receitas da Central Piloto que caíram juntas (mesma data de apuração e banco) aparecem numa
      // linha só — categoria + soma — porque o extrato traz um crédito único. As demais, uma a uma.
      const gruposCentral = new Map<string, any[]>();
      const avulsas: any[] = [];
      for (const r of (revenuesData ?? []) as any[]) {
        if (r.origem === "central_piloto" && r.receiving_bank_account_id) {
          const chave = `${r.realized_date}|${r.receiving_bank_account_id}`;
          gruposCentral.set(chave, [...(gruposCentral.get(chave) ?? []), r]);
        } else avulsas.push(r);
      }
      const dataBRConc = (iso: string) => iso.split("-").reverse().join("/");
      const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

      revenueCandidates = avulsas.map((r) => ({
        key: `revenue:${r.id}`,
        entityType: "revenue" as const,
        entityId: r.id,
        label: r.description,
        amount: Number(r.realized_amount),
        date: r.realized_date,
        accountId: r.receiving_bank_account_id ?? null,
        accountName: r.receiving_bank_account_id ? accountNameById.get(r.receiving_bank_account_id) ?? null : null,
        categoryName: r.categories?.name ?? null,
      }));
      for (const [chave, grupo] of Array.from(gruposCentral.entries())) {
        const porCategoria = new Map<string, number>();
        for (const r of grupo) {
          const nome = r.categories?.name ?? "Sem categoria";
          porCategoria.set(nome, (porCategoria.get(nome) ?? 0) + Number(r.realized_amount));
        }
        const soma = Math.round(grupo.reduce((s: number, r: any) => s + Number(r.realized_amount), 0) * 100) / 100;
        const data = chave.split("|")[0];
        revenueCandidates.push({
          key: `grupo:${chave}`,
          entityType: "revenue" as const,
          entityId: grupo[0].id,
          entityIds: grupo.map((r: any) => r.id),
          label: `Central Piloto ${dataBRConc(data)}: ${Array.from(porCategoria.entries()).map(([n, v]) => `${n} ${brl(v)}`).join(" + ")}`,
          amount: soma,
          date: data,
          categoryName: Array.from(porCategoria.keys()).join(" + "),
          accountId: grupo[0].receiving_bank_account_id ?? null,
          accountName: grupo[0].receiving_bank_account_id ? accountNameById.get(grupo[0].receiving_bank_account_id) ?? null : null,
        });
      }

      for (const inv of investmentsData ?? []) {
        if (!reconciledInvestmentIds.has(`app:${inv.id}`)) {
          investmentApplicationCandidates.push({
            key: `investment_application:${inv.id}`,
            entityType: "investment_application" as const,
            entityId: inv.id,
            label: `Aplicação: ${inv.product} — ${inv.institution}`,
            amount: Number(inv.applied_amount),
            date: inv.applied_date,
            accountId: bankAccountId,
            categoryName: "Investimentos",
          });
        }
        if (inv.redeemed_date && !reconciledInvestmentIds.has(`red:${inv.id}`)) {
          investmentRedemptionCandidates.push({
            key: `investment_redemption:${inv.id}`,
            entityType: "investment_redemption" as const,
            entityId: inv.id,
            label: `Resgate: ${inv.product} — ${inv.institution}`,
            amount: Number(inv.redeemed_amount),
            date: inv.redeemed_date,
            accountId: bankAccountId,
            categoryName: "Investimentos",
          });
        }
      }

      for (const t of transfersData ?? []) {
        if (reconciledTransferIds.has(t.id)) continue;
        const label = `${TRANSFER_LABELS[t.tipo] ?? t.tipo}${t.counterpart_name ? ` — ${t.counterpart_name}` : t.description ? ` — ${t.description}` : ""}`;
        const candidate = {
          key: `transfer:${t.id}`,
          entityType: "transfer" as const,
          entityId: t.id,
          label,
          party: t.counterpart_name ?? t.description,
          amount: Number(t.amount),
          date: t.transfer_date,
          accountId: bankAccountId,
          categoryName: "Transferência entre contas",
        };
        if (t.from_account_id === bankAccountId) transferOutflowCandidates.push(candidate);
        if (t.to_account_id === bankAccountId) transferInflowCandidates.push(candidate);
      }

      // Sugestões automáticas (etapa 1) — só para linhas pendentes, sempre comparando a CONTA
      const candidatesFor = (e: MatchEntry) =>
        e.direction === "entrada"
          ? [...revenueCandidates, ...investmentRedemptionCandidates, ...transferInflowCandidates]
          : [...paymentCandidates, ...investmentApplicationCandidates, ...transferOutflowCandidates];
      const matchEntries: MatchEntry[] = entries.map((e: any) => ({
        id: e.id,
        date: e.entry_date,
        amount: Number(e.amount),
        direction: e.direction,
        description: e.bank_description ?? "",
      }));
      const entryById = new Map<string, any>(entries.map((e: any) => [e.id, e]));
      valorRepetido = entradasDeValorRepetido(matchEntries, candidatesFor);
      proposals = buildProposals(matchEntries, candidatesFor, bankAccountId).map((p) => {
        const rows = p.entryIds.map((id) => entryById.get(id)).filter(Boolean);
        return {
          id: p.entryIds[0],
          kind: p.kind,
          direction: rows[0].direction,
          confidence: p.confidence,
          reason: p.reason,
          entries: rows.map((e: any) => ({
            id: e.id,
            date: e.entry_date,
            description: e.bank_description ?? "",
            amount: Number(e.amount),
          })),
          candidates: p.candidates.map((c) => ({
            key: c.key,
            entityType: c.entityType,
            entityId: c.entityId,
            entityIds: c.entityIds,
            label: c.label,
            date: c.date,
            amount: c.amount,
            accountName: c.accountName ?? null,
            categoryName: c.categoryName ?? null,
          })),
        };
      });

      // Saldo diário banco x Treasury (etapa 2)
      if (companyId && allDates.length > 0) {
        const [{ data: acctEntries }, daily, opening] = await Promise.all([
          supabase
            .from("bank_statement_entries")
            .select("entry_date, amount, direction, bank_balance, reconciliation_status, created_at")
            .eq("bank_account_id", bankAccountId)
            .gte("entry_date", minDate)
            .lte("entry_date", maxDate)
            .order("created_at"),
          getAccountDailyMovements(supabase, bankAccountId, companyId, minDate, maxDate),
          getAccountBalanceAsOf(supabase, bankAccountId, companyId, addDays(minDate, -1)),
        ]);
        const byDay = new Map<string, DailyRow>();
        const dayRow = (d: string): DailyRow => {
          let r = byDay.get(d);
          if (!r) {
            r = { date: d, bankNet: 0, bankBalance: null, treasuryNet: 0, treasuryBalance: 0, openEntries: 0, openEntriesNet: 0, openTreasuryNet: 0 };
            byDay.set(d, r);
          }
          return r;
        };
        for (const e of (acctEntries ?? []) as any[]) {
          const signed = (e.direction === "saida" ? -1 : 1) * Number(e.amount);
          const r = dayRow(e.entry_date);
          r.bankNet += signed;
          // ordenado por created_at: o último saldo informado do dia é o saldo de fechamento
          if (e.bank_balance !== null && e.bank_balance !== undefined) r.bankBalance = Number(e.bank_balance);
          if (e.reconciliation_status === "pendente") {
            r.openEntries += 1;
            r.openEntriesNet += signed;
          }
        }
        for (const [d, v] of Object.entries(daily)) dayRow(d).treasuryNet += v.inflow - v.outflow;
        // lançamentos baixados no Treasury nesta conta e ainda sem linha do extrato
        for (const c of paymentCandidates) if (c.accountId === bankAccountId && c.date >= minDate && c.date <= maxDate) dayRow(c.date).openTreasuryNet -= c.amount;
        for (const c of revenueCandidates) if (c.accountId === bankAccountId && c.date >= minDate && c.date <= maxDate) dayRow(c.date).openTreasuryNet += c.amount;

        let running = opening;
        dailyRows = Array.from(byDay.values())
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((r) => {
            running += r.treasuryNet;
            return {
              ...r,
              bankNet: Math.round(r.bankNet * 100) / 100,
              treasuryNet: Math.round(r.treasuryNet * 100) / 100,
              openEntriesNet: Math.round(r.openEntriesNet * 100) / 100,
              openTreasuryNet: Math.round(r.openTreasuryNet * 100) / 100,
              treasuryBalance: Math.round(running * 100) / 100,
            };
          });
        const acc: any = openImport?.bank_accounts;
        dailyLabel = acc?.nickname ?? acc?.bank_name ?? "Conta";
        dailyPeriod = `${fmtDate(minDate)} a ${fmtDate(maxDate)}`;
      }

      // Montar mapa de conciliados
      for (const e of reconciledData ?? []) {
        const recs = (e.reconciliations as any[]) ?? [];
        // linha conciliada com um grupo de receitas (Central Piloto): mostra a soma, não só a primeira
        if (recs.length > 1 && recs.every((x: any) => x.entity_type === "revenue" && x.revenues)) {
          const soma = Math.round(recs.reduce((s: number, x: any) => s + Number(x.revenues.realized_amount), 0) * 100) / 100;
          reconciledMap[e.id] = {
            key: `grupo:${e.id}`,
            label: `${recs.length} receitas da Central Piloto`,
            amount: soma,
            date: recs[0].revenues.realized_date,
            category: Array.from(new Set(recs.map((x: any) => x.revenues.categories?.name).filter(Boolean))).join(" + ") || null,
          };
          continue;
        }
        const rec = recs[0];
        if (!rec) continue;
        if (rec.entity_type === "payment" && rec.payments) {
          reconciledMap[e.id] = { key: `payment:${rec.entity_id}`, label: rec.payments.description, amount: Number(rec.payments.gross_amount), date: rec.payments.effective_payment_date, category: catLabel(rec.payments.categories?.name, rec.payments.cost_centers?.name) };
        } else if (rec.entity_type === "revenue" && rec.revenues) {
          reconciledMap[e.id] = { key: `revenue:${rec.entity_id}`, label: rec.revenues.description, amount: Number(rec.revenues.realized_amount), date: rec.revenues.realized_date, category: rec.revenues.categories?.name ?? null };
        } else if (rec.entity_type === "investment_application" && rec.investments) {
          reconciledMap[e.id] = { key: `investment_application:${rec.entity_id}`, label: `Aplicação: ${rec.investments.product} — ${rec.investments.institution}`, amount: Number(rec.investments.applied_amount), date: rec.investments.applied_date, category: "Investimentos" };
        } else if (rec.entity_type === "investment_redemption" && rec.investments) {
          reconciledMap[e.id] = { key: `investment_redemption:${rec.entity_id}`, label: `Resgate: ${rec.investments.product} — ${rec.investments.institution}`, amount: Number(rec.investments.redeemed_amount), date: rec.investments.redeemed_date, category: "Investimentos" };
        } else if (rec.entity_type === "transfer" && rec.transfers) {
          const t = rec.transfers;
          const label = `${TRANSFER_LABELS[t.tipo] ?? t.tipo}${t.counterpart_name ? ` — ${t.counterpart_name}` : t.description ? ` — ${t.description}` : ""}`;
          reconciledMap[e.id] = { key: `transfer:${rec.entity_id}`, label, amount: Number(t.amount), date: t.transfer_date, category: "Transferência entre contas" };
        }
      }
    }
  }

  // Visão do workspace (só apresentação): situação e busca. Não altera linhas nem regras de match.
  const vis = searchParams.vis === "conciliadas" || searchParams.vis === "pendentes" ? searchParams.vis : "todas";
  const buscaConc = (searchParams.q ?? "").trim().slice(0, 80);
  const buscaNorm = buscaConc.toLowerCase();
  const buscaDigitos = /^[\d.,]+$/.test(buscaConc) ? buscaConc.replace(/\D/g, "") : "";
  const casaBusca = (e: any) =>
    !buscaNorm ||
    String(e.bank_description ?? "").toLowerCase().includes(buscaNorm) ||
    (!!buscaDigitos && Number(e.amount).toFixed(2).replace(".", "").includes(buscaDigitos));
  const entriesVis = vis === "conciliadas" ? [] : entries.filter(casaBusca);
  const reconciledVis = vis === "pendentes" ? [] : reconciledEntries.filter(casaBusca);
  const somaDir = (l: any[], dir: string) => l.filter((e) => e.direction === dir).reduce((s, e) => s + Number(e.amount), 0);
  const pendEntrada = somaDir(entries, "entrada");
  const pendSaida = somaDir(entries, "saida");
  const baseWs = openImportId ? `/conciliacao?open=${openImportId}` : `/conciliacao?conta=${contaAbertaId}`;
  const hrefWs = (v: string) => `${baseWs}&vis=${v}${buscaConc ? `&q=${encodeURIComponent(buscaConc)}` : ""}`;
  const brlWs = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const workspace = (
                  <div>
                    <DailyBalancePanel rows={dailyRows} accountLabel={dailyLabel} periodLabel={dailyPeriod} />
                    <AutoMatchPanel proposals={proposals} />
                    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-ps-navy/5">
                      <nav aria-label="Situação das linhas" className="flex gap-1 rounded-ps-sm border border-ps-navy/10 bg-white p-1">
                        {([["pendentes", `Pendentes (${entries.length})`], ["conciliadas", `Conciliadas (${reconciledEntries.length})`], ["todas", "Todas"]] as const).map(([v, r]) => (
                          <Link key={v} href={hrefWs(v)} aria-current={vis === v ? "page" : undefined} className={`px-3 py-1.5 rounded-ps-sm text-sm ${vis === v ? "bg-ps-navy text-white" : "text-ps-muted hover:text-ps-ink"}`}>{r}</Link>
                        ))}
                      </nav>
                      <form action="/conciliacao" className="flex items-center gap-2">
                        {openImportId ? <input type="hidden" name="open" value={openImportId} /> : <input type="hidden" name="conta" value={contaAbertaId ?? ""} />}
                        <input type="hidden" name="vis" value={vis} />
                        <input type="search" name="q" defaultValue={buscaConc} placeholder="Buscar descrição ou valor" aria-label="Buscar na descrição do banco ou pelo valor" className="rounded-ps-sm border border-ps-navy/15 px-3 py-1.5 text-sm bg-white w-56" />
                        <button type="submit" className="rounded-ps-sm border border-ps-navy/15 px-3 py-1.5 text-sm hover:bg-ps-bg-2">Buscar</button>
                        {buscaConc && <Link href={`${baseWs}&vis=${vis}`} className="text-sm text-ps-muted hover:text-ps-ink">Limpar</Link>}
                      </form>
                    </div>
                    {entries.length > 0 && (
                      <p className="px-4 py-2 text-xs text-ps-muted border-b border-ps-navy/5">
                        Pendências deste escopo: <strong className="tabular-nums text-ps-ink">{brlWs(pendEntrada)}</strong> em entradas e <strong className="tabular-nums text-ps-ink">{brlWs(pendSaida)}</strong> em saídas. {proposals.length > 0 ? `${proposals.length} sugestão(ões) automática(s) acima aguardam a sua confirmação.` : "Sem sugestões automáticas no momento."}
                      </p>
                    )}
                    <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide">
                        <tr>
                          <th className="text-left px-4 py-3">Data</th>
                          <th className="text-left px-4 py-3">Descrição do banco</th>
                          <th className="text-left px-4 py-3">Valor</th>
                          <th className="text-left px-4 py-3">Corresponder a</th>
                          <th className="text-left px-4 py-3">Categoria</th>
                          <th className="text-left px-4 py-3">Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {entriesVis.map((entry: any) => (
                          <ReconcileRow
                            key={entry.id}
                            entry={entry}
                            manual={valorRepetido.has(entry.id)}
                            candidates={
                              entry.direction === "entrada"
                                ? [...revenueCandidates, ...investmentRedemptionCandidates, ...transferInflowCandidates]
                                : [...paymentCandidates, ...investmentApplicationCandidates, ...transferOutflowCandidates]
                            }
                          />
                        ))}
                        {reconciledVis.map((entry: any) => (
                          <ReconcileRow
                            key={entry.id}
                            entry={entry}
                            candidates={[]}
                            reconciled={reconciledMap[entry.id] ?? null}
                          />
                        ))}
                        {entriesVis.length === 0 && reconciledVis.length === 0 && (
                          <tr>
                            <td colSpan={6} className="px-4 py-8 text-center text-ps-muted">
                              {entries.length === 0 && reconciledEntries.length === 0
                                ? "Nenhuma entrada encontrada neste extrato."
                                : buscaConc
                                  ? "Nenhuma linha encontrada para esta busca."
                                  : vis === "pendentes"
                                    ? "Nenhuma linha pendente neste escopo."
                                    : "Nenhuma linha conciliada neste escopo."}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                    </div>
                  </div>
  );

  return (
    <div>
      <PageHeader
        title="Conciliação"
        subtitle="Concilie extratos bancários com pagamentos e receitas"
        actions={
          <div className="flex gap-2">
            <ExportReconciliationButton bankAccountId={openImport?.bank_account_id} />
            <ExportDeParaButton bankAccountId={openImport?.bank_account_id} />
            <Link
              href="/conciliacao/intercompany"
              className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors"
            >
              Vínculos entre empresas
            </Link>
            <Link
              href="/conciliacao/importar"
              className="bg-ps-navy text-white text-sm font-medium rounded-full px-4 py-2 hover:bg-ps-navy-700 transition-colors"
            >
              + Importar extrato
            </Link>
          </div>
        }
      />

      {/* Stats strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-4">
          <p className="text-xs text-ps-muted uppercase tracking-wide mb-1">Extratos importados</p>
          <p className="text-2xl font-semibold tabular-nums">{totalImports}</p>
        </div>
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-4">
          <p className="text-xs text-ps-muted uppercase tracking-wide mb-1">Entradas pendentes</p>
          <p className={`text-2xl font-semibold tabular-nums ${globalPendente > 0 ? "text-amber-600" : "text-ps-green"}`}>
            {globalPendente}
          </p>
        </div>
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-4">
          <p className="text-xs text-ps-muted uppercase tracking-wide mb-1">Taxa de conciliação</p>
          <div className="flex items-end gap-2">
            <p className={`text-2xl font-semibold tabular-nums ${globalPct === 100 ? "text-ps-green" : "text-ps-ink"}`}>
              {globalPct}%
            </p>
            <span className="text-xs text-ps-muted mb-1">{globalConciliado}/{globalTotal} entradas</span>
          </div>
          <div className="mt-2 h-1.5 bg-ps-bg-2 rounded-full overflow-hidden">
            <div className="h-full bg-ps-green rounded-full transition-all" style={{ width: `${globalPct}%` }} />
          </div>
          <p className={`mt-2 text-xs ${diasDefasagem !== null && diasDefasagem > 3 ? "text-amber-700" : "text-ps-muted"}`}>
            {coberturaAte
              ? `Extrato importado até ${fmtDate(coberturaAte)}${diasDefasagem && diasDefasagem > 0 ? ` · ${diasDefasagem} dia(s) sem atualização` : ""}. Datas posteriores não entram na taxa.`
              : "Sem extrato importado: taxa indisponível."}
          </p>
        </div>
      </div>

      {totalImports > 0 && (
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 mb-4">
          <div className="px-4 py-3 border-b border-ps-navy/5">
            <h3 className="text-sm font-semibold text-ps-ink">Extrato contínuo por conta</h3>
            <p className="text-xs text-ps-muted">Reúne os lançamentos de todos os arquivos da conta, a partir de {fmtDate(DATA_CORTE)}. Não importa em qual arquivo cada linha veio.</p>
          </div>
          <div className="flex flex-wrap gap-2 p-4">
            {Array.from(new Map((imports ?? []).map((i: any) => [i.bank_account_id, i.bank_accounts])).entries()).map(([id, acc]: any) => (
              <Link
                key={id}
                href={contaAbertaId === id ? "/conciliacao" : `/conciliacao?conta=${id}`}
                className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${contaAbertaId === id ? "bg-ps-navy text-white" : "bg-ps-navy/5 text-ps-navy hover:bg-ps-navy/10"}`}
              >
                {companyLabel(acc?.companies)} — {acc?.nickname ?? acc?.bank_name ?? "Conta"}
              </Link>
            ))}
          </div>
          {contaAbertaId && <div className="border-t border-ps-navy/5">{workspace}</div>}
        </div>
      )}

      {totalImports === 0 ? (
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-10 text-center">
          <p className="text-ps-muted mb-3">Nenhum extrato importado ainda.</p>
          <Link href="/conciliacao/importar" className="text-sm text-ps-navy underline">
            Importar primeiro extrato
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {(imports ?? []).map((imp: any) => {
            const acc = imp.bank_accounts as any;
            const company = companyLabel(acc?.companies);
            const nickname = acc?.nickname ?? acc?.bank_name ?? "Conta";
            const bankName = acc?.bank_name ?? "";
            const dot = bankDot(bankName);
            const counts = countsByImport[imp.id] ?? { total: 0, conciliado: 0, pendente: 0, ignorado: 0 };
            const done = counts.conciliado + counts.ignorado;
            const pct = counts.total > 0 ? Math.round((done / counts.total) * 100) : 0;
            const isOpen = openImportId === imp.id;

            return (
              <div key={imp.id} className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-hidden">
                {/* Session card header */}
                <div className={`flex items-center gap-3 px-4 py-3 ${isOpen ? "border-b border-ps-navy/5" : ""}`}>
                  <div className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${dot}`} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm text-ps-ink">{company} — {nickname}</span>
                      <span className="text-xs text-ps-muted">{imp.file_name}</span>
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <span className="text-xs text-ps-muted">Importado em {fmtDate(imp.created_at.slice(0, 10))}</span>
                      <span className="text-xs text-ps-muted">{counts.total} lançamentos</span>
                      {counts.pendente > 0 && (
                        <span className="text-xs font-medium text-amber-600">{counts.pendente} pendentes</span>
                      )}
                      {counts.pendente === 0 && counts.total > 0 && (
                        <span className="text-xs font-medium text-ps-green">✓ Concluído</span>
                      )}
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="hidden sm:flex items-center gap-2 flex-shrink-0 w-32">
                    <div className="flex-1 h-1.5 bg-ps-bg-2 rounded-full overflow-hidden">
                      <div className="h-full bg-ps-green rounded-full transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-xs tabular-nums text-ps-muted w-8 text-right">{pct}%</span>
                  </div>

                  <div className="flex items-center gap-1 flex-shrink-0">
                    <SessionDeleteButton importId={imp.id} />
                    <Link
                      href={isOpen ? "/conciliacao" : `/conciliacao?open=${imp.id}`}
                      className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                        isOpen
                          ? "bg-ps-bg-2 text-ps-muted hover:bg-ps-bg-2"
                          : "bg-ps-navy/5 text-ps-navy hover:bg-ps-navy/10"
                      }`}
                    >
                      {isOpen ? "Fechar" : "Conciliar"}
                    </Link>
                  </div>
                </div>

                {isOpen && workspace}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
