import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/PageHeader";
import { formatBRL } from "@/lib/calculations/money";
import { companyLabel } from "@/lib/format";
import { DATA_CORTE } from "@/lib/corte";
import { FilhosDrawer, type FilhoView } from "./FilhosDrawer";
import { diasUteisEntre, hojeBR, proximoDia, proximoDiaUtil } from "@/lib/calculations/centralPiloto";

export const dynamic = "force-dynamic";

// ───────── utilidades ─────────
const dataBR = (iso: string) => iso.split("-").reverse().join("/");
function somaDias(iso: string, n: number) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const soma = (xs: Array<number | string | null | undefined>) => Math.round(xs.reduce<number>((s, x) => s + Number(x ?? 0), 0) * 100) / 100;
const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Lê todas as páginas (o PostgREST corta em 1000): os totais não podem depender de página truncada. */
async function todas<T = any>(
  montar: (de: number, ate: number) => PromiseLike<{ data: any; error: any }>,
  max = 5000
): Promise<{ rows: T[]; erro: boolean }> {
  const rows: T[] = [];
  for (let o = 0; o < max; o += 1000) {
    const { data, error } = await montar(o, o + 999);
    if (error) return { rows: [], erro: true };
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return { rows, erro: false };
}

type Prio = "critica" | "atencao" | "info";
type Tipo = "pagamentos" | "recebimentos" | "extratos" | "conciliacao" | "setup" | "piloto";
type Filho = FilhoView;
type Pendencia = {
  id: string;
  tipo: Tipo;
  prio: Prio;
  titulo: string;
  referencia: string;
  impacto: string;
  valor: number | null;
  qtd: number;
  motivo: string;
  href: string;
  acao: string;
  filhos: Filho[];
};
type Tom = "ok" | "atencao" | "critico" | "neutro";

const PRIO_ORDEM: Record<Prio, number> = { critica: 0, atencao: 1, info: 2 };
const PRIO_ROTULO: Record<Prio, { t: string; cls: string }> = {
  critica: { t: "Crítica", cls: "bg-red-100 text-red-800" },
  atencao: { t: "Atenção", cls: "bg-amber-100 text-amber-800" },
  info: { t: "Info", cls: "bg-ps-bg-2 text-ps-muted" },
};
const TIPO_ROTULO: Record<Tipo, string> = {
  pagamentos: "Pagamentos",
  recebimentos: "Recebimentos",
  extratos: "Extratos",
  conciliacao: "Conciliação",
  setup: "Setup BaaS",
  piloto: "Central Piloto",
};

type SP = { empresa?: string; f?: string; tipo?: string; q?: string; ord?: string };

export default async function MinhaOperacaoPage({ searchParams }: { searchParams: SP }) {
  const supabase = createClient();
  const hoje = hojeBR();
  const amanha = somaDias(hoje, 1);
  const ate7 = somaDias(hoje, 6); // hoje + 6 dias, inclusive (7 dias corridos)
  const empresaId = searchParams.empresa || "";
  const filtro = searchParams.f === "criticos" || searchParams.f === "atencao" ? searchParams.f : "todos";
  const tipoFiltro = (Object.keys(TIPO_ROTULO) as Tipo[]).includes(searchParams.tipo as Tipo) ? (searchParams.tipo as Tipo) : "";
  const busca = semAcento((searchParams.q ?? "").trim());
  const ord = searchParams.ord === "valor" || searchParams.ord === "empresa" ? searchParams.ord : "criticidade";

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: perfil } = user ? await supabase.from("profiles").select("role").eq("id", user.id).single() : { data: null };
  const ehAdmin = (perfil?.role as string | undefined) === "administrador";

  const { data: empresas } = await supabase.from("companies").select("id, legal_name, trade_name").order("legal_name");
  const empresaNome = new Map<string, string>((empresas ?? []).map((e: any) => [e.id, companyLabel(e)]));

  const indisponiveis = new Set<string>();

  // ───────── pagamentos ─────────
  const pagQ = await todas((de, ate) => {
    let q = supabase
      .from("payments")
      .select("id, description, gross_amount, due_date, company_id, paying_bank_account_id, suppliers(legal_name)")
      .is("deleted_at", null)
      .not("status", "in", '("pago","cancelado")')
      .gte("due_date", DATA_CORTE) // a fila trabalha só a partir da data de corte
      .lte("due_date", ate7)
      .order("due_date")
      .order("id")
      .range(de, ate);
    if (empresaId) q = q.eq("company_id", empresaId);
    return q;
  });
  if (pagQ.erro) indisponiveis.add("pagamentos");

  // ───────── recebimentos ─────────
  const recQ = await todas((de, ate) => {
    let q = supabase
      .from("revenues")
      .select("id, description, expected_amount, expected_date, company_id, receiving_bank_account_id")
      .is("deleted_at", null)
      .not("status", "in", '("recebida","cancelada")')
      .or("origem.is.null,origem.not.like.projecao*")
      .gte("expected_date", DATA_CORTE)
      .lte("expected_date", hoje)
      .order("expected_date")
      .order("id")
      .range(de, ate);
    if (empresaId) q = q.eq("company_id", empresaId);
    return q;
  });
  if (recQ.erro) indisponiveis.add("recebimentos");

  // ───────── contas, extratos e conciliação ─────────
  const { data: contasData, error: contasErr } = await supabase.from("bank_accounts").select("id, nickname, bank_name, company_id");
  if (contasErr) indisponiveis.add("extratos");
  const contas = ((contasData ?? []) as any[]).filter((c) => !empresaId || c.company_id === empresaId);
  const contaPorId = new Map<string, any>(contas.map((c) => [c.id, c]));
  const nomeConta = (c: any) => c?.nickname ?? c?.bank_name ?? "Conta";

  const pendQ = await todas((de, ate) =>
    supabase.from("bank_statement_entries").select("id, bank_account_id, amount, direction, entry_date").eq("reconciliation_status", "pendente").gte("entry_date", DATA_CORTE).order("id").range(de, ate)
  );
  if (pendQ.erro) indisponiveis.add("conciliacao");
  const pendentes = pendQ.rows.filter((e: any) => contaPorId.has(e.bank_account_id));

  const impQ = await supabase.from("bank_statement_imports").select("bank_account_id, period_end");
  const ultimaEntrada = await Promise.all(
    contas.map(async (c) => {
      const { data, error } = await supabase
        .from("bank_statement_entries")
        .select("entry_date")
        .eq("bank_account_id", c.id)
        .order("entry_date", { ascending: false })
        .limit(1)
        .maybeSingle();
      return { id: c.id as string, data: (data as any)?.entry_date as string | undefined, erro: !!error };
    })
  );
  if (impQ.error || ultimaEntrada.some((u) => u.erro)) indisponiveis.add("extratos");

  // cobertura = maior entre a última linha importada e o fim do período declarado nos arquivos
  const cobertura = new Map<string, string>();
  for (const u of ultimaEntrada) if (u.data) cobertura.set(u.id, u.data);
  for (const i of (impQ.data ?? []) as any[]) {
    const atual = cobertura.get(i.bank_account_id);
    if (i.period_end && (!atual || i.period_end > atual)) cobertura.set(i.bank_account_id, i.period_end);
  }
  // fim de semana e feriado sem movimento não são falha: a defasagem conta só dias úteis, até ontem
  const defasagem = (cob: string) => diasUteisEntre(proximoDia(cob), somaDias(hoje, -1)).length;
  const POLITICA_CRITICA = 2; // dias úteis sem cobertura (política combinada com a Tesouraria)

  // ───────── setup BaaS (só administrador: a tabela é restrita por RLS) ─────────
  let setup: any[] = [];
  if (ehAdmin) {
    const { data, error } = await supabase
      .from("setup_parcelas")
      .select("id, cliente_nome, valor, vencimento, status, parcela_num, parcelas_total")
      .in("status", ["aguardando_conferencia", "provisionada"])
      .order("vencimento")
      .limit(500);
    if (error) indisponiveis.add("setup");
    else setup = data ?? [];
  }

  // ───────── Central Piloto ─────────
  const { data: pil, error: pilErr } = await (empresaId
    ? supabase.from("salva_guarda_diario").select("data").eq("company_id", empresaId).order("data", { ascending: false }).limit(1).maybeSingle()
    : supabase.from("salva_guarda_diario").select("data").order("data", { ascending: false }).limit(1).maybeSingle());
  if (pilErr) indisponiveis.add("piloto");
  const ultimaRef: string | null = (pil as any)?.data ?? null;
  // última referência que já deveria estar lançada: aquela cujo caixa (próximo dia útil) já passou
  let esperada = somaDias(hoje, -1);
  while (proximoDiaUtil(esperada) >= hoje) esperada = somaDias(esperada, -1);
  const diasSemLancar = ultimaRef && ultimaRef < esperada ? Math.round((Date.parse(esperada) - Date.parse(ultimaRef)) / 86400000) : 0;

  // ───────── pendências ─────────
  const P: Pendencia[] = [];
  const pag = pagQ.rows as any[];
  const vencidos = pag.filter((p) => p.due_date < hoje);
  const doDia = pag.filter((p) => p.due_date === hoje);
  const proximos = pag.filter((p) => p.due_date >= amanha);
  const empDe = (x: any) => (empresaId ? "" : empresaNome.get(x.company_id) ?? "");
  const filhoPag = (p: any, dica?: boolean): Filho => ({
    chave: p.id,
    texto: `${p.suppliers?.legal_name ?? "—"}${p.description ? " · " + p.description : ""}${dica ? "  ⚑ possível pagamento no extrato" : ""}`,
    detalhe: `${dataBR(p.due_date)} · ${formatBRL(Number(p.gross_amount))}${empDe(p) ? " · " + empDe(p) : ""}`,
    href: `/pagamentos/${p.id}`,
    pag: {
      id: p.id,
      valor: Number(p.gross_amount),
      vencimento: p.due_date,
      contaId: p.paying_bank_account_id ?? null,
      fornecedor: p.suppliers?.legal_name ?? "—",
      descricao: p.description ?? "",
      empresa: empresaNome.get(p.company_id) ?? "",
      dica: !!dica,
    },
  });

  // vencido com possível pagamento no extrato: só sugestão; nada é baixado sem confirmação do usuário
  const saidasPend = pendentes.filter((e: any) => e.direction === "saida");
  const comDica = new Set<string>();
  for (const p of vencidos) {
    const v = Math.round(Number(p.gross_amount) * 100);
    const achou = saidasPend.some(
      (e: any) =>
        Math.round(Number(e.amount) * 100) === v &&
        e.entry_date >= somaDias(p.due_date, -5) &&
        (!p.paying_bank_account_id || p.paying_bank_account_id === e.bank_account_id)
    );
    if (achou) comDica.add(p.id);
  }

  if (!indisponiveis.has("pagamentos")) {
    if (vencidos.length) {
      const valor = soma(vencidos.map((p) => p.gross_amount));
      P.push({
        id: "pag-vencidos",
        tipo: "pagamentos",
        prio: "critica",
        titulo: "Pagamentos vencidos",
        referencia: `${vencidos.length} lançamentos`,
        impacto: formatBRL(valor),
        valor,
        qtd: vencidos.length,
        motivo: `Vencimento anterior a hoje e sem baixa. ${comDica.size} com possível pagamento no extrato (conferir); ${vencidos.length - comDica.size} sem evidência no extrato importado. Sem baixa não significa inadimplência: pode faltar apenas registrar.`,
        href: "/pagamentos/baixa-em-massa?vencidos=1",
        acao: "Revisar",
        filhos: vencidos.slice(0, 10).map((p) => filhoPag(p, comDica.has(p.id))),
      });
    }
    if (doDia.length) {
      const valor = soma(doDia.map((p) => p.gross_amount));
      P.push({
        id: "pag-hoje",
        tipo: "pagamentos",
        prio: "atencao",
        titulo: "Pagamentos que vencem hoje",
        referencia: `${doDia.length} lançamentos`,
        impacto: formatBRL(valor),
        valor,
        qtd: doDia.length,
        motivo: "Vencimento igual a hoje.",
        href: `/pagamentos?status=provisionado&date_to=${hoje}`,
        acao: "Programar",
        filhos: doDia.slice(0, 10).map((p) => filhoPag(p)),
      });
    }
    if (proximos.length) {
      const valor = soma(proximos.map((p) => p.gross_amount));
      P.push({
        id: "pag-prox",
        tipo: "pagamentos",
        prio: "atencao",
        titulo: "A pagar nos próximos dias",
        referencia: `${proximos.length} lançamentos · até ${dataBR(ate7)}`,
        impacto: formatBRL(valor),
        valor,
        qtd: proximos.length,
        motivo: `Vencimento de amanhã até ${dataBR(ate7)} (hoje + 6 dias).`,
        href: `/pagamentos?status=provisionado&date_to=${ate7}`,
        acao: "Programar",
        filhos: proximos.slice(0, 10).map((p) => filhoPag(p)),
      });
    }
  }

  const rec = recQ.rows as any[];
  const entradasPend = pendentes.filter((e: any) => e.direction === "entrada");
  const recDica = new Set<string>();
  for (const r of rec) {
    const v = Math.round(Number(r.expected_amount) * 100);
    const achou = entradasPend.some(
      (e: any) => Math.round(Number(e.amount) * 100) === v && (!r.receiving_bank_account_id || r.receiving_bank_account_id === e.bank_account_id)
    );
    if (achou) recDica.add(r.id);
  }
  if (!indisponiveis.has("recebimentos") && rec.length) {
    const valor = soma(rec.map((r) => r.expected_amount));
    P.push({
      id: "rec",
      tipo: "recebimentos",
      prio: "atencao",
      titulo: "Recebimentos a confirmar",
      referencia: `${rec.length} lançamentos`,
      impacto: formatBRL(valor),
      valor,
      qtd: rec.length,
      motivo: `Previstos até hoje e sem baixa (projeções não entram). ${recDica.size} com possível entrada no extrato (conferir).`,
      href: "/receitas",
      acao: "Conferir",
      filhos: rec.slice(0, 10).map((r) => ({
        chave: r.id,
        texto: `${r.description ?? "Receita"}${recDica.has(r.id) ? "  ⚑ possível entrada no extrato" : ""}`,
        detalhe: `${dataBR(r.expected_date)} · ${formatBRL(Number(r.expected_amount))}${empDe(r) ? " · " + empDe(r) : ""}`,
        href: "/receitas",
      })),
    });
  }

  // extratos por conta
  const linhasMonitor: Array<{ nome: string; status: string; ref: string; href: string; tom: Tom }> = [];
  let contasDesatualizadas = 0;
  let maiorDefasagem = 0;
  const pendPorConta = new Map<string, number>();
  for (const e of pendentes as any[]) pendPorConta.set(e.bank_account_id, (pendPorConta.get(e.bank_account_id) ?? 0) + 1);

  if (!indisponiveis.has("extratos")) {
    for (const c of contas) {
      const cob = cobertura.get(c.id);
      if (!cob) continue; // conta sem extrato importado: fora do monitoramento
      const d = defasagem(cob);
      if (d > 0) maiorDefasagem = Math.max(maiorDefasagem, d);
      if (d > POLITICA_CRITICA) contasDesatualizadas++;
      if (d >= POLITICA_CRITICA) {
        P.push({
          id: `ext-${c.id}`,
          tipo: "extratos",
          prio: d > POLITICA_CRITICA ? "critica" : "atencao",
          titulo: "Atualizar extrato",
          referencia: `${nomeConta(c)} · ${empresaNome.get(c.company_id) ?? ""}`,
          impacto: `${d} dias úteis`,
          valor: null,
          qtd: 1,
          motivo: `Cobertura confirmada até ${dataBR(cob)}; ${d} dias úteis sem extrato (crítico acima de ${POLITICA_CRITICA}). Fim de semana e feriado não contam.`,
          href: "/conciliacao/importar",
          acao: "Importar",
          filhos: [],
        });
      }
    }
  }

  // conciliação: nunca "atualizada" se a cobertura estiver vencida
  let conciliacaoStatus = "Não foi possível verificar";
  let conciliacaoTom: Tom = "neutro";
  if (!indisponiveis.has("conciliacao") && !indisponiveis.has("extratos")) {
    const totalPend = pendentes.length;
    const algumaVencida = contas.some((c) => cobertura.get(c.id) && defasagem(cobertura.get(c.id)!) >= POLITICA_CRITICA);
    const algumExtrato = contas.some((c) => cobertura.get(c.id));
    if (!algumExtrato) {
      conciliacaoStatus = "Nenhum extrato importado";
      conciliacaoTom = "neutro";
    } else if (totalPend > 0) {
      conciliacaoStatus = `${totalPend} linhas em aberto`;
      conciliacaoTom = "atencao";
    } else if (algumaVencida) {
      conciliacaoStatus = "Extratos importados conciliados · atualização pendente";
      conciliacaoTom = "atencao";
    } else {
      conciliacaoStatus = "Conciliação atualizada";
      conciliacaoTom = "ok";
    }

    for (const [id, n] of Array.from(pendPorConta.entries())) {
      const c = contaPorId.get(id);
      P.push({
        id: `conc-${id}`,
        tipo: "conciliacao",
        prio: "atencao",
        titulo: "Linhas do extrato sem vínculo",
        referencia: `${nomeConta(c)} · ${empresaNome.get(c?.company_id) ?? ""}`,
        impacto: `${n} linhas`,
        valor: null,
        qtd: n,
        motivo: "Lançamentos do extrato ainda não conciliados com pagamento, receita, transferência ou investimento.",
        href: `/conciliacao?conta=${id}`,
        acao: "Conciliar",
        filhos: [],
      });
    }
  }
  linhasMonitor.push({ nome: "Conciliação", status: conciliacaoStatus, ref: `${pendentes.length} linhas pendentes`, href: "/conciliacao", tom: conciliacaoTom });

  // setup
  if (ehAdmin) {
    if (indisponiveis.has("setup")) {
      linhasMonitor.push({ nome: "Setup BaaS", status: "Não foi possível verificar", ref: "", href: "/faturamento/setup", tom: "neutro" });
    } else {
      const atras = setup.filter((x) => x.status === "provisionada" && x.vencimento <= hoje);
      const conferir = setup.filter((x) => x.status === "aguardando_conferencia");
      if (atras.length) {
        const valor = soma(atras.map((x) => x.valor));
        P.push({
          id: "setup-venc",
          tipo: "setup",
          prio: "critica",
          titulo: "Débitos de setup vencidos ou do dia",
          referencia: `${atras.length} parcelas`,
          impacto: formatBRL(valor),
          valor,
          qtd: atras.length,
          motivo: "Parcela provisionada com vencimento até hoje, ainda não debitada/recebida.",
          href: "/faturamento/setup",
          acao: "Debitar",
          filhos: atras.slice(0, 10).map((x) => ({
            chave: x.id,
            texto: `${x.cliente_nome} · parcela ${x.parcela_num}/${x.parcelas_total}`,
            detalhe: `${dataBR(x.vencimento)} · ${formatBRL(Number(x.valor))}`,
            href: "/faturamento/setup",
          })),
        });
      }
      if (conferir.length) {
        const valor = soma(conferir.map((x) => x.valor));
        P.push({
          id: "setup-conf",
          tipo: "setup",
          prio: "atencao",
          titulo: "Contratos de setup a conferir",
          referencia: `${conferir.length} parcelas`,
          impacto: formatBRL(valor),
          valor,
          qtd: conferir.length,
          motivo: "Aguardando a conferência do financeiro antes de provisionar.",
          href: "/faturamento/setup",
          acao: "Conferir",
          filhos: conferir.slice(0, 10).map((x) => ({
            chave: x.id,
            texto: `${x.cliente_nome} · parcela ${x.parcela_num}/${x.parcelas_total}`,
            detalhe: formatBRL(Number(x.valor)),
            href: "/faturamento/setup",
          })),
        });
      }
      linhasMonitor.push({
        nome: "Setup BaaS",
        status: atras.length ? `${atras.length} vencida(s) ou do dia` : conferir.length ? `${conferir.length} a conferir` : "Sem pendências",
        ref: `${setup.length} parcelas abertas`,
        href: "/faturamento/setup",
        tom: atras.length ? "critico" : conferir.length ? "atencao" : "ok",
      });
    }
  }

  // Central Piloto
  if (indisponiveis.has("piloto")) {
    linhasMonitor.push({ nome: "Central Piloto", status: "Não foi possível verificar", ref: "", href: "/operacoes/central-piloto", tom: "neutro" });
  } else {
    if (diasSemLancar > 0) {
      P.push({
        id: "piloto",
        tipo: "piloto",
        prio: diasSemLancar > 3 ? "critica" : "atencao",
        titulo: "Apuração da Central Piloto em atraso",
        referencia: `Última referência lançada: ${ultimaRef ? dataBR(ultimaRef) : "nenhuma"}`,
        impacto: `${diasSemLancar} dia(s)`,
        valor: null,
        qtd: diasSemLancar,
        motivo: `A referência de ${dataBR(esperada)} já teria caixa no calendário bancário e ainda não foi lançada.`,
        href: "/operacoes/central-piloto",
        acao: "Lançar",
        filhos: [],
      });
    }
    linhasMonitor.push({
      nome: "Central Piloto",
      status: !ultimaRef ? "Nenhum dia lançado" : diasSemLancar > 0 ? `${diasSemLancar} dia(s) a lançar` : "Em dia",
      ref: ultimaRef ? `Última referência ${dataBR(ultimaRef)}` : "",
      href: "/operacoes/central-piloto",
      tom: !ultimaRef || diasSemLancar > 3 ? "critico" : diasSemLancar > 0 ? "atencao" : "ok",
    });
  }
  linhasMonitor.push({ nome: "Faturamento", status: "Não monitorado (sem parâmetro de ciclo): verificar no módulo", ref: "", href: "/faturamento", tom: "neutro" });
  linhasMonitor.push({ nome: "Recorrências", status: "Não monitorado (sem verificação automática)", ref: "", href: "/pagamentos/recorrentes", tom: "neutro" });

  // ───────── KPIs ─────────
  const kpi = {
    vencidos: { v: soma(vencidos.map((p) => p.gross_amount)), n: vencidos.length },
    prox: { v: soma([...doDia, ...proximos].map((p) => p.gross_amount)), n: doDia.length + proximos.length, hoje: doDia.length },
    rec: { v: soma(rec.map((r) => r.expected_amount)), n: rec.length },
  };

  // ───────── filtros da fila ─────────
  let fila = P.filter((p) => (filtro === "criticos" ? p.prio === "critica" : filtro === "atencao" ? p.prio === "atencao" : true));
  if (tipoFiltro) fila = fila.filter((p) => p.tipo === tipoFiltro);
  if (busca) fila = fila.filter((p) => semAcento(`${p.titulo} ${p.referencia} ${p.filhos.map((f) => f.texto).join(" ")}`).includes(busca));
  fila = [...fila].sort((a, b) =>
    ord === "valor"
      ? (b.valor ?? -1) - (a.valor ?? -1)
      : ord === "empresa"
      ? a.referencia.localeCompare(b.referencia)
      : PRIO_ORDEM[a.prio] - PRIO_ORDEM[b.prio] || (b.valor ?? 0) - (a.valor ?? 0)
  );

  const contasOpcoes = contas.map((c: any) => ({ id: c.id as string, nome: `${nomeConta(c)}${empresaNome.get(c.company_id) ? " · " + empresaNome.get(c.company_id) : ""}` }));
  const criticas = P.filter((p) => p.prio === "critica").length;
  const comPend = P.length;
  const diaExtenso = new Date(hoje + "T12:00:00Z")
    .toLocaleDateString("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" })
    .replace(/^./, (c) => c.toUpperCase());
  const horaAtual = new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const qs = (extra: Partial<SP>) => {
    const p = new URLSearchParams();
    const m: SP = { empresa: empresaId, f: filtro === "todos" ? "" : filtro, tipo: tipoFiltro, q: searchParams.q ?? "", ord: ord === "criticidade" ? "" : ord, ...extra };
    for (const [k, v] of Object.entries(m)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/operacao?${s}` : "/operacao";
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Minha Operação"
        subtitle="O que precisa de ação hoje, em ordem de prioridade."
        meta={
          <>
            <span className="rounded-full border border-[#E0E8E5] bg-white px-3 py-1 text-xs text-ps-ink/80">{diaExtenso}</span>
            <span className="rounded-full border border-[#E0E8E5] bg-white px-3 py-1 text-xs text-ps-ink/80">Atualizado às {horaAtual}</span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-medium ${criticas ? "border border-red-200 bg-red-50 text-red-700" : "border border-[#E0E8E5] bg-white text-ps-ink/80"}`}
            >
              {criticas ? `● ${criticas} ${criticas === 1 ? "crítica" : "críticas"}` : "Sem críticas"}
            </span>
            <span className="rounded-full border border-[#E0E8E5] bg-white px-3 py-1 text-xs text-ps-ink/80">
              {comPend} {comPend === 1 ? "pendência" : "pendências"}
            </span>
          </>
        }
      />

      {/* filtro global de empresa + atualizar */}
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 min-w-[200px]">
          <span className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">Empresa</span>
          <select name="empresa" defaultValue={empresaId} className="rounded-ps-sm border border-ps-navy/15 px-3 py-2 text-sm bg-white">
            <option value="">Todas</option>
            {(empresas ?? []).map((e: any) => (
              <option key={e.id} value={e.id}>
                {companyLabel(e)}
              </option>
            ))}
          </select>
        </label>
        {filtro !== "todos" && <input type="hidden" name="f" value={filtro} />}
        {tipoFiltro && <input type="hidden" name="tipo" value={tipoFiltro} />}
        <button type="submit" className="rounded-full bg-ps-navy text-white text-sm font-medium px-4 py-2">
          Aplicar / Atualizar
        </button>
      </form>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          href={qs({ tipo: "pagamentos", f: "criticos" })}
          ativo={tipoFiltro === "pagamentos" && filtro === "criticos"}
          rotulo="Pagamentos vencidos"
          indisp={indisponiveis.has("pagamentos")}
          valor={formatBRL(kpi.vencidos.v)}
          sec={`${kpi.vencidos.n} lançamentos`}
          tom={kpi.vencidos.n ? "critico" : "ok"}
        />
        <Kpi
          href={qs({ tipo: "pagamentos", f: "atencao" })}
          ativo={tipoFiltro === "pagamentos" && filtro === "atencao"}
          rotulo={`A pagar em 7 dias (até ${dataBR(ate7).slice(0, 5)})`}
          indisp={indisponiveis.has("pagamentos")}
          valor={formatBRL(kpi.prox.v)}
          sec={`${kpi.prox.n} lançamentos · ${kpi.prox.hoje} hoje + ${kpi.prox.n - kpi.prox.hoje} nos próximos dias`}
          tom={kpi.prox.n ? "atencao" : "ok"}
        />
        <Kpi
          href={qs({ tipo: "recebimentos", f: "" })}
          ativo={tipoFiltro === "recebimentos"}
          rotulo="Recebimentos a confirmar"
          indisp={indisponiveis.has("recebimentos")}
          valor={formatBRL(kpi.rec.v)}
          sec={`${kpi.rec.n} lançamentos`}
          tom={kpi.rec.n ? "atencao" : "ok"}
        />
        <Kpi
          href={qs({ tipo: "extratos", f: "" })}
          ativo={tipoFiltro === "extratos"}
          rotulo="Extratos desatualizados"
          indisp={indisponiveis.has("extratos")}
          valor={`${contasDesatualizadas} conta(s)`}
          sec={maiorDefasagem ? `maior defasagem: ${maiorDefasagem} dias úteis` : "cobertura em dia"}
          tom={contasDesatualizadas ? "critico" : "ok"}
        />
      </div>

      {/* ações rápidas */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-[0.1em] text-ps-muted font-medium mr-1">Ações rápidas</span>
        {[
          { h: "/conciliacao/importar", t: "Importar extrato" },
          { h: "/pagamentos/novo", t: "+ Pagamento" },
          { h: "/receitas/novo", t: "+ Receita" },
          { h: "/faturamento", t: "Faturamento" },
        ].map((a) => (
          <Link key={a.h} href={a.h} className="rounded-full border border-ps-navy/15 bg-white px-3.5 py-1.5 text-sm text-ps-ink hover:bg-ps-bg-2">
            {a.t}
          </Link>
        ))}
      </div>

      {/* fila de trabalho */}
      <section className="bg-white rounded-ps border border-ps-navy/10 shadow-ps-sm">
        <div className="px-4 py-3 border-b border-ps-navy/10 flex flex-wrap items-center gap-3">
          <h2 className="text-sm font-semibold text-ps-ink mr-2">Fila de trabalho</h2>
          <p className="text-xs text-ps-muted mr-2">{fila.length} tarefa(s) · {fila.reduce((t, p) => t + (p.qtd ?? 0), 0)} lançamento(s)</p>
          <nav className="flex gap-1" aria-label="Prioridade">
            {(
              [
                ["todos", "Todos"],
                ["criticos", "Críticos"],
                ["atencao", "Atenção"],
              ] as const
            ).map(([k, t]) => (
              <Link
                key={k}
                href={qs({ f: k === "todos" ? "" : k })}
                aria-current={filtro === k ? "true" : undefined}
                className={`rounded-full px-3 py-1 text-xs font-medium ${filtro === k ? "bg-ps-navy text-white" : "bg-ps-bg-2 text-ps-ink hover:bg-ps-navy/10"}`}
              >
                {t}
              </Link>
            ))}
          </nav>
          <form method="get" className="ml-auto flex flex-wrap items-center gap-2">
            {empresaId && <input type="hidden" name="empresa" value={empresaId} />}
            {filtro !== "todos" && <input type="hidden" name="f" value={filtro} />}
            <input
              type="search"
              name="q"
              defaultValue={searchParams.q ?? ""}
              placeholder="Buscar fornecedor, conta, descrição..."
              className="rounded-ps-sm border border-ps-navy/15 px-3 py-1.5 text-sm w-60"
            />
            <select name="tipo" defaultValue={tipoFiltro} className="rounded-ps-sm border border-ps-navy/15 px-2 py-1.5 text-sm bg-white" aria-label="Tipo de pendência">
              <option value="">Todos os tipos</option>
              {(Object.keys(TIPO_ROTULO) as Tipo[]).map((t) => (
                <option key={t} value={t}>
                  {TIPO_ROTULO[t]}
                </option>
              ))}
            </select>
            <select name="ord" defaultValue={ord} className="rounded-ps-sm border border-ps-navy/15 px-2 py-1.5 text-sm bg-white" aria-label="Ordenar por">
              <option value="criticidade">Criticidade</option>
              <option value="valor">Valor</option>
              <option value="empresa">Empresa / conta</option>
            </select>
            <button type="submit" className="rounded-full bg-ps-navy text-white text-sm px-3 py-1.5">
              Filtrar
            </button>
          </form>
        </div>

        <div className="hidden md:grid grid-cols-[90px_1.4fr_1.4fr_140px_110px] gap-3 px-4 py-2 text-[11px] uppercase tracking-[0.1em] text-ps-muted bg-ps-bg-2/60">
          <span>Prioridade</span>
          <span>Pendência</span>
          <span>Referência</span>
          <span className="text-right">Impacto</span>
          <span className="text-right">Ação</span>
        </div>

        {fila.length === 0 ? (
          <p className="px-4 py-8 text-sm text-ps-muted text-center">
            Nenhuma pendência encontrada neste filtro, considerando só o que está cadastrado e importado no Treasury
            {indisponiveis.size ? `. Atenção: ${indisponiveis.size} verificação(ões) indisponível(is) (${Array.from(indisponiveis).join(", ")}).` : "."}
          </p>
        ) : (
          <ul className="divide-y divide-ps-navy/5">
            {fila.map((p) => (
              <li key={p.id}>
                <details className="group">
                  <summary className="grid grid-cols-[90px_1fr_auto] md:grid-cols-[90px_1.4fr_1.4fr_140px_110px] gap-3 px-4 py-3 items-center cursor-pointer list-none hover:bg-ps-bg-2/40">
                    <span className={`inline-flex w-fit rounded px-2 py-0.5 text-xs font-medium ${PRIO_ROTULO[p.prio].cls}`}>{PRIO_ROTULO[p.prio].t}</span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-ps-ink">{p.titulo}</span>
                      <span className="block text-xs text-ps-muted md:hidden">{p.referencia}</span>
                    </span>
                    <span className="hidden md:block text-sm text-ps-muted truncate">{p.referencia}</span>
                    <span className="text-sm font-semibold tabular-nums text-ps-ink md:text-right">{p.impacto}</span>
                    <span className="hidden md:block text-right">
                      <Link href={p.href} className="rounded-full bg-ps-navy text-white text-xs font-medium px-3 py-1.5 hover:bg-ps-navy-700">
                        {p.acao}
                      </Link>
                    </span>
                  </summary>
                  <div className="px-4 pb-4 md:pl-[106px] space-y-2">
                    <p className="text-xs text-ps-muted">
                      <strong className="text-ps-ink">Por que está aqui:</strong> {p.motivo}
                    </p>
                    {p.filhos.length > 0 && (
                      <FilhosDrawer filhos={p.filhos} contas={contasOpcoes} qtd={p.qtd} href={p.href} motivo={p.motivo} />
                    )}
                    <Link href={p.href} className="md:hidden inline-block rounded-full bg-ps-navy text-white text-xs font-medium px-3 py-1.5">
                      {p.acao}
                    </Link>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* monitoramento */}
      <section className="bg-white rounded-ps border border-ps-navy/10 shadow-ps-sm">
        <h2 className="px-4 py-3 border-b border-ps-navy/10 text-sm font-semibold text-ps-ink">Monitoramento operacional</h2>
        <ul className="divide-y divide-ps-navy/5">
          {linhasMonitor.map((l) => (
            <li key={l.nome} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
              <span className="w-36 font-medium text-ps-ink">{l.nome}</span>
              <span
                className={`inline-flex items-center gap-1.5 ${
                  l.tom === "critico" ? "text-red-700" : l.tom === "atencao" ? "text-amber-700" : l.tom === "ok" ? "text-green-700" : "text-ps-muted"
                }`}
              >
                <span aria-hidden="true">{l.tom === "critico" ? "●" : l.tom === "atencao" ? "▲" : l.tom === "ok" ? "✓" : "○"}</span>
                {l.status}
              </span>
              <span className="text-xs text-ps-muted">{l.ref}</span>
              <Link href={l.href} className="ml-auto text-xs text-ps-navy underline">
                Abrir módulo
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-xs text-ps-muted">
        A fila é calculada a cada abertura a partir dos registros; a pendência sai quando o registro muda de estado. A marca ⚑ é só sugestão a partir do extrato importado: nada é baixado sem a sua confirmação. Datas no fuso de Brasília.
      </p>
    </div>
  );
}

function Kpi({
  href,
  ativo,
  rotulo,
  valor,
  sec,
  tom,
  indisp,
}: {
  href: string;
  ativo: boolean;
  rotulo: string;
  valor: string;
  sec: string;
  tom: "ok" | "atencao" | "critico";
  indisp: boolean;
}) {
  const borda = tom === "critico" ? "border-t-red-500" : tom === "atencao" ? "border-t-amber-500" : "border-t-green-500";
  const marca = tom === "critico" ? "● urgente" : tom === "atencao" ? "▲ atenção" : "✓ em dia";
  return (
    <Link
      href={href}
      aria-current={ativo ? "true" : undefined}
      className={`block min-h-[84px] rounded-ps bg-white border border-ps-navy/10 border-t-4 ${borda} shadow-ps-sm px-4 py-3 hover:bg-ps-bg-2/40 ${ativo ? "ring-2 ring-ps-navy" : ""}`}
    >
      <p className="text-[11px] uppercase tracking-[0.1em] text-ps-muted font-medium">{rotulo}</p>
      {indisp ? (
        <p className="mt-2 text-sm text-ps-muted">Não foi possível verificar</p>
      ) : (
        <>
          <p className="mt-1 text-[20px] font-bold tabular-nums text-ps-ink leading-tight whitespace-nowrap">{valor}</p>
          <p className="mt-0.5 text-xs text-ps-muted">{sec} · {marca.slice(2)}</p>
        </>
      )}
    </Link>
  );
}
