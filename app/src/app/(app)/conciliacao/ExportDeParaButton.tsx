"use client";

import { useState } from "react";
import XLSX from "xlsx-js-style";
import { createClient } from "@/lib/supabase/client";
import { montaDeParaExtrato } from "@/lib/reports/deParaExtrato";
import { planilhaDePara } from "@/lib/reports/planilhaDePara";

export function ExportDeParaButton({ bankAccountId }: { bankAccountId?: string }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    if (!bankAccountId) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const linhas = await montaDeParaExtrato(supabase, bankAccountId);
      const { data: conta } = await supabase.from("bank_accounts").select("nickname, bank_name").eq("id", bankAccountId).single();

      const nome = ((conta as any)?.nickname ?? (conta as any)?.bank_name ?? "conta").replace(/\s+/g, "_");
      XLSX.writeFile(planilhaDePara(linhas), `De_Para_${nome}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (e: any) {
      setError(e.message);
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
        {loading ? "Gerando..." : "Exportar De-Para Contábil (Excel)"}
      </button>
      {error && <span className="text-xs text-amber-700">{error}</span>}
    </div>
  );
}
