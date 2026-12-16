"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import {
  COMPONENTES,
  ORIGEM_APURADA,
  ORIGEM_PROJECAO,
  horizonteProjecao,
  hojeBR,
  mesesEntre,
  proximoDiaUtil,
  ehDiaUtil,
  r2,
  totalDe,
  type CompKey,
} from "@/lib/calculations/centralPiloto";
import { planejarProjecao } from "./projecao";

type ReceitaDiaInput = {
  company_id: string;
  /** data de REFERÊNCIA: o dia a que a receita se refere (competência da DRE) */
  data: string;
  /** data de APURAÇÃO: o dia em que o dinheiro cai na conta (caixa, Receitas, Cash Flow) */
  data_apuracao: string;
  fee_pix: number | null;
  fee_ted: number | null;
  fee_tef: number | null;
  fee_onboarding: number | null;
  rem_spi: number | null;
  rem_ccme: number | null;
  bank_account_id: string | null;
};

type Svc = ReturnType<typeof createServiceRoleClient>;

function dataBR(iso: string) {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Categoria de cada tipo, pelo nome (a categoria É o tipo: Fee Pix, Fee TED, Remuneração Conta PI...). */
async function carregarCategorias(svc: Svc): Promise<{ porNome: Map<string, string>; faltando: string[] }> {
  const nomes = COMPONENTES.map((c) => c.label);
  const { data } = await svc.from("categories").select("id, name").in("name", nomes);
  const porNome = new Map<string, string>((data ?? []).map((c: any) => [c.name, c.id]));
  return { porNome, faltando: nomes.filter((n) => !porNome.has(n)) };
}

/** Tira do ar uma receita ligada à Central: remove a baixa e cancela. */
async function cancelarReceita(svc: Svc, revenueId: string) {
  await svc.from("revenue_realizations").delete().eq("revenue_id", revenueId);
  await svc.from("revenues").update({ status: "cancelada" }).eq("id", revenueId);
}

/**
 * Mantém UMA receita recebida por tipo e por dia de referência. Cada tipo tem a sua categoria; o
 * caixa (expected_date/realized_date) é a data de APURAÇÃO e a competência é a de REFERÊNCIA.
 * As receitas que caem juntas no banco (mesma apuração e banco) são agrupadas na conciliação.
 */
async function sincronizarReceitasDoDia(
  svc: Svc,
  companyId: string,
  referencia: string,
  apuracao: string,
  bankId: string | null,
  valores: Record<CompKey, number>,
  categorias: Map<string, string>
): Promise<{ error?: string }> {
  const { data: existentes } = await svc
    .from("revenues")
    .select("id, componente")
    .eq("company_id", companyId)
    .eq("origem", ORIGEM_APURADA)
    .eq("competence_date", referencia)
    .is("deleted_at", null);
  const porComponente = new Map<string, string>();
  for (const r of (existentes ?? []) as any[]) if (r.componente && !porComponente.has(r.componente)) porComponente.set(r.componente, r.id);

  for (const c of COMPONENTES) {
    const valor = valores[c.key];
    const idExistente = porComponente.get(c.key) ?? null;

    if (valor <= 0 || !bankId) {
      if (idExistente) await cancelarReceita(svc, idExistente);
      continue;
    }

    const campos = {
      description: `${c.label} — ${dataBR(apuracao)} (ref. ${dataBR(referencia)})`,
      expected_amount: valor,
      realized_amount: valor,
      expected_date: apuracao,
      realized_date: apuracao,
      competence_date: referencia,
      receiving_bank_account_id: bankId,
      category_id: categorias.get(c.label) ?? null,
      status: "recebida",
      origem: ORIGEM_APURADA,
      componente: c.key,
    };

    let revenueId = idExistente;
    if (revenueId) {
      const { error } = await svc.from("revenues").update({ ...campos, deleted_at: null }).eq("id", revenueId);
      if (error) return { error: `${c.label}: ${error.message}` };
    } else {
      const { data: rev, error } = await svc
        .from("revenues")
        .insert({ company_id: companyId, probability_pct: 100, ...campos })
        .select("id")
        .single();
      if (error || !rev) return { error: `${c.label}: ${error?.message ?? "não foi possível criar"}` };
      revenueId = rev.id as string;
    }

    const { error: realErr } = await svc
      .from("revenue_realizations")
      .upsert({ revenue_id: revenueId, amount: valor, received_at: apuracao, bank_account_id: bankId }, { onConflict: "revenue_id" });
    if (realErr) return { error: `${c.label}: ${realErr.message}` };
  }
  return {};
}

/**
 * Recalcula a projeção do restante do mês de refData: apaga as projeções daquele mês de referência
 * e cria de novo uma receita ESTIMADA por tipo e por dia de referência (média das 3 últimas
 * apurações), com o caixa no primeiro dia útil seguinte, no banco da última apuração.
 * Nunca cria baixa: projeção é só previsão.
 */
async function recalcularProjecao(
  svc: Svc,
  supabase: ReturnType<typeof createClient>,
  companyId: string,
  refData: string,
  categorias: Map<string, string>
) {
  const mesIni = refData.slice(0, 7);
  // do mês de refData até o horizonte: todos os meses são refeitos com a média atual
  for (const mesRef of mesesEntre(mesIni, horizonteProjecao())) {
    // apaga pelo mês de REFERÊNCIA, não pela data do caixa: a referência do fim do mês cai no mês seguinte
    await svc.from("revenues").delete().eq("company_id", companyId).eq("origem", ORIGEM_PROJECAO).eq("origem_ref", mesRef);

    const plano = await planejarProjecao(supabase, companyId, mesRef === mesIni ? refData : `${mesRef}-01`, hojeBR());
    if (!plano) continue;

    const linhas = plano.dias.flatMap((dia) =>
      COMPONENTES.filter((c) => dia.valores[c.key] > 0).map((c) => ({
        company_id: companyId,
        description: `Projeção ${c.label} — ${dataBR(dia.apuracao)} (ref. ${dataBR(dia.referencia)})`,
        expected_amount: dia.valores[c.key],
        expected_date: dia.apuracao,
        competence_date: dia.referencia,
        componente: c.key,
        receiving_bank_account_id: plano.bankAccountId,
        category_id: categorias.get(c.label) ?? null,
        probability_pct: 100,
        status: "estimada",
        origem: ORIGEM_PROJECAO,
        origem_ref: mesRef,
        notes: "Média por tipo das 3 últimas apurações da Central Piloto, no primeiro dia útil seguinte à referência.",
      }))
    );
    if (linhas.length > 0) await svc.from("revenues").insert(linhas);
  }
}

/** Refaz a projeção de hoje até o horizonte (dezembro), sem precisar lançar um dia novo. */
export async function recalcularProjecaoCentral(companyId: string) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado." };
  const { data: perfil } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!perfil || !["administrador", "tesouraria"].includes(perfil.role as string)) return { error: "Sem permissão." };
  if (!companyId) return { error: "Empresa não informada." };

  const svc = createServiceRoleClient();
  const { porNome, faltando } = await carregarCategorias(svc);
  if (faltando.length > 0) return { error: `Categorias não encontradas: ${faltando.join(", ")}.` };

  await recalcularProjecao(svc, supabase, companyId, hojeBR(), porNome);
  revalidatePath("/operacoes/central-piloto");
  revalidatePath("/receitas");
  revalidatePath("/cash-flow");
  revalidatePath("/cash-flow/detalhado");
  revalidatePath("/fpa/dre");
  return { error: null };
}

