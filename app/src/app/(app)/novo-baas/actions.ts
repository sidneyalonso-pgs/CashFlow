"use server";

import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import { avisarSlack, brl, dataBR } from "@/lib/slack";
import { PRODUTOS_REPASSE, TRATAMENTOS, type ContaRecebimento, type FaixaMes, type Repasse, type Taxas } from "./produtos";

export type ParcelaInput = { valor: string; vencimento: string };

const BUCKET = "contratos-baas";
const LIMITE_PARCELAS_POR_HORA = 60;

async function usuarioAutorizado() {
  const sessao = createClient();
  const { data: { user } } = await sessao.auth.getUser();
  if (!user) return null;
  const { data: perfil } = await sessao.from("profiles").select("role, full_name").eq("id", user.id).single();
  if (perfil?.role !== "comercial" && perfil?.role !== "administrador") return null;
  return { user, nome: (perfil.full_name || user.email || "").trim().slice(0, 120) };
}

/** Contas que recebem o Pix do setup — lidas do banco, visíveis só para comercial e administrador. */
export async function listarContasRecebimento(): Promise<ContaRecebimento[]> {
  if (!(await usuarioAutorizado())) return [];
  const { data } = await createServiceRoleClient().from("baas_contas_recebimento").select("id, rotulo, banco, cnpj, agencia, conta, chave_pix").eq("ativo", true).order("rotulo");
  return (data ?? []) as ContaRecebimento[];
}

/** Gera uma URL de upload de uso único para o PDF do contrato (o navegador envia direto ao Storage). */
export async function prepararUploadContrato(ext: "pdf" | "png" | "jpg" = "pdf"): Promise<{ error: string | null; path?: string; token?: string }> {
  if (!(await usuarioAutorizado())) return { error: "Sessão expirada. Entre novamente." };
  if (!["pdf", "png", "jpg"].includes(ext)) return { error: "Tipo de arquivo inválido." };
  const path = `${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${ext}`;
  const { data, error } = await createServiceRoleClient().storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return { error: "Não foi possível preparar o envio do contrato." };
  return { error: null, path, token: data.token };
}

function faixasValidas(label: string, faixas: FaixaMes[]): { error?: string; ok?: { de: number; ate: number | null; valor: number }[] } {
  const out: { de: number; ate: number | null; valor: number }[] = [];
  for (const f of faixas) {
    if (f.de === "" && f.ate === "" && f.valor === "") continue;
    const de = Number(f.de), ate = f.ate === "" ? null : Number(f.ate), valor = Number(String(f.valor).replace(",", "."));
    if (!Number.isInteger(de) || de < 1 || (ate !== null && (!Number.isInteger(ate) || ate < de)) || !Number.isFinite(valor) || valor < 0)
      return { error: `${label}: confira os meses e o valor de cada faixa.` };
    out.push({ de, ate, valor });
  }
  return { ok: out };
}

/**
 * Formulário do comercial: só GRAVA. Quem envia é o usuário logado; as parcelas entram como
 * "aguardando conferência" — sem efeito financeiro nem cadastro no Faturamento até o financeiro confirmar.
 */
