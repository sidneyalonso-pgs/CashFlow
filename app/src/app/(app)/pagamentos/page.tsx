import { DATA_CORTE } from "@/lib/corte";
import { companyLabel } from "@/lib/format";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { Toolbar } from "@/components/Toolbar";
import { StatusBadge } from "@/components/StatusBadge";
import { formatBRL } from "@/lib/calculations/money";
import { InlineDueDateEdit } from "./InlineDueDateEdit";
import { InlineBankAccountEdit } from "./InlineBankAccountEdit";
import { PaymentRowActions } from "./PaymentRowActions";
import { AutoSubmitForm } from "@/components/AutoSubmitForm";
import { Pagination, parsePage, pageRange } from "@/components/Pagination";
import { TabelaControles } from "@/components/TabelaControles";
import { DetalheLinha } from "@/components/DetalheLinha";
import { CriticidadeBadge } from "@/components/CriticidadeBadge";
import { ViewsSalvas } from "@/components/ViewsSalvas";
import { EmpresaLembrada } from "@/components/EmpresaLembrada";
const dataBR = (iso: string) => iso.split("-").reverse().join("/");

const ROTULO_STATUS: Record<string, string> = {
  pago: "Pago",
  cancelado: "Cancelado",
  provisionado: "Provisionado (futuro)",
  em_aberto: "Em aberto (vencido)",
};

const ABAS_STATUS = [
  { valor: "", rotulo: "Todos" },
  { valor: "em_aberto", rotulo: "Em aberto (vencidos)" },
  { valor: "provisionado", rotulo: "Provisionados" },
  { valor: "pago", rotulo: "Pagos" },
  { valor: "cancelado", rotulo: "Cancelados" },
];

function getDisplayStatus(status: string, dueDate: string | null, today: string): string {
  if (status === "pago" || status === "cancelado") return status;
  if (!dueDate) return "em_aberto";
  return dueDate >= today ? "provisionado" : "em_aberto";
}