/**
 * Salva a receita de um dia de REFERÊNCIA da Central Piloto: Fee Pix, Fee TED, Fee Onboarding,
 * Remuneração Conta PI, Remuneração CCME, data de APURAÇÃO e banco de recebimento. Cada tipo vira
 * uma receita recebida na sua categoria (Receitas e Cash Flow, no dia em que o dinheiro cai na
 * conta), e o restante do mês é projetado. Na conciliação, as receitas que caíram juntas aparecem
 * numa linha só, com a soma.
 *
 * A escrita em `revenues` usa o client de service role de propósito: o papel "piloto" só tem
 * permissão de escrita na tabela da Central Piloto (RLS), não em Receitas — é este server action,
 * e só ele, que faz a ponte.
 */
export async function saveReceitaDia(input: ReceitaDiaInput, opts?: { pularProjecao?: boolean }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado." };

  const { data: perfil } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!perfil || !["administrador", "tesouraria", "piloto"].includes(perfil.role as string)) {
    return { error: "Sem permissão para lançar na Central Piloto." };
  }

  if (!input.company_id || !ISO.test(input.data)) return { error: "Empresa e data de referência são obrigatórios." };
  if (!ISO.test(input.data_apuracao)) return { error: "Informe a data de apuração (o dia em que o dinheiro caiu na conta)." };
  const hoje = hojeBR();
  // receita lançada é dinheiro recebido: nenhuma das duas datas pode ser futura (o futuro é projeção)
  if (input.data > hoje || input.data_apuracao > hoje) {
    return { error: "Não é possível lançar em data futura. O restante do mês é projetado automaticamente." };
  }
  if (input.data_apuracao < input.data) return { error: "A data de apuração não pode ser anterior à data de referência." };

  const valores = {} as Record<CompKey, number>;
  for (const c of COMPONENTES) {
    const v = Number(input[c.key] ?? 0);
    if (!Number.isFinite(v) || v < 0) return { error: `${c.label}: valor inválido.` };
    valores[c.key] = r2(v);
  }
  const total = totalDe(valores);
  if (total > 0 && !input.bank_account_id) return { error: "Escolha o banco de recebimento." };

  const svc = createServiceRoleClient();
  const { porNome, faltando } = await carregarCategorias(svc);
  if (faltando.length > 0) return { error: `Categorias não encontradas: ${faltando.join(", ")}.` };

  const { data: existing } = await supabase
    .from("salva_guarda_diario")
    .select("id")
    .eq("company_id", input.company_id)
    .eq("data", input.data)
    .maybeSingle();

  const linha = {
    company_id: input.company_id,
    data: input.data,
    data_apuracao: input.data_apuracao,
    fee_pix: valores.fee_pix || null,
    fee_ted: valores.fee_ted || null,
    fee_tef: valores.fee_tef || null,
    fee_onboarding: valores.fee_onboarding || null,
    remuneracao_spi: valores.rem_spi || null,
    remuneracao_ccme: valores.rem_ccme || null,
    // campos antigos mantidos em dia: o relatório diário e o histórico continuam lendo deles
    fee: r2(valores.fee_pix + valores.fee_ted + valores.fee_tef + valores.fee_onboarding) || null,
    total_apurado: total,
    receipt_bank_account_id: input.bank_account_id,
    fee_bank_account_id: input.bank_account_id,
    remuneracao_spi_bank_account_id: input.bank_account_id,
    remuneracao_ccme_bank_account_id: input.bank_account_id,
    revenue_id: null as string | null,
    fee_revenue_id: null,
    remuneracao_spi_revenue_id: null,
    remuneracao_ccme_revenue_id: null,
    updated_by: user.id,
  };

  const gravar = (l: Record<string, unknown>) =>
    existing
      ? supabase.from("salva_guarda_diario").update(l).eq("id", existing.id)
      : supabase.from("salva_guarda_diario").insert({ ...l, created_by: user.id });
  let { error } = await gravar(linha);
  // migration 0034 (coluna fee_tef) ainda não aplicada: sem TEF no dia, grava sem a coluna em vez de travar o lançamento
  if (error && /fee_tef/i.test(error.message) && !valores.fee_tef) {
    const { fee_tef: _semTef, ...semTef } = linha;
    ({ error } = await gravar(semTef));
  }
  if (error) {
    return {
      error: /column|schema cache/i.test(error.message)
        ? "As migrations 0030 a 0034 ainda não foram aplicadas no banco."
        : error.message,
    };
  }

  const resultado = await sincronizarReceitasDoDia(svc, input.company_id, input.data, input.data_apuracao, input.bank_account_id, valores, porNome);
  if (resultado.error) return { error: resultado.error };

  if (!opts?.pularProjecao) await recalcularProjecao(svc, supabase, input.company_id, input.data, porNome);

  revalidatePath("/operacoes/central-piloto");
  revalidatePath("/receitas");
  revalidatePath("/cash-flow");
  revalidatePath("/cash-flow/detalhado");
  revalidatePath("/fpa/dre");
  revalidatePath("/conciliacao");
  return { error: null };
}


