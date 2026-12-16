"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { StatementRow } from "@/lib/parsing/bankStatement";

type Existente = { entry_date: string; bank_description: string; amount: number; direction: string; external_id: string | null };

/** Lançamentos já importados da conta no intervalo (paginado: o PostgREST corta em 1000 linhas). */
async function buscarExistentes(supabase: ReturnType<typeof createClient>, bankAccountId: string, de: string, ate: string): Promise<Existente[]> {
  const out: Existente[] = [];
  for (let o = 0; ; o += 1000) {
    const { data } = await supabase
      .from("bank_statement_entries")
      .select("entry_date, bank_description, amount, direction, external_id")
      .eq("bank_account_id", bankAccountId)
      .gte("entry_date", de)
      .lte("entry_date", ate)
      .order("entry_date")
      .order("created_at")
      .range(o, o + 999);
    out.push(...((data ?? []) as Existente[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/**
 * Separa o que é novo do que já foi importado. Com identificador do banco (FITID do OFX, ID da transação), a
 * comparação é exata. Sem ele, conta as ocorrências: duas operações idênticas no mesmo dia são DUAS operações;
 * só é duplicata a ocorrência que já existe no banco de dados (reenviar o mesmo arquivo não duplica nada, e
 * arquivos que se sobrepõem também não).
 */
function classificar(rows: StatementRow[], existentes: Existente[]) {
  const ids = new Set(existentes.map((e) => e.external_id).filter((x): x is string => !!x));
  const chave = (d: string, desc: string, valor: number, dir: string) => `${d}|${desc}|${Math.abs(valor)}|${dir}`;
  const jaTem = new Map<string, number>();
  for (const e of existentes) {
    if (e.external_id) continue;
    const k = chave(e.entry_date, e.bank_description, Number(e.amount), e.direction);
    jaTem.set(k, (jaTem.get(k) ?? 0) + 1);
  }
  const vistosNoArquivo = new Map<string, number>();
  const idsNoArquivo = new Set<string>();
  const novas: StatementRow[] = [];
  let duplicadas = 0;
  for (const row of rows) {
    const direction = row.amount >= 0 ? "entrada" : "saida";
    if (row.externalId) {
      if (ids.has(row.externalId) || idsNoArquivo.has(row.externalId)) { duplicadas++; continue; }
      idsNoArquivo.add(row.externalId);
      novas.push(row);
      continue;
    }
    const k = chave(row.date, row.description, row.amount, direction);
    const n = (vistosNoArquivo.get(k) ?? 0) + 1;
    vistosNoArquivo.set(k, n);
    if (n <= (jaTem.get(k) ?? 0)) { duplicadas++; continue; }
    novas.push(row);
  }
  return { novas, duplicadas };
}

export type PreviaExtrato = {
  total: number;
  novas: number;
  duplicadas: number;
  periodo: { de: string; ate: string };
  entradas: number;
  saidas: number;
  /** avisos de continuidade com o que já foi importado nesta conta */
  alertas: string[];
};

/** Prévia: não grava nada. Diz o que é novo, o que já existe, o período e se há lacuna em relação ao extrato já importado. */
export async function previaExtrato(rows: StatementRow[], bankAccountId: string): Promise<{ error: string | null; previa?: PreviaExtrato }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado." };
  if (!bankAccountId) return { error: "Selecione a conta." };
  if (rows.length === 0) return { error: "Arquivo sem linhas." };

  const datas = rows.map((r) => r.date).sort();
  const de = datas[0];
  const ate = datas[datas.length - 1];
  const existentes = await buscarExistentes(supabase, bankAccountId, de, ate);
  const { novas, duplicadas } = classificar(rows, existentes);

  const alertas: string[] = [];
  // continuidade: o arquivo começa depois do último dia já importado?
  const { data: ultimo } = await supabase
    .from("bank_statement_entries")
    .select("entry_date, bank_balance")
    .eq("bank_account_id", bankAccountId)
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const dataBR = (iso: string) => iso.split("-").reverse().join("/");
  if (!ultimo) {
    alertas.push("Primeiro extrato desta conta: não há importação anterior para comparar.");
  } else if (de > ultimo.entry_date) {
    const dias = Math.round((Date.parse(de) - Date.parse(ultimo.entry_date)) / 86400000);
    // fim de semana e feriado não têm movimento: só avisa quando passa de 4 dias corridos
    if (dias > 4) alertas.push(`Possível lacuna: o último lançamento importado é de ${dataBR(ultimo.entry_date)} e este arquivo começa em ${dataBR(de)} (${dias} dias). Confira se falta um extrato no meio.`);
    // saldo: o saldo inicial do arquivo tem que ser o último saldo conhecido
    const primeira = rows.find((r) => r.date === de && r.balance !== null);
    if (primeira && primeira.balance !== null && ultimo.bank_balance !== null) {
      const saldoInicial = Math.round((primeira.balance - primeira.amount) * 100) / 100;
      const anterior = Number(ultimo.bank_balance);
      if (Math.abs(saldoInicial - anterior) > 0.01) {
        alertas.push(`O saldo de abertura deste arquivo (${saldoInicial.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}) não bate com o último saldo importado (${anterior.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}): podem faltar movimentos entre os dois arquivos.`);
      }
    }
  } else if (duplicadas === 0 && novas.length === rows.length && de < ultimo.entry_date) {
    alertas.push("Este arquivo cobre datas anteriores ao que já foi importado e não repete nenhuma linha. Confira se é a conta certa.");
  }

  return {
    error: null,
    previa: {
      total: rows.length,
      novas: novas.length,
      duplicadas,
      periodo: { de, ate },
      entradas: Math.round(rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0) * 100) / 100,
      saidas: Math.round(rows.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0) * 100) / 100,
      alertas,
    },
  };
}

export async function importBankStatement(
  rows: StatementRow[],
  companyId: string,
  bankAccountId: string,
  fileName: string
) {
  if (!companyId || !bankAccountId) return { error: "Selecione empresa e conta." };
  if (rows.length === 0) return { error: "Arquivo sem linhas." };

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const datas = rows.map((r) => r.date).sort();
  const existentes = await buscarExistentes(supabase, bankAccountId, datas[0], datas[datas.length - 1]);
  const { novas } = classificar(rows, existentes);

  const { data: importRecord, error: importError } = await supabase
    .from("bank_statement_imports")
    .insert({
      company_id: companyId,
      bank_account_id: bankAccountId,
      file_name: fileName,
      period_start: datas[0],
      period_end: datas[datas.length - 1],
      total_rows: rows.length,
      user_id: user?.id,
    })
    .select("id")
    .single();

  if (importError || !importRecord) return { error: importError?.message ?? "Falha ao criar importação" };

  // em lotes: uma requisição por 200 linhas (e não uma por linha)
  let imported = 0;
  const base = Date.now();
  for (let i = 0; i < novas.length; i += 200) {
    // created_at incremental: a ordem do arquivo define qual é o último saldo do dia (um INSERT em lote teria o mesmo horário em todas as linhas)
    const lote = novas.slice(i, i + 200).map((row, j) => ({
      created_at: new Date(base + i + j).toISOString(),
      import_id: importRecord.id,
      bank_account_id: bankAccountId,
      entry_date: row.date,
      bank_description: row.description,
      amount: Math.abs(row.amount),
      direction: row.amount >= 0 ? "entrada" : "saida",
      bank_balance: row.balance,
      external_id: row.externalId ?? null,
    }));
    const { error } = await supabase.from("bank_statement_entries").insert(lote);
    if (error) return { error: `Falha ao gravar o lote a partir da linha ${i + 1}: ${error.message}. Linhas já gravadas: ${imported}.`, imported, total: rows.length };
    imported += lote.length;
  }

  await supabase.from("bank_statement_imports").update({ imported_rows: imported }).eq("id", importRecord.id);

  revalidatePath("/conciliacao");
  return { error: null, imported, total: rows.length };
}

export async function deleteStatementImport(importId: string) {
  const supabase = createClient();

  // Buscar todas as entradas deste import
  const { data: entries } = await supabase
    .from("bank_statement_entries")
    .select("id")
    .eq("import_id", importId);

  const entryIds = (entries ?? []).map((e: any) => e.id);

  if (entryIds.length > 0) {
    // Buscar reconciliações vinculadas a essas entradas
    const { data: reconciliations } = await supabase
      .from("reconciliations")
      .select("entity_type, entity_id")
      .in("bank_statement_entry_id", entryIds);

    // Reverter reconciliation_status nos pagamentos/receitas vinculados
    for (const rec of reconciliations ?? []) {
      const table = rec.entity_type === "payment" ? "payments" : "revenues";
      await supabase
        .from(table)
        .update({ reconciliation_status: "pendente" })
        .eq("id", rec.entity_id);
    }

    // Excluir os registros de reconciliação
    await supabase.from("reconciliations").delete().in("bank_statement_entry_id", entryIds);

    // Excluir as entradas do extrato
    await supabase.from("bank_statement_entries").delete().in("id", entryIds);
  }

  const { error } = await supabase.from("bank_statement_imports").delete().eq("id", importId);
  if (error) return { error: error.message };

  revalidatePath("/conciliacao");
  revalidatePath("/conciliacao/importar");
  return { error: null };
}
