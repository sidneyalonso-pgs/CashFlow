"use client";

import { useState } from "react";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { montaDeParaExtrato } from "@/lib/reports/deParaExtrato";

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

      const aba = XLSX.utils.aoa_to_sheet(linhas);
      aba["!cols"] = [12, 55, 45, 18, 18, 45, 30].map((wch) => ({ wch }));
      for (let r = 1; r < linhas.length; r++) {
        for (const c of [3, 4]) {
          const celula = aba[XLSX.utils.encode_cell({ r, c })];
          if (celula && celula.t === "n") celula.z = "#,##0.00";
        }
      }
      const pasta = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(pasta, aba, "De-Para");
      const nome = ((conta as any)?.nickname ?? (conta as any)?.bank_name ?? "conta").replace(/\s+/g, "_");
      XLSX.writeFile(pasta, `De_Para_${nome}_${new Date().toISOString().slice(0, 10)}.xlsx`);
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
