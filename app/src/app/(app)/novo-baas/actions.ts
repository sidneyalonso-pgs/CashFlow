"use server";

import { randomUUID } from "crypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceRoleClient } from "@/lib/supabase/serviceRole";
import { avisarSlack, brl, dataBR } from "@/lib/slack";
import { PRODUTOS_REPASSE, type ContaRecebimento, type FaixaMes, type Repasse } from "./produtos";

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
  cliente_nome: string; cliente_cnpj: string; num_conta: string; observacao: string;
  anexo_path: string;
  inicio_cobranca: string; // YYYY-MM
  master: FaixaMes[]; sub: FaixaMes[]; taxa_abertura: string;
  pagamento: { tipo: "conta" | "pix"; destino: string; comprovantes: string[] };
  tem_introducer: boolean; introducer_nome: string; introducer_cnpj: string; repasses: Repasse[];
  parcelas: ParcelaInput[];
}): Promise<{ error: string | null; codigo?: string }> {
  const autor = await usuarioAutorizado();
  if (!autor) return { error: "Sessão expirada. Entre novamente." };

  const cliente = input.cliente_nome.trim().slice(0, 200);
  const cnpj = input.cliente_cnpj.trim().slice(0, 30);
  if (!cliente || !cnpj) return { error: "Informe a razão social e o CNPJ do cliente." };
  const pg = input.pagamento;
  if (pg.tipo === "pix") {
    if (!/^[0-9a-f-]{36}$/.test(pg.destino)) return { error: "Informe em qual conta da PagSmile o cliente pagou o Pix." };
    if (!pg.comprovantes.length || pg.comprovantes.length > 5 || pg.comprovantes.some((c) => !/^\d{4}-\d{2}\/[0-9a-f-]{36}\.(pdf|png|jpg)$/.test(c))) return { error: "Anexe o comprovante do Pix (até 5 arquivos)." };
  } else if (!input.num_conta.trim()) return { error: "Informe o nº da conta a debitar, ou marque que o cliente não tem conta cadastrada." };
  if (!input.anexo_path || !/^\d{4}-\d{2}\/[0-9a-f-]{36}\.pdf$/.test(input.anexo_path)) return { error: "Anexe o PDF do contrato." };
  if (!/^\d{4}-\d{2}$/.test(input.inicio_cobranca)) return { error: "Informe o mês de início da cobrança." };

  const m = faixasValidas("Mensalidade da conta Master", input.master);
  if (m.error) return { error: m.error };
  const s = faixasValidas("Mensalidade das subcontas", input.sub);
  if (s.error) return { error: s.error };
  if (!m.ok!.length) return { error: "Informe ao menos uma faixa da mensalidade da conta Master." };
  const taxa = input.taxa_abertura === "" ? 0 : Number(String(input.taxa_abertura).replace(",", "."));
  if (!Number.isFinite(taxa) || taxa < 0) return { error: "Taxa de abertura inválida." };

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
  const desdePix = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10);
  for (const p of parcelas) {
    if (!Number.isFinite(p.valor) || p.valor <= 0 || p.valor > 1e9) return { error: `Parcela ${p.n}: valor inválido.` };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.vencimento) || p.vencimento < (pg.tipo === "pix" ? desdePix : hoje) || p.vencimento > limite)
      return { error: `Parcela ${p.n}: data inválida${pg.tipo === "pix" ? "" : " (use uma data futura)"}.` };
  }

  const supabase = createServiceRoleClient();
  let destinoRotulo = "";
  if (pg.tipo === "pix") {
    const { data: conta } = await supabase.from("baas_contas_recebimento").select("rotulo").eq("id", pg.destino).eq("ativo", true).maybeSingle();
    if (!conta) return { error: "Conta de recebimento inválida." };
    destinoRotulo = conta.rotulo;
  }
  const desde = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await supabase.from("setup_parcelas").select("id", { count: "exact", head: true }).gte("created_at", desde);
  if ((count ?? 0) + parcelas.length > LIMITE_PARCELAS_POR_HORA) return { error: "Muitos envios em pouco tempo. Tente novamente em alguns minutos." };

  const contratoDados = { pagamento: pg.tipo === "pix" ? { tipo: "pix", destino: pg.destino, destino_rotulo: destinoRotulo, comprovantes: pg.comprovantes } : { tipo: "conta" }, inicio_cobranca: input.inicio_cobranca, master: m.ok, sub: s.ok, taxa_abertura: taxa, introducer };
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
    `:inbox_tray: *Novo BaaS aguardando conferência* — ${cliente}\n` +
      `Setup ${brl(total)} em ${parcelas.length} parcela(s): ` + parcelas.map((p) => `${brl(p.valor)} em ${dataBR(p.vencimento)}`).join(" · ") +
      `\nPagamento: ${pg.tipo === "pix" ? "Pix na " + destinoRotulo : "débito em conta"} · Introducer: ${introducer ? introducer.nome : "não"} · Comercial: ${autor.nome} · Contrato ${codigo}`
  );
  return { error: null, codigo };
}
