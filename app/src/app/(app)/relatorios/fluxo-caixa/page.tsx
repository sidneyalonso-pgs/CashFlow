import { DATA_CORTE, desdeCorte } from "@/lib/corte";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { DataTable } from "@/components/DataTable";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";
import { formatBRL } from "@/lib/calculations/money";
import { carregaFluxoCaixa, type ResumoConta } from "@/lib/calculations/fluxoCaixaRelatorio";
import { companyLabel } from "@/lib/format";
import { ExportFluxoCaixaButton } from "./ExportFluxoCaixaButton";

const LIMITE_TELA = 500;

const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Hoje em Brasília (AAAA-MM-DD), independente do fuso do servidor. */
function hojeBrasilia() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
}

export default async function FluxoCaixaPage({
  searchParams,
}: {
  searchParams: { company_id?: string; bank_account_id?: string; from?: string; to?: string; visao?: string };
}) {
  const supabase = createClient();
  const hoje = hojeBrasilia();
  // Data de corte: nada anterior a ela é exibido
  const from = desdeCorte(searchParams.from && ISO.test(searchParams.from) ? searchParams.from : `${hoje.slice(0, 8)}01`);
  const to = searchParams.to && ISO.test(searchParams.to) ? searchParams.to : hoje;

  const [{ data: companies }, { data: contas }] = await Promise.all([
    supabase.from("companies").select("id, legal_name, trade_name").order("legal_name"),
    searchParams.company_id
      ? supabase.from("bank_accounts").select("id, nickname, bank_name").eq("company_id", searchParams.company_id).order("bank_name")
      : Promise.resolve({ data: [] as Array<{ id: string; nickname: string | null; bank_name: string }> }),
  ]);

  const empresa = (companies ?? []).find((c) => c.id === searchParams.company_id);
  // conta de outra empresa (empresa trocada no filtro) é ignorada
  const bankAccountId = (contas ?? []).some((c) => c.id === searchParams.bank_account_id) ? searchParams.bank_account_id : undefined;
  const periodoInvalido = from > to;
  // "ambos" = realizado + projetado (padrão); "realizado" = só o que já foi pago/recebido
  const visao: "ambos" | "realizado" = searchParams.visao === "realizado" ? "realizado" : "ambos";
  const ambos = visao === "ambos";

  const rel =
    empresa && !periodoInvalido
      ? await carregaFluxoCaixa(supabase, { companyId: empresa.id, bankAccountId, from, to, hoje })
      : null;

  const movs = rel ? (ambos ? rel.movimentos : rel.movimentos.filter((m) => m.status === "Realizado")) : [];
  const selectCls = "rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white";
  const contaNome = bankAccountId ? (contas ?? []).find((c) => c.id === bankAccountId) : null;

  return (
    <div>
      <PageHeader title="Fluxo de caixa" subtitle="Todos os movimentos, com saldo inicial e final do período" />

      <p className="mb-4 text-sm">
        <Link href="/relatorios" className="text-ps-muted hover:underline">
          ← Relatórios
        </Link>
      </p>

      <AutoSubmitForm className="flex flex-wrap items-end gap-3 mb-4" dateBlurSubmit={false}>
        <div>
          <label className="block text-xs text-ps-muted mb-1">Empresa</label>
          <select name="company_id" defaultValue={searchParams.company_id ?? ""} className={selectCls}>
            <option value="">Selecione a empresa</option>
            {(companies ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.trade_name || c.legal_name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-ps-muted mb-1">Conta</label>
          <select name="bank_account_id" defaultValue={bankAccountId ?? ""} className={selectCls}>
            <option value="">Todas as contas</option>
            {(contas ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.nickname ?? a.bank_name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-ps-muted mb-1">De</label>
          <input type="date" name="from" min={DATA_CORTE} defaultValue={from} className={selectCls} />
        </div>
        <div>
          <label className="block text-xs text-ps-muted mb-1">Até</label>
          <input type="date" name="to" min={DATA_CORTE} defaultValue={to} className={selectCls} />
        </div>
        <div>
          <label className="block text-xs text-ps-muted mb-1">Visão</label>
          <select name="visao" defaultValue={visao} className={selectCls}>
            <option value="ambos">Realizado + projetado</option>
            <option value="realizado">Só realizado</option>
          </select>
        </div>
        <button type="submit" className="bg-ps-navy text-white text-sm font-medium rounded-full px-4 py-2 hover:bg-ps-navy-700 transition-colors">
          Filtrar
        </button>
      </AutoSubmitForm>

      {!empresa && <p className="text-sm text-ps-muted">Escolha a empresa para ver o fluxo de caixa.</p>}
      {periodoInvalido && <p className="text-sm text-red-600">A data inicial não pode ser maior que a final.</p>}

      {rel && empresa && (
        <>
          <div className={`grid grid-cols-2 ${ambos ? "lg:grid-cols-5" : "lg:grid-cols-4"} gap-3 mb-4`}>
            {[
              {
                label: `Saldo inicial (${dataBR(from)})`,
                valor: rel.saldoInicial,
                cor: "",
                nota: ambos && rel.anteriorProj !== 0 ? `+ ${formatBRL(rel.anteriorProj)} em aberto de antes do período (projetado)` : "",
              },
              { label: "Entradas realizadas", valor: rel.entradas, cor: "text-ps-green-700", nota: "" },
              { label: "Saídas realizadas", valor: rel.saidas, cor: "text-red-600", nota: "" },
              { label: `Saldo final realizado (${dataBR(to)})`, valor: rel.saldoFinal, cor: "", nota: "" },
              ...(ambos
                ? [
                    {
                      label: `Saldo final projetado (${dataBR(to)})`,
                      valor: rel.saldoFinalProj,
                      cor: "",
                      nota: `a receber ${formatBRL(rel.entradasProj)} · a pagar ${formatBRL(rel.saidasProj)}`,
                    },
                  ]
                : []),
            ].map((c) => (
              <div key={c.label} className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-4">
                <p className="text-xs text-ps-muted mb-1">{c.label}</p>
                <p className={`text-xl font-semibold tabular-nums ${c.cor}`}>{formatBRL(c.valor)}</p>
                {c.nota && <p className="text-xs text-ps-muted mt-1">{c.nota}</p>}
              </div>
            ))}
          </div>

          <div className="flex items-center gap-3 mb-4">
            <ExportFluxoCaixaButton
              rel={rel}
              visao={visao}
              empresa={companyLabel(empresa)}
              conta={contaNome ? contaNome.nickname ?? contaNome.bank_name : "Todas as contas"}
              from={from}
              to={to}
            />
            <span className="text-xs text-ps-muted">
              Realizado: pagamentos pagos, receitas recebidas, investimentos e transferências, pela data em que ocorreram.
              {ambos && " Projetado: pagamentos a pagar (vencimento) e receitas a receber (data esperada, valor ponderado pela probabilidade)."}
            </span>
          </div>

          {rel.contas.length > 1 && (
            <div className="mb-4">
              <h3 className="text-sm font-semibold text-ps-ink mb-2">Por conta</h3>
              <DataTable
                rows={rel.contas}
                rowKey={(c) => c.id ?? "sem-conta"}
                columns={[
                  { header: "Conta", cell: (c) => <span className="font-medium">{c.conta}</span> },
                  { header: "Saldo inicial", cell: (c) => <span className="tabular-nums">{formatBRL(c.saldoInicial)}</span> },
                  { header: "Entradas", cell: (c) => <span className="tabular-nums text-ps-green-700">{formatBRL(c.entradas)}</span> },
                  { header: "Saídas", cell: (c) => <span className="tabular-nums text-red-600">{formatBRL(c.saidas)}</span> },
                  { header: "Saldo final", cell: (c) => <span className="tabular-nums font-medium">{formatBRL(c.saldoFinal)}</span> },
                  ...(ambos
                    ? [
                        { header: "A receber", cell: (c: ResumoConta) => <span className="tabular-nums text-ps-green-700">{formatBRL(c.entradasProj)}</span> },
                        { header: "A pagar", cell: (c: ResumoConta) => <span className="tabular-nums text-red-600">{formatBRL(c.saidasProj)}</span> },
                        { header: "Saldo projetado", cell: (c: ResumoConta) => <span className="tabular-nums font-medium">{formatBRL(c.saldoFinalProj)}</span> },
                      ]
                    : []),
                ]}
              />
            </div>
          )}

          <h3 className="text-sm font-semibold text-ps-ink mb-2">Movimentos ({movs.length})</h3>
          <DataTable
            rows={movs.slice(0, LIMITE_TELA).map((m, k) => ({ ...m, k }))}
            rowKey={(m) => `mov-${m.k}`}
            emptyMessage="Nenhum movimento no período."
            columns={[
              { header: "Data", cell: (m) => dataBR(m.data) },
              { header: "Conta", cell: (m) => m.conta },
              { header: "Tipo", cell: (m) => <span className="text-xs text-ps-muted">{m.tipo}</span> },
              {
                header: "Status",
                cell: (m) => (
                  <span
                    className={`text-xs font-medium ${m.status === "Atrasado" ? "text-red-600" : m.status === "Projetado" ? "text-amber-600" : "text-ps-green-700"}`}
                  >
                    {m.status}
                  </span>
                ),
              },
              { header: "Descrição", cell: (m) => <span className="max-w-[28rem] truncate inline-block align-bottom">{m.descricao || "—"}</span> },
              { header: "Contraparte", cell: (m) => m.contraparte || "—" },
              { header: "Entrada", cell: (m) => (m.entrada ? <span className="tabular-nums text-ps-green-700">{formatBRL(m.entrada)}</span> : "") },
              { header: "Saída", cell: (m) => (m.saida ? <span className="tabular-nums text-red-600">{formatBRL(m.saida)}</span> : "") },
              { header: ambos ? "Saldo projetado" : "Saldo", cell: (m) => <span className="tabular-nums font-medium">{formatBRL(ambos ? m.saldoProj : m.saldo)}</span> },
            ]}
          />
          {movs.length > LIMITE_TELA && (
            <p className="text-xs text-ps-muted mt-2">
              Mostrando os primeiros {LIMITE_TELA} de {movs.length} movimentos. A planilha traz todos.
            </p>
          )}
        </>
      )}
    </div>
  );
}
