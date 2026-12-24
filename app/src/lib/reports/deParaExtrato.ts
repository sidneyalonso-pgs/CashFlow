// De-Para contábil montado a partir do extrato: uma linha por movimento do banco, com o que o Treasury sabe dele.
import { todasLinhas } from "@/lib/supabase/paginar";
import { getAccountBalanceAsOf } from "@/lib/calculations/accountBalance";

export const CABECALHO_DE_PARA = ["Data", "Histórico do banco", "Favorecido / Pagador", "Valor", "Saldo", "Descrição", "Classificação"];

const dataBR = (iso: string) => iso.split("-").reverse().join("/");
const juntar = (itens: (string | null | undefined)[]) => Array.from(new Set(itens.filter(Boolean) as string[])).join(" + ");

async function porIds(supabase: any, tabela: string, colunas: string, ids: string[]) {
  const mapa = new Map<string, any>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from(tabela).select(colunas).in("id", ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const r of data ?? []) mapa.set(r.id, r);
  }
  return mapa;
}

/** Linhas da planilha: saldo anterior na primeira, depois os movimentos com o saldo corrido. */
export async function montaDeParaExtrato(supabase: any, bankAccountId: string): Promise<(string | number)[][]> {
  const { data: conta, error: erroConta } = await supabase.from("bank_accounts").select("company_id").eq("id", bankAccountId).single();
  if (erroConta) throw new Error(erroConta.message);
  const { data, error } = await todasLinhas(
    supabase
      .from("bank_statement_entries")
      .select("id, entry_date, bank_description, amount, direction, bank_balance, created_at, reconciliations(entity_type, entity_id)")
      .eq("bank_account_id", bankAccountId)
      .order("entry_date")
      .order("created_at")
      .order("id")
  );
  if (error) throw new Error((error as any).message);
  // ordem cronológica garantida aqui: o saldo corrido depende dela
  const chave = (l: any) => `${l.entry_date} ${l.created_at} ${l.id}`;
  const linhas = ((data ?? []) as any[]).sort((a, b) => chave(a).localeCompare(chave(b)));
  if (linhas.length === 0) return [CABECALHO_DE_PARA];

  const ids = (tipo: string) =>
    Array.from(new Set(linhas.flatMap((l) => (l.reconciliations ?? []).filter((r: any) => r.entity_type === tipo).map((r: any) => r.entity_id)))) as string[];
  const [pagamentos, receitas, transferencias] = await Promise.all([
    porIds(supabase, "payments", "id, description, suppliers(legal_name), categories(name)", ids("payment")),
    porIds(supabase, "revenues", "id, description, categories(name)", ids("revenue")),
    porIds(supabase, "transfers", "id, description, counterpart_name", ids("transfer")),
  ]);

  const detalhe = (rec: any): [string?, string?, string?] => {
    if (rec.entity_type === "payment") {
      const p = pagamentos.get(rec.entity_id);
      return [p?.suppliers?.legal_name ?? p?.description, p?.description, p?.categories?.name];
    }
    if (rec.entity_type === "revenue") {
      const r = receitas.get(rec.entity_id);
      return [r?.description, r?.categories?.name ?? r?.description, r?.categories?.name];
    }
    if (rec.entity_type === "transfer") {
      const t = transferencias.get(rec.entity_id);
      return [t?.counterpart_name ?? t?.description, t?.description, "Transferências entre contas"];
    }
    const nome = rec.entity_type === "investment_application" ? "Aplicação" : "Resgate";
    return [nome, nome, "Investimentos"];
  };

  // saldo do Treasury na véspera do primeiro movimento do extrato
  const vespera = new Date(Date.parse(linhas[0].entry_date) - 86_400_000).toISOString().slice(0, 10);
  let saldo = Math.round((await getAccountBalanceAsOf(supabase, bankAccountId, (conta as any).company_id, vespera)) * 100);
  const saida: (string | number)[][] = [CABECALHO_DE_PARA, ["", "SALDO INICIAL", "", "", saldo / 100, "", ""]];
  for (const l of linhas) {
    const valor = Math.round(Number(l.amount) * 100) * (l.direction === "entrada" ? 1 : -1);
    saldo += valor;
    const d = (l.reconciliations ?? []).map(detalhe);
    saida.push([
      dataBR(l.entry_date),
      l.bank_description ?? "",
      juntar(d.map((x: any) => x[0])),
      valor / 100,
      saldo / 100,
      juntar(d.map((x: any) => x[1])),
      juntar(d.map((x: any) => x[2])),
    ]);
  }
  saida.push(["", "SALDO FINAL", "", "", saldo / 100, "", ""]);
  return saida;
}
