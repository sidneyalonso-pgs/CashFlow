"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import * as XLSX from "xlsx";
import {
  parseBankStatementText,
  parseBankStatementMatrix,
  parseOfxStatement,
  type ParsedStatement,
  type StatementRow,
} from "@/lib/parsing/bankStatement";
import { formatBRL } from "@/lib/calculations/money";
import { importBankStatement, previaExtrato, type PreviaExtrato } from "./actions";

export function ImportStatementWizard({
  companies,
  bankAccounts,
}: {
  companies: Array<{ id: string; legal_name: string; trade_name: string | null }>;
  bankAccounts: Array<{ id: string; bank_name: string; nickname: string | null; company_id: string }>;
}) {
  const router = useRouter();
  const [companyId, setCompanyId] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [closing, setClosing] = useState<ParsedStatement["closing"]>(undefined);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ imported: number; total: number } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previa, setPrevia] = useState<PreviaExtrato | null>(null);

  // refaz a prévia (novas x já importadas, período, lacuna) quando há arquivo e conta escolhida
  useEffect(() => {
    setPrevia(null);
    if (!bankAccountId || rows.length === 0) return;
    let vivo = true;
    previaExtrato(rows, bankAccountId).then((r) => {
      if (!vivo) return;
      if (r.error) setError(r.error);
      else setPrevia(r.previa ?? null);
    });
    return () => {
      vivo = false;
    };
  }, [rows, bankAccountId]);

  const filteredAccounts = bankAccounts.filter((a) => !companyId || a.company_id === companyId);

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setResult(null);
    setFileName(file.name);

    const lowerName = file.name.toLowerCase();
    const isOfx = lowerName.endsWith(".ofx") || lowerName.endsWith(".qfx");

    let parsed: ParsedStatement;
    if (isOfx) {
      const text = await file.text();
      parsed = parseOfxStatement(text);
    } else if (lowerName.endsWith(".csv")) {
      // CSV de banco costuma vir em latin1; tenta UTF-8 e cai para latin1 se aparecer caractere inválido
      const buffer = await file.arrayBuffer();
      let text = new TextDecoder("utf-8").decode(buffer);
      if (text.includes("�")) text = new TextDecoder("windows-1252").decode(buffer);
      parsed = parseBankStatementText(text);
    } else {
      // Excel: usa a primeira aba em que o parser reconhece um cabeçalho com data e valor
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer);
      parsed = { rows: [], warnings: [] };
      for (const name of workbook.SheetNames) {
        const matrix = XLSX.utils.sheet_to_json<any[]>(workbook.Sheets[name], { header: 1, raw: true, defval: null });
        const attempt = parseBankStatementMatrix(matrix);
        if (attempt.rows.length > 0) {
          parsed = attempt;
          break;
        }
        parsed = attempt;
      }
    }

    if (parsed.rows.length === 0) {
      setError(
        isOfx
          ? "Não encontrei transações no arquivo OFX."
          : parsed.warnings[0] ?? "Não encontrei linhas de transação no arquivo. Confira se ele tem colunas de Data e Valor."
      );
      return;
    }
    setRows(parsed.rows);
    setWarnings(parsed.warnings);
    setClosing(parsed.closing);
  }

  async function handleConfirm() {
    if (!companyId || !bankAccountId) {
      setError("Selecione empresa e conta bancária.");
      return;
    }
    setIsSubmitting(true);
    const res = await importBankStatement(rows, companyId, bankAccountId, fileName);
    setIsSubmitting(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setResult({ imported: res.imported ?? 0, total: res.total ?? 0 });

    // segue para o extrato contínuo da conta (todos os arquivos juntos)
    router.push(`/conciliacao?conta=${bankAccountId}`);
  }

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5 space-y-4">
        <h3 className="font-semibold text-ps-ink">1. Selecione empresa, conta e arquivo</h3>
        <div className="grid grid-cols-2 gap-4">
          <select
            value={companyId}
            onChange={(e) => {
              setCompanyId(e.target.value);
              setBankAccountId("");
            }}
            className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
          >
            <option value="">Empresa...</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.trade_name || c.legal_name}
              </option>
            ))}
          </select>
          <select
            value={bankAccountId}
            onChange={(e) => setBankAccountId(e.target.value)}
            className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
          >
            <option value="">Conta...</option>
            {filteredAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nickname ?? a.bank_name}
              </option>
            ))}
          </select>
        </div>
        <p className="text-sm text-ps-muted">
          Aceita o extrato em <strong>OFX</strong> (recomendado — evita duplicidade automaticamente), CSV ou planilha
          Excel. No CSV/Excel o sistema reconhece as colunas pelo nome do cabeçalho (Data, Valor — com sinal ou com
          coluna de Crédito/Débito ou Direção —, Descrição/Histórico, Saldo e ID da transação), em qualquer ordem.
        </p>
        <input type="file" accept=".ofx,.qfx,.xlsx,.csv" onChange={handleFile} className="text-sm" />
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>

      {warnings.length > 0 && !result && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-ps p-4">
          <h4 className="text-sm font-semibold text-yellow-800 mb-2">
            Divergências de saldo encontradas ({warnings.length})
          </h4>
          <ul className="text-xs text-yellow-800 space-y-1 max-h-40 overflow-y-auto">
            {warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
          <p className="text-xs text-yellow-700 mt-2">
            Isso pode indicar uma linha faltando no extrato — a importação continua normalmente, mas vale conferir.
          </p>
        </div>
      )}

      {rows.length > 0 && !result && (
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5">
          {closing && (
            <p className="text-xs text-ps-muted mb-3">
              Saldo final informado pelo arquivo: <strong>{formatBRL(closing.balance)}</strong>
              {closing.date ? ` em ${closing.date.split("-").reverse().join("/")}` : ""}.
            </p>
          )}
          <h3 className="font-semibold text-ps-ink mb-3">
            2. Prévia ({rows.length} linha{rows.length === 1 ? "" : "s"})
          </h3>
          {!bankAccountId && <p className="text-xs text-amber-700 mb-3">Escolha a conta para ver o que é novo e o que já foi importado.</p>}
          {previa && (
            <div className="mb-4 rounded-ps-sm border border-ps-navy/10 bg-ps-bg-2/50 p-3 text-sm space-y-1">
              <p>
                Período do arquivo: <strong>{previa.periodo.de.split("-").reverse().join("/")}</strong> a{" "}
                <strong>{previa.periodo.ate.split("-").reverse().join("/")}</strong> · Entradas {formatBRL(previa.entradas)} · Saídas {formatBRL(previa.saidas)}
              </p>
              <p>
                <strong className="text-green-700">{previa.novas} novas</strong> · {previa.duplicadas} já importadas (serão ignoradas) · {previa.total} no arquivo
              </p>
              {previa.alertas.map((a, i) => (
                <p key={i} className="text-xs text-amber-800 bg-amber-50 rounded px-2 py-1">{a}</p>
              ))}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-ps-bg-2 text-ps-muted uppercase">
                <tr>
                  <th className="text-left px-2 py-2">Data</th>
                  <th className="text-left px-2 py-2">Descrição</th>
                  <th className="text-left px-2 py-2">Valor</th>
                  <th className="text-left px-2 py-2">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 10).map((row, i) => (
                  <tr key={i} className="border-t border-ps-navy/5">
                    <td className="px-2 py-2 whitespace-nowrap">{row.date}</td>
                    <td className="px-2 py-2">{row.description}</td>
                    <td className={`px-2 py-2 whitespace-nowrap ${row.amount < 0 ? "text-red-600" : "text-ps-green-700"}`}>
                      {formatBRL(row.amount)}
                    </td>
                    <td className="px-2 py-2 whitespace-nowrap">{row.balance !== null ? formatBRL(row.balance) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 10 && <p className="text-xs text-ps-muted mt-2">Mostrando 10 de {rows.length} linhas.</p>}

          <button
            onClick={handleConfirm}
            disabled={isSubmitting || (previa !== null && previa.novas === 0)}
            className="mt-4 bg-ps-green text-ps-navy-900 font-semibold rounded-full px-5 py-2 text-sm disabled:opacity-60"
          >
            {isSubmitting ? "Importando..." : previa ? (previa.novas === 0 ? "Nada novo para importar" : `Confirmar importação de ${previa.novas} linha(s) nova(s)`) : `Confirmar importação de ${rows.length} linha(s)`}
          </button>
        </div>
      )}

      {result && (
        <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-5">
          <p className="text-sm">
            <strong className="text-ps-green-700">{result.imported}</strong> de {result.total} linhas importadas.
          </p>
        </div>
      )}
    </div>
  );
}
