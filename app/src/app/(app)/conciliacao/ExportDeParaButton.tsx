"use client";

import { csvBlob } from "@/lib/csv";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { todasLinhas, lerPorIds } from "@/lib/supabase/paginar";

type ChartAccountRef = { codigo: string; descricao: string } | null;

export function ExportDeParaButton({ bankAccountId }: { bankAccountId?: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    if (!bankAccountId) return;
    setLoading(true);
    setError(null);
    const supabase = createClient();

    const { data: bankAccount } = await supabase
      .from("bank_accounts")
      .select("nickname, bank_name, chart_of_accounts(codigo, descricao), companies(codigo_contabil)")
      .eq("id", bankAccountId)
      .single();

    if (!bankAccount) {
      setError("Conta bancária não encontrada.");
      setLoading(false);
      return;
    }

    const bankChartAccount: ChartAccountRef = (bankAccount as any).chart_of_accounts ?? null;
    const lote: string = (bankAccount as any).companies?.codigo_contabil ?? "";

    // reconciliations.entity_id é polimórfico (não tem FK pra payments/revenues), então o
    // PostgREST não consegue montar esse join sozinho — busca à parte, igual o
    // ExportReconciliationButton já faz.
    const { data: entries, error: fetchError } = await todasLinhas(supabase
      .from("bank_statement_entries")
      .select("id, entry_date, bank_description, amount, direction, bank_balance, reconciliations(entity_type, entity_id)")
      .eq("bank_account_id", bankAccountId)
      .eq("reconciliation_status", "conciliado_manualmente")
      .order("entry_date"));

    if (fetchError) {
      setError(fetchError.message);
      setLoading(false);
      return;
    }

    const rows = (entries ?? []) as any[];
    const paymentIds = rows.flatMap((e) => (e.reconciliations ?? []).filter((r: any) => r.entity_type === "payment").map((r: any) => r.entity_id));
    const revenueIds = rows.flatMap((e) => (e.reconciliations ?? []).filter((r: any) => r.entity_type === "revenue").map((r: any) => r.entity_id));

    const [{ data: payments }, { data: revenues }] = await Promise.all([
      paymentIds.length
        ? lerPorIds((ids) => supabase.from("payments").select("id, description, document_number, chart_of_accounts(codigo, descricao)").in("id", ids), paymentIds)
        : Promise.resolve({ data: [] as any[] }),
      revenueIds.length
        ? lerPorIds((ids) => supabase.from("revenues").select("id, description, chart_of_accounts(codigo, descricao)").in("id", ids), revenueIds)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    const paymentById = new Map((payments ?? []).map((p: any) => [p.id, p]));
    const revenueById = new Map((revenues ?? []).map((r: any) => [r.id, r]));

    // mesma organização de colunas do modelo da contabilidade: Data, Histórico (bruto do banco),
    // Valor, Saldo, Operação, Lote, Débito, D. Débito, Crédito, D. Crédito, e por fim o Histórico
    // formatado ("VALOR REF. ...") — o modelo original tem os dois, um bruto (coluna B) e um
    // contábil (coluna O), não é pra substituir um pelo outro.
    const header = [
      "Data",
      "Histórico",
      "Valor",
      "Saldo",
      "Operação",
      "Lote",
      "Débito",
      "D. Débito",
      "Crédito",
      "D. Crédito",
      "Histórico (contábil)",
    ];
    const csvLines = [header.join(";")];
    let skipped = 0;

    // saldo anterior ao primeiro lançamento conciliado do período, pra abrir o arquivo mostrando
    // de onde partiu o saldo (igual a linha "Saldo Anterior" do modelo da contabilidade)
    if (rows.length > 0) {
      const first = rows[0];
      const delta = first.direction === "entrada" ? Number(first.amount) : -Number(first.amount);
      const saldoAnterior = Number(first.bank_balance) - delta;
      csvLines.push(
        [formatDateBR(first.entry_date), "SALDO ANTERIOR", "", formatNumberBR(saldoAnterior), "", lote, "", "", "", "", ""]
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
          .join(";")
      );
    }

    for (const entry of rows) {
      const rec = (entry.reconciliations ?? [])[0];
      if (!rec || (rec.entity_type !== "payment" && rec.entity_type !== "revenue")) {
        // vínculos com aplicação/resgate/transferência não têm conta contábil mapeada ainda
        skipped++;
        continue;
      }

      const isPagamento = rec.entity_type === "payment";
      const operacao = isPagamento ? "PAGTO" : "RECBTO";
      const entidade = isPagamento ? paymentById.get(rec.entity_id) : revenueById.get(rec.entity_id);
      const contaEntidade: ChartAccountRef = entidade?.chart_of_accounts ?? null;
      // Saída (PAGTO): débito no banco, crédito na conta contábil (fornecedor/despesa).
      // Entrada (RECBTO): débito na conta contábil (categoria/receita), crédito no banco.
      const debito = isPagamento ? bankChartAccount : contaEntidade;
      const credito = isPagamento ? contaEntidade : bankChartAccount;

      const descricaoBase = entidade?.description || entry.bank_description || "";
      const nomeConta = contaEntidade?.descricao ?? "";
      const nf = isPagamento && entidade?.document_number ? ` NF ${String(entidade.document_number).trim()}` : "";
      const historicoContabil = `VALOR REF. ${operacao} ${descricaoBase}${nf}${nomeConta ? ` - ${nomeConta}` : ""}`.toUpperCase();

      csvLines.push(
        [
          formatDateBR(entry.entry_date),
          entry.bank_description ?? "",
          formatNumberBR(Math.abs(Number(entry.amount))),
          entry.bank_balance != null ? formatNumberBR(Number(entry.bank_balance)) : "",
          operacao,
          lote,
          debito?.codigo ?? "",
          debito?.descricao ?? "",
          credito?.codigo ?? "",
          credito?.descricao ?? "",
          historicoContabil,
        ]
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
          .join(";")
      );
    }

    const blob = csvBlob(csvLines.join("\r\n"));
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const acc = bankAccount as any;
    const contaLabel = (acc.nickname ?? acc.bank_name ?? "conta").replace(/\s+/g, "_");
    link.download = `De_Para_${contaLabel}_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);

    if (skipped > 0) {
      setError(`${skipped} lançamento(s) ignorado(s): vínculo com aplicação/resgate/transferência não tem conta contábil configurada.`);
    }
    setLoading(false);
  }

  if (!bankAccountId) return null;

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        onClick={handleExport}
        disabled={loading}
        className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors disabled:opacity-60"
      >
        {loading ? "Gerando..." : "Exportar De-Para Contábil (CSV)"}
      </button>
      {error && <span className="text-xs text-amber-700">{error}</span>}
    </div>
  );
}

function formatDateBR(iso: string) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatNumberBR(v: number) {
  return v.toFixed(2).replace(".", ",");
}