// ───────────── Importação em lote (planilha colada ou arquivo) ─────────────

/** Um dia do arquivo. Campo ausente (undefined/null) = manter o que já está lançado; número = valor do arquivo. */
export type LinhaImportada = {
  data: string; // referência
  data_apuracao?: string | null;
  fee_pix?: number | null;
  fee_ted?: number | null;
  fee_tef?: number | null;
  fee_onboarding?: number | null;
  rem_spi?: number | null;
  rem_ccme?: number | null;
};

export type PreviaLinha = {
  data: string;
  data_apuracao: string;
  status: "novo" | "alterado" | "igual" | "erro";
  mensagem?: string;
  mudancas: Array<{ campo: string; antes: number; depois: number }>;
};

const CAMPO_BANCO: Record<CompKey, string> = {
  fee_pix: "fee_pix",
  fee_ted: "fee_ted",
  fee_tef: "fee_tef",
  fee_onboarding: "fee_onboarding",
  rem_spi: "remuneracao_spi",
  rem_ccme: "remuneracao_ccme",
};

/** Mescla o arquivo com o que já existe e valida; é a mesma regra na prévia e na gravação. */
async function mesclarLinhas(supabase: ReturnType<typeof createClient>, companyId: string, linhas: LinhaImportada[]) {
  const datas = Array.from(new Set(linhas.map((l) => l.data).filter((d) => ISO.test(d))));
  const { data: existentes } = datas.length
    ? await supabase.from("salva_guarda_diario").select("*").eq("company_id", companyId).in("data", datas)
    : { data: [] as any[] };
  const porData = new Map<string, any>((existentes ?? []).map((e: any) => [e.data, e]));
  const hoje = hojeBR();
  const vistos = new Set<string>();

  return linhas.map((l) => {
    const previa: PreviaLinha = { data: l.data, data_apuracao: "", status: "igual", mudancas: [] };
    const erro = (m: string) => ({ previa: { ...previa, status: "erro" as const, mensagem: m }, input: null as any });
    if (!ISO.test(l.data)) return erro("Data de referência inválida.");
    if (vistos.has(l.data)) return erro("Data repetida no arquivo.");
    vistos.add(l.data);
    const ex = porData.get(l.data);
    // caixa só cai em dia útil: apuração informada em fim de semana/feriado (como na planilha da Cabine, que acumula por dia corrido) vai para o próximo dia útil
    const informada = l.data_apuracao && ISO.test(l.data_apuracao) ? l.data_apuracao : null;
    const apuracao = informada ? (ehDiaUtil(informada) ? informada : proximoDiaUtil(informada)) : ex?.data_apuracao ?? proximoDiaUtil(l.data);
    previa.data_apuracao = apuracao;
    if (l.data > hoje || apuracao > hoje) return erro("Data futura: o futuro é projeção, não lançamento.");
    if (apuracao < l.data) return erro("Apuração anterior à referência.");

    const valores = {} as Record<CompKey, number>;
    for (const c of COMPONENTES) {
      const novo = l[c.key];
      const antes = r2(Number(ex?.[CAMPO_BANCO[c.key]] ?? 0));
      if (novo === undefined || novo === null) valores[c.key] = antes;
      else {
        if (!Number.isFinite(novo) || novo < 0) return erro(`${c.label}: valor inválido.`);
        valores[c.key] = r2(novo);
      }
      if (valores[c.key] !== antes) previa.mudancas.push({ campo: c.label, antes, depois: valores[c.key] });
    }
    if (apuracao !== ex?.data_apuracao && ex) previa.mudancas.push({ campo: "Apuração", antes: 0, depois: 0 });
    previa.status = !ex ? "novo" : previa.mudancas.length ? "alterado" : "igual";
    return {
      previa,
      input: {
        company_id: companyId,
        data: l.data,
        data_apuracao: apuracao,
        fee_pix: valores.fee_pix,
        fee_ted: valores.fee_ted,
        fee_tef: valores.fee_tef,
        fee_onboarding: valores.fee_onboarding,
        rem_spi: valores.rem_spi,
        rem_ccme: valores.rem_ccme,
        bank_account_id: ex?.receipt_bank_account_id ?? null,
      } as ReceitaDiaInput,
    };
  });
}