export async function enviarContratoBaaS(input: {
  /** "baas" = contrato BaaS (com mensalidade); "setup" = cliente fora do BaaS, só cobrança de setup. */
  tipo?: "baas" | "setup";
  cliente_nome: string; cliente_cnpj: string; num_conta: string; observacao: string;
  anexo_path: string;
  inicio_cobranca: string; // YYYY-MM
  master: FaixaMes[]; sub: FaixaMes[]; taxa_abertura: string; taxas: Taxas;
  pagamento: { tipo: "conta" | "pix"; destino: string };
  tem_introducer: boolean; introducer_nome: string; introducer_cnpj: string; repasses: Repasse[];
  parcelas: ParcelaInput[];
}): Promise<{ error: string | null; codigo?: string; conta?: ContaRecebimento }> {
  const autor = await usuarioAutorizado();
  if (!autor) return { error: "Sessão expirada. Entre novamente." };

  const cliente = input.cliente_nome.trim().slice(0, 200);
  const cnpj = input.cliente_cnpj.trim().slice(0, 30);
  if (!cliente || !cnpj) return { error: "Informe a razão social e o CNPJ do cliente." };
  const pg = input.pagamento;
  if (pg.tipo === "pix") {
    if (!/^[0-9a-f-]{36}$/.test(pg.destino)) return { error: "Informe para qual conta da PagSmile o cliente fará o Pix." };
  } else if (!input.num_conta.trim()) return { error: "Informe o nº da conta a debitar, ou marque que o cliente não tem conta cadastrada." };
  if (!input.anexo_path || !/^\d{4}-\d{2}\/[0-9a-f-]{36}\.pdf$/.test(input.anexo_path)) return { error: "Anexe o PDF do contrato." };
  const tipo = input.tipo === "setup" ? "setup" : "baas";
  let m: ReturnType<typeof faixasValidas> = { ok: [] };
  let s: ReturnType<typeof faixasValidas> = { ok: [] };
  if (tipo === "baas") {
    if (!/^\d{4}-\d{2}$/.test(input.inicio_cobranca)) return { error: "Informe o mês de início da cobrança." };
    m = faixasValidas("Mensalidade da conta Master", input.master);
    if (m.error) return { error: m.error };
    s = faixasValidas("Mensalidade das subcontas", input.sub);
    if (s.error) return { error: s.error };
    if (!m.ok!.length) return { error: "Informe ao menos um período da mensalidade da conta Master." };
  }
  const taxa = input.taxa_abertura === "" ? 0 : Number(String(input.taxa_abertura).replace(",", "."));
  if (!Number.isFinite(taxa) || taxa < 0) return { error: "Taxa de abertura inválida." };

  // taxas por transação: valor + o que fazer com ela (evita faturar duas vezes)
  const taxasOk: Record<string, { valor: number; trat: string; mes: string | null }> = {};
  for (const k of ["pix_in", "pix_out", "ted"] as const) {
    const t = input.taxas?.[k];
    const valor = t?.valor === "" || t?.valor == null ? 0 : Number(String(t.valor).replace(",", "."));
    if (!t || !TRATAMENTOS[t.trat] || !Number.isFinite(valor) || valor < 0 || valor > 1e6) return { error: "Confira as taxas de Pix e TED (valor e tratamento)." };
    if (t.trat === "depois" && !/^\d{4}-\d{2}$/.test(t.mes)) return { error: "Taxa marcada como \"cobrar depois\": informe a partir de qual mês." };
    taxasOk[k] = { valor, trat: t.trat, mes: t.trat === "depois" ? t.mes : null };
  }

  let introducer: { nome: string; cnpj: string; repasses: { produto: string; perc: number }[] } | null = null;
  if (input.tem_introducer) {
    const nome = input.introducer_nome.trim().slice(0, 200);
    if (!nome) return { error: "Informe o nome do introducer." };
    const reps = input.repasses.filter((r) => r.produto || r.perc !== "");
    if (!reps.length) return { error: "Informe o % do introducer e sobre qual produto." };
    const lista: { produto: string; perc: number }[] = [];
    for (const r of reps) {
      const perc = Number(String(r.perc).replace(",", "."));
      if (!PRODUTOS_REPASSE[r.produto] || !Number.isFinite(perc) || perc <= 0 || perc > 100) return { error: "Confira o produto e o % de cada repasse (entre 0 e 100)." };
      lista.push({ produto: r.produto, perc });
    }
    introducer = { nome, cnpj: input.introducer_cnpj.trim().slice(0, 30), repasses: lista };
  }

  const parcelas = input.parcelas.slice(0, 24).map((p, i) => ({ n: i + 1, valor: Number(String(p.valor).replace(",", ".")), vencimento: p.vencimento }));
  if (parcelas.length === 0) return { error: "Informe ao menos uma parcela de setup." };
  const hoje = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const limite = new Date(Date.now() + 3 * 365 * 86400000).toISOString().slice(0, 10);
  for (const p of parcelas) {
    if (!Number.isFinite(p.valor) || p.valor <= 0 || p.valor > 1e9) return { error: `Parcela ${p.n}: valor inválido.` };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.vencimento) || p.vencimento < hoje || p.vencimento > limite)
      return { error: `Parcela ${p.n}: data inválida (use uma data futura).` };
  }

  const supabase = createServiceRoleClient();
  let destinoRotulo = "";
  let contaPix: ContaRecebimento | undefined;
  if (pg.tipo === "pix") {
    const { data: conta } = await supabase.from("baas_contas_recebimento").select("id, rotulo, banco, cnpj, agencia, conta, chave_pix").eq("id", pg.destino).eq("ativo", true).maybeSingle();
    if (!conta) return { error: "Conta de recebimento inválida." };
    destinoRotulo = conta.rotulo;
    contaPix = conta as ContaRecebimento;
  }
  const desde = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await supabase.from("setup_parcelas").select("id", { count: "exact", head: true }).gte("created_at", desde);
  if ((count ?? 0) + parcelas.length > LIMITE_PARCELAS_POR_HORA) return { error: "Muitos envios em pouco tempo. Tente novamente em alguns minutos." };

  const contratoDados = { tipo, pagamento: pg.tipo === "pix" ? { tipo: "pix", destino: pg.destino, destino_rotulo: destinoRotulo } : { tipo: "conta" }, inicio_cobranca: tipo === "baas" ? input.inicio_cobranca : null, master: m.ok, sub: s.ok, taxa_abertura: taxa, taxas: taxasOk, introducer };
  const codigo = `BAAS-${hoje.replace(/-/g, "")}-${randomUUID().slice(0, 4).toUpperCase()}`;
  const { error } = await supabase.from("setup_parcelas").insert(
    parcelas.map((p) => ({
      contrato_codigo: codigo, cliente_nome: cliente, cliente_cnpj: cnpj,
      num_conta: input.num_conta.trim().slice(0, 30) || null,
      parcela_num: p.n, parcelas_total: parcelas.length, valor: p.valor, vencimento: p.vencimento,
      comercial: autor.nome, comercial_email: autor.user.email ?? null,
      anexo_path: input.anexo_path, contrato_dados: contratoDados,
      observacao: input.observacao.trim().slice(0, 1000) || null,
    }))
  );
  if (error) return { error: "Não foi possível registrar. Tente novamente ou avise o financeiro." };

  const total = parcelas.reduce((s, p) => s + p.valor, 0);
  await avisarSlack(
    (tipo === "setup" ? `:package: *Nova solicitação de SETUP (cliente fora do BaaS) aguardando conferência* — ${cliente}\n` : `:inbox_tray: *Novo contrato BaaS aguardando conferência* — ${cliente}\n`) +
      `Setup ${brl(total)} em ${parcelas.length} parcela(s): ` + parcelas.map((p) => `${brl(p.valor)} em ${dataBR(p.vencimento)}`).join(" · ") +
      `\nPagamento: ${pg.tipo === "pix" ? "Pix na " + destinoRotulo : "débito em conta"} · Introducer: ${introducer ? introducer.nome : "não"} · Comercial: ${autor.nome} · Contrato ${codigo}`
  );
  return { error: null, codigo, conta: contaPix };
}