function SortLink({
  label,
  field,
  currentSort,
  currentDir,
  searchParams,
  alignRight,
}: {
  alignRight?: boolean;
  label: string;
  field: string;
  currentSort: string;
  currentDir: string;
  searchParams: Record<string, string | undefined>;
}) {
  const isActive = currentSort === field;
  const nextDir = isActive && currentDir === "desc" ? "asc" : "desc";
  const params = new URLSearchParams();
  // trocar a ordenação volta para a página 1
  Object.entries(searchParams).forEach(([k, v]) => { if (v && k !== "sort_by" && k !== "sort_dir" && k !== "page") params.set(k, v); });
  params.set("sort_by", field);
  params.set("sort_dir", nextDir);

  return (
    <Link href={`?${params.toString()}`} className={`flex items-center gap-1 hover:text-ps-ink transition-colors group ${alignRight ? "justify-end" : ""}`}>
      {label}
      <span className={`text-[10px] ${isActive ? "text-ps-green" : "text-ps-muted/40 group-hover:text-ps-muted"}`}>
        {isActive ? (currentDir === "desc" ? "↓" : "↑") : "↕"}
      </span>
    </Link>
  );
}

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: {
    company_id?: string;
    supplier_id?: string;
    status?: string;
    q?: string;
    date_from?: string;
    date_to?: string;
    sort_by?: string;
    sort_dir?: string;
    page?: string;
  };
}) {
  const supabase = createClient();
  const today = new Date().toISOString().split("T")[0];
  const page = parsePage(searchParams.page);
  const [rangeFrom, rangeTo] = pageRange(page);

  const sortBy = searchParams.sort_by === "gross_amount" ? "gross_amount" : searchParams.sort_by === "supplier" ? "supplier_id" : "due_date";
  const sortDir = searchParams.sort_dir === "asc";

  let query = supabase
    .from("payments")
    .select("id, description, gross_amount, due_date, status, paying_bank_account_id, companies(legal_name, trade_name), suppliers(legal_name), effective_payment_date, categories(name), cost_centers(name), bank_accounts:paying_bank_account_id(nickname, bank_name)", { count: "exact" })
    .is("deleted_at", null)
    // desempate por id: sem ele, linhas com a mesma data podem repetir ou sumir entre páginas
    .order(sortBy, { ascending: sortDir })
    .order("id", { ascending: true });

  if (searchParams.company_id) query = query.eq("company_id", searchParams.company_id);
  if (searchParams.supplier_id) query = query.eq("supplier_id", searchParams.supplier_id);

  // Busca por texto (só leitura): descrição do lançamento ou nome do fornecedor.
  // Remove caracteres que têm sentido na sintaxe do filtro (vírgula, parênteses, %, aspas).
  const busca = (searchParams.q ?? "").replace(/[,()%*"\\]/g, " ").trim().slice(0, 80);
  if (busca) {
    const { data: fornecedoresBusca } = await supabase.from("suppliers").select("id").ilike("legal_name", `%${busca}%`).limit(200);
    const ids = (fornecedoresBusca ?? []).map((x: any) => x.id);
    query = query.or(
      ids.length ? `description.ilike.%${busca}%,supplier_id.in.(${ids.join(",")})` : `description.ilike.%${busca}%`,
    );
  }

  // Filtro de status — mapeando para os valores reais do banco
  if (searchParams.status === "pago") {
    query = query.eq("status", "pago");
  } else if (searchParams.status === "provisionado") {
    query = query.neq("status", "pago").neq("status", "cancelado").gte("due_date", today);
  } else if (searchParams.status === "em_aberto") {
    query = query.neq("status", "pago").neq("status", "cancelado").lt("due_date", today);
  } else if (searchParams.status === "cancelado") {
    query = query.eq("status", "cancelado");
  }

  // Data de corte: histórico anterior fica salvo mas não aparece; em aberto continua visível
  query = query.or(`due_date.gte.${DATA_CORTE},effective_payment_date.gte.${DATA_CORTE},status.not.in.(pago,cancelado)`);
  if (searchParams.date_from) query = query.gte("due_date", searchParams.date_from);
  if (searchParams.date_to) query = query.lte("due_date", searchParams.date_to);

  const [{ data: payments, count: totalCount }, { data: companies }, { data: suppliers }, { data: bankAccounts }] = await Promise.all([
    query.range(rangeFrom, rangeTo),
    supabase.from("companies").select("id, legal_name, trade_name").order("legal_name"),
    supabase.from("suppliers").select("id, legal_name").eq("status", "ativo").order("legal_name"),
    supabase.from("bank_accounts").select("id, nickname, bank_name").order("nickname"),
  ]);

  const bankAccountOptions = (bankAccounts ?? []).map((a: any) => ({
    id: a.id,
    label: `${a.nickname ?? a.bank_name}`,
  }));

  const rows = (payments ?? []).map((p: any) => ({
    ...p,
    displayStatus: getDisplayStatus(p.status, p.due_date, today),
  }));

  const sp = searchParams as Record<string, string | undefined>;
  const temFiltro = !!(busca || searchParams.company_id || searchParams.supplier_id || searchParams.status || searchParams.date_from || searchParams.date_to);
  const sortArgs = { currentSort: sortBy, currentDir: searchParams.sort_dir ?? "desc", searchParams: sp };

  return (
    <div>
      <PageHeader
        title="Pagamentos"
      />

      {/* Filtros */}
      <Toolbar
        actions={
          <div className="flex gap-2">
              <Link
                href="/pagamentos/recorrentes"
                className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors"
              >
                Pagamentos recorrentes
              </Link>
              <Link
                href="/pagamentos/novo-em-massa"
                className="bg-white border border-ps-navy/15 text-ps-ink text-sm font-medium rounded-ps-sm px-4 py-2 hover:bg-ps-bg-2 transition-colors"
              >
                Lançar em massa
              </Link>
              <Link
                href="/pagamentos/novo"
                className="bg-ps-navy text-white text-sm font-medium rounded-full px-4 py-2 hover:bg-ps-navy-700 transition-colors"
              >
                Lançar pagamento
              </Link>
            </div>
        }
      >
        <AutoSubmitForm className="flex flex-wrap gap-3 mb-4">
          <select
            name="company_id"
            defaultValue={searchParams.company_id ?? ""}
            className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
          >
            <option value="">Todas as empresas</option>
            {(companies ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.trade_name || c.legal_name}
              </option>
            ))}
          </select>
  
          <select
            name="supplier_id"
            defaultValue={searchParams.supplier_id ?? ""}
            className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
          >
            <option value="">Todos os fornecedores</option>
            {(suppliers ?? []).map((s: any) => (
              <option key={s.id} value={s.id}>{s.legal_name}</option>
            ))}
          </select>
  
          <input
            type="text"
            name="q"
            defaultValue={searchParams.q ?? ""}
            placeholder="Buscar fornecedor ou descrição"
            aria-label="Buscar por fornecedor ou descrição"
            className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white w-64"
          />
          {searchParams.status && <input type="hidden" name="status" value={searchParams.status} />}
  
          <div className="flex items-center gap-2">
            <label className="text-xs text-ps-muted">De</label>
            <input
              type="date"
              name="date_from"
              defaultValue={searchParams.date_from ?? ""}
              className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
            />
            <label className="text-xs text-ps-muted">até</label>
            <input
              type="date"
              name="date_to"
              defaultValue={searchParams.date_to ?? ""}
              className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white"
            />
          </div>
  
          {/* Preservar sort nos filtros */}
          {searchParams.sort_by && <input type="hidden" name="sort_by" value={searchParams.sort_by} />}
          {searchParams.sort_dir && <input type="hidden" name="sort_dir" value={searchParams.sort_dir} />}
  
          {temFiltro && (
            <Link href="/pagamentos" className="text-sm text-ps-muted underline self-center">
              Limpar
            </Link>
          )}
        </AutoSubmitForm>
      </Toolbar>

      <EmpresaLembrada param="company_id" />
      <div className="flex justify-end mb-2"><ViewsSalvas modulo="pagamentos" /></div>

      {/* Abas de status: mesma semântica do filtro anterior, só muda a apresentação */}
      <nav aria-label="Status dos pagamentos" className="flex flex-wrap gap-1 border-b border-ps-navy/10 mb-3 print:hidden">
        {ABAS_STATUS.map((a) => {
          const ativa = (searchParams.status ?? "") === a.valor;
          const p = new URLSearchParams();
          Object.entries(sp).forEach(([k, v]) => { if (v && k !== "status" && k !== "page") p.set(k, v); });
          if (a.valor) p.set("status", a.valor);
          const qs = p.toString();
          return (
            <Link
              key={a.valor || "todos"}
              href={qs ? `?${qs}` : "/pagamentos"}
              aria-current={ativa ? "page" : undefined}
              className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${ativa ? "border-ps-green text-ps-ink" : "border-transparent text-ps-muted hover:text-ps-ink"}`}
            >
              {a.rotulo}
            </Link>
          );
        })}
      </nav>

      <TabelaControles
        modulo="pagamentos"
        colunas={[
          { id: "empresa", rotulo: "Empresa" },
          { id: "descricao", rotulo: "Descrição" },
          { id: "conta", rotulo: "Conta" },
        ]}
      >
      {/* Tabela */}
      <div className="bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 overflow-auto min-h-[240px] max-h-[calc(100vh-300px)] print:max-h-none print:overflow-visible">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-ps-bg-2 text-ps-muted text-xs uppercase tracking-wide shadow-[0_1px_0_rgba(0,0,0,0.06)]">
            <tr>
              <th className="col-empresa text-left px-4 py-3 whitespace-nowrap">Empresa</th>
              <th className="text-left px-4 py-3 whitespace-nowrap">
                <SortLink label="Fornecedor" field="supplier" {...sortArgs} />
              </th>
              <th className="col-descricao text-left px-4 py-3 whitespace-nowrap">Descrição</th>
              <th className="text-left px-4 py-3 whitespace-nowrap">
                <SortLink label="Vencimento / Pagamento" field="due_date" {...sortArgs} />
              </th>
              <th className="col-conta text-left px-4 py-3 whitespace-nowrap">Conta</th>
              <th className="text-right px-4 py-3 whitespace-nowrap">
                <SortLink label="Valor" field="gross_amount" alignRight {...sortArgs} />
              </th>
              <th className="text-left px-4 py-3 whitespace-nowrap">Status</th>
              <th className="text-left px-4 py-3 whitespace-nowrap">Ações</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p: any) => (
              <tr key={p.id} className="border-t border-ps-navy/5 hover:bg-ps-bg-2/60 transition-colors">
                <td className="col-empresa px-4 py-3 whitespace-nowrap">{companyLabel(p.companies)}</td>
                <td className="px-4 py-3 max-w-[240px] truncate" title={p.suppliers?.legal_name ?? undefined}>{p.suppliers?.legal_name ?? "—"}</td>
                <td className="col-descricao px-4 py-3 max-w-[280px] truncate" title={p.description}>
                  <DetalheLinha
                    titulo={p.description}
                    subtitulo={p.suppliers?.legal_name ?? undefined}
                    campos={[
                      { rotulo: "Empresa", valor: companyLabel(p.companies) },
                      { rotulo: "Fornecedor", valor: p.suppliers?.legal_name ?? "" },
                      { rotulo: "Valor", valor: formatBRL(p.gross_amount) },
                      { rotulo: "Status", valor: ROTULO_STATUS[p.displayStatus] ?? p.displayStatus },
                      { rotulo: "Vencimento", valor: p.due_date ? dataBR(p.due_date) : "" },
                      { rotulo: "Pago em", valor: p.effective_payment_date ? dataBR(p.effective_payment_date) : "" },
                      { rotulo: "Conta de pagamento", valor: (p.bank_accounts as any)?.nickname ?? (p.bank_accounts as any)?.bank_name ?? "" },
                      { rotulo: "Categoria", valor: (p.categories as any)?.name ?? "" },
                      { rotulo: "Centro de custo", valor: (p.cost_centers as any)?.name ?? "" },
                    ]}
                    links={[
                      { href: `/pagamentos/${p.id}`, rotulo: "Abrir lançamento completo" },
                      ...(p.displayStatus === "em_aberto" ? [{ href: "/pagamentos/baixa-em-massa?vencidos=1", rotulo: "Revisar vencidos" }] : []),
                    ]}
                  />
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <InlineDueDateEdit paymentId={p.id} dueDate={p.due_date} />
                </td>
                <td className="col-conta px-4 py-3 whitespace-nowrap min-w-[140px]">
                  <InlineBankAccountEdit
                    paymentId={p.id}
                    bankAccountId={p.paying_bank_account_id ?? null}
                    bankAccountLabel={(p.bank_accounts as any)?.nickname ?? (p.bank_accounts as any)?.bank_name ?? null}
                    bankAccounts={bankAccountOptions}
                  />
                </td>
                <td className="px-4 py-3 whitespace-nowrap tabular-nums text-right font-medium text-ps-ink">{formatBRL(p.gross_amount)}</td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <div className="flex flex-col items-start">
                    <StatusBadge status={p.displayStatus} />
                    {p.displayStatus === "em_aberto" && <CriticidadeBadge vencimento={p.due_date} />}
                  </div>
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <PaymentRowActions
                    paymentId={p.id}
                    displayStatus={p.displayStatus}
                    grossAmount={p.gross_amount}
                    dueDate={p.due_date}
                    description={p.description}
                  />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-ps-muted">
                  {temFiltro ? "Nenhum pagamento encontrado com estes filtros." : "Nenhum pagamento encontrado."}
                  {temFiltro && (
                    <Link href="/pagamentos" className="ml-2 underline text-ps-ink">Limpar filtros</Link>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </TabelaControles>

      <Pagination page={page} total={totalCount ?? rows.length} searchParams={sp} noun="pagamentos" />
    </div>
  );
}