/** Prévia: não grava nada. Diz, dia a dia, o que é novo, o que muda (antes e depois), o que já está igual e o que tem erro. */
export async function previaApuracoes(companyId: string, linhas: LinhaImportada[]): Promise<{ error: string | null; previa: PreviaLinha[] }> {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado.", previa: [] };
  if (linhas.length === 0) return { error: "Nenhuma linha encontrada no arquivo.", previa: [] };
  if (linhas.length > 62) return { error: "Máximo de 62 dias por importação.", previa: [] };
  const m = await mesclarLinhas(supabase, companyId, linhas);
  return { error: null, previa: m.map((x) => x.previa) };
}

/** Grava só as linhas novas ou alteradas e sem erro; refaz a projeção uma única vez no final. Reenviar o mesmo arquivo não muda nada. */
export async function importarApuracoes(companyId: string, bankAccountId: string, linhas: LinhaImportada[]) {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: "Não autenticado.", gravados: 0, ignorados: 0, erros: [] as string[] };
  if (!bankAccountId) return { error: "Escolha o banco de recebimento.", gravados: 0, ignorados: 0, erros: [] as string[] };
  if (linhas.length > 62) return { error: "Máximo de 62 dias por importação.", gravados: 0, ignorados: 0, erros: [] as string[] };

  const m = await mesclarLinhas(supabase, companyId, linhas);
  let gravados = 0;
  let ignorados = 0;
  const erros: string[] = [];
  for (const x of m) {
    if (x.previa.status === "erro") { erros.push(`${x.previa.data}: ${x.previa.mensagem}`); continue; }
    if (x.previa.status === "igual") { ignorados++; continue; }
    const input: ReceitaDiaInput = { ...x.input, bank_account_id: x.input.bank_account_id ?? bankAccountId };
    const r = await saveReceitaDia(input, { pularProjecao: true });
    if (r.error) erros.push(`${x.previa.data}: ${r.error}`);
    else gravados++;
  }

  if (gravados > 0) {
    const svc = createServiceRoleClient();
    const { porNome, faltando } = await carregarCategorias(svc);
    if (faltando.length === 0) await recalcularProjecao(svc, supabase, companyId, hojeBR(), porNome);
    revalidatePath("/operacoes/central-piloto");
    revalidatePath("/receitas");
    revalidatePath("/cash-flow");
    revalidatePath("/cash-flow/detalhado");
    revalidatePath("/fpa/dre");
    revalidatePath("/conciliacao");
  }
  return { error: null, gravados, ignorados, erros };
}