/** Lançamentos de Pix do próprio comercial, ainda abertos, para ele anexar o comprovante depois. */
export async function listarMeusLancamentos() {
  const autor = await usuarioAutorizado();
  if (!autor) return [];
  const { data } = await createServiceRoleClient().from("setup_parcelas")
    .select("id, contrato_codigo, cliente_nome, parcela_num, parcelas_total, valor, vencimento, status, comprovante_em, contrato_dados")
    .eq("comercial_email", autor.user.email ?? "").in("status", ["aguardando_conferencia", "provisionada"]).order("vencimento");
  return (data ?? []).filter((p: any) => p.contrato_dados?.pagamento?.tipo === "pix");
}

/** O comercial anexa o comprovante do Pix de uma parcela; o financeiro é avisado no Slack para localizar e dar baixa. */
export async function anexarComprovante(parcelaId: string, paths: string[]): Promise<{ error: string | null }> {
  const autor = await usuarioAutorizado();
  if (!autor) return { error: "Sessão expirada. Entre novamente." };
  if (!paths.length || paths.length > 5 || paths.some((c) => !/^\d{4}-\d{2}\/[0-9a-f-]{36}\.(pdf|png|jpg)$/.test(c))) return { error: "Anexe de 1 a 5 comprovantes." };
  const supabase = createServiceRoleClient();
  const { data: p } = await supabase.from("setup_parcelas").select("*").eq("id", parcelaId).maybeSingle();
  if (!p || p.comercial_email !== (autor.user.email ?? "") || p.contrato_dados?.pagamento?.tipo !== "pix") return { error: "Lançamento não encontrado." };
  if (p.status !== "aguardando_conferencia" && p.status !== "provisionada") return { error: "Este lançamento já foi encerrado." };
  const { error } = await supabase.from("setup_parcelas").update({ comprovante_paths: paths, comprovante_em: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", parcelaId);
  if (error) return { error: "Não foi possível registrar o comprovante." };
  await avisarSlack(`:receipt: *Comprovante de Pix enviado* — ${p.cliente_nome}, parcela ${p.parcela_num}/${p.parcelas_total}: ${brl(Number(p.valor))} (previsto ${dataBR(p.vencimento)}). Localize o recebimento no extrato e dê baixa em Débitos de setup. Comercial: ${autor.nome}`);
  return { error: null };
}
