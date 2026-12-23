import type { MovimentoFluxo } from "./fluxoCaixaRelatorio";

/**
 * Monta o quadro "Fluxo de caixa semanal": semanas de segunda a domingo, cortadas no período, com as
 * entradas e despesas agrupadas nas linhas do relatório gerencial. Contas em centavos inteiros.
 * Na despesa, a linha vem primeiro da categoria do cadastro do fornecedor e, sem ela, da categoria
 * do lançamento.
 */

export type Semana = { de: string; ate: string };
export type LinhaSemanal = { rotulo: string; valores: number[]; total: number; projetada?: boolean };
export type FluxoSemanal = {
  semanas: Semana[];
  saldoInicial: number[];
  entradas: LinhaSemanal;
  linhasEntrada: LinhaSemanal[];
  despesas: LinhaSemanal;
  linhasDespesa: LinhaSemanal[];
  movimentacoes: LinhaSemanal | null; // transferências e investimentos (só quando existem)
  resultado: LinhaSemanal;
  saldoFinal: number[];
  atrasado: { entradas: number; saidas: number };
};

const ENTRADAS = ["Tarifa automático", "Remun. PI + CCME", "Receita mensalidade"];
const DESPESAS = [
  "Impostos", "RH", "Tecnologia", "Jurídico", "Facilities", "Consórcio", "Perda Judicial", "Condomínio",
  "Processo de devolução RDR", "Marketing", "Controladoria", "Cyber", "Outros", "Repasse agendado",
];

const sem = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function linhaEntrada(m: MovimentoFluxo): string {
  const d = sem(m.descricao);
  const c = sem(m.categoria ?? "");
  if (/fee[ _]?(pix|ted|tef|onboarding)/.test(`${d} ${c}`)) return ENTRADAS[0];
  if (/(remuneracao|rem[ _.]|rendimento)[^|]*(spi|ccme|\bpi\b)/.test(`${d} | ${c}`)) return ENTRADAS[1];
  if (/mensalidade/.test(`${d} ${c}`)) return ENTRADAS[2];
  return "Outras receitas";
}

export function linhaDespesa(m: MovimentoFluxo): { rotulo: string; projetada: boolean } {
  const d = sem(m.descricao);
  const f = sem(m.contraparte);
  const cat = sem(m.categoria ?? "");
  const c = sem(m.categoriaFornecedor || m.categoria || "");
  const projecao = /^projecao\b.*repasse\s+(.+)$/.exec(d);
  if (projecao) return { rotulo: `Repasse projetado: ${m.descricao.replace(/^.*?Repasse\s+/i, "")}`, projetada: true };
  const fixa = (rotulo: string) => ({ rotulo, projetada: false });
  if (cat.includes("repasse") || /^repasse\b/.test(d)) return fixa("Repasse agendado");
  if (/\brdr\b/.test(d)) return fixa("Processo de devolução RDR");
  if (/judicial/.test(`${d} ${f} ${cat}`)) return fixa("Perda Judicial");
  if (/consorcio/.test(`${f} ${d}`)) return fixa("Consórcio");
  if (/condominio/.test(f)) return fixa("Condomínio");
  if (/perallis/.test(f)) return fixa("Cyber");
  if (/imposto|irpj|csll/.test(c)) return fixa("Impostos");
  if (/^(rh|pj)$|folha/.test(c)) return fixa("RH");
  if (c === "tecnologia") return fixa("Tecnologia");
  if (c === "juridico") return fixa("Jurídico");
  if (c === "marketing") return fixa("Marketing");
  if (/auditoria|contabilidade/.test(c)) return fixa("Controladoria");
  if (/opea|goodstorage|jardim e macedo|telefonica|claro|vogel|telecom|braslimpo|casa de paes/.test(f)) return fixa("Facilities");
  return fixa("Outros");
}

const maisDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export function semanasDoPeriodo(de: string, ate: string): Semana[] {
  const out: Semana[] = [];
  let ini = de;
  while (ini <= ate && out.length < 14) {
    const diaSemana = new Date(`${ini}T12:00:00Z`).getUTCDay(); // 0 = domingo
    const domingo = maisDias(ini, (7 - diaSemana) % 7);
    out.push({ de: ini, ate: domingo < ate ? domingo : ate });
    ini = maisDias(domingo, 1);
  }
  return out;
}

export function montaFluxoSemanal(movimentos: MovimentoFluxo[], saldoInicial: number, de: string, ate: string): FluxoSemanal {
  const semanas = semanasDoPeriodo(de, ate);
  const n = semanas.length;
  const zeros = () => new Array<number>(n).fill(0);
  const entradas = new Map<string, number[]>(ENTRADAS.map((r) => [r, zeros()]));
  const despesas = new Map<string, number[]>(DESPESAS.map((r) => [r, zeros()]));
  const projetadas = new Set<string>();
  const outros = zeros();
  const atrasado = { entradas: 0, saidas: 0 };
  const soma = (mapa: Map<string, number[]>, rotulo: string, i: number, v: number) => {
    if (!mapa.has(rotulo)) mapa.set(rotulo, zeros());
    mapa.get(rotulo)![i] += v;
  };

  for (const m of movimentos) {
    const i = semanas.findIndex((s) => m.data >= s.de && m.data <= s.ate);
    if (i < 0) continue;
    const ent = Math.round(m.entrada * 100);
    const sai = Math.round(m.saida * 100);
    if (m.status === "Atrasado") {
      atrasado.entradas += ent / 100;
      atrasado.saidas += sai / 100;
    }
    if (m.origem === "Receita") soma(entradas, linhaEntrada(m), i, ent);
    else if (m.origem === "Pagamento") {
      const l = linhaDespesa(m);
      if (l.projetada) projetadas.add(l.rotulo);
      soma(despesas, l.rotulo, i, sai);
    } else outros[i] += ent - sai;
  }

  const linha = (rotulo: string, v: number[], projetada = false): LinhaSemanal => ({
    rotulo,
    valores: v.map((x) => x / 100),
    total: v.reduce((a, b) => a + b, 0) / 100,
    projetada,
  });
  const somaMapa = (mapa: Map<string, number[]>) =>
    Array.from(mapa.values()).reduce((a, v) => a.map((x, i) => x + v[i]), zeros());

  const totEnt = somaMapa(entradas);
  const totDes = somaMapa(despesas);
  const res = totEnt.map((x, i) => x - totDes[i] + outros[i]);
  const ini: number[] = [];
  const fim: number[] = [];
  let saldo = Math.round(saldoInicial * 100);
  for (let i = 0; i < n; i++) {
    ini.push(saldo / 100);
    saldo += res[i];
    fim.push(saldo / 100);
  }

  return {
    semanas,
    saldoInicial: ini,
    entradas: linha("(+) Entradas", totEnt),
    linhasEntrada: Array.from(entradas, ([r, v]) => linha(r, v)),
    despesas: linha("(−) Despesas", totDes),
    linhasDespesa: Array.from(despesas, ([r, v]) => linha(r, v, projetadas.has(r))),
    movimentacoes: outros.some((x) => x !== 0) ? linha("Transferências e investimentos", outros) : null,
    resultado: linha("Resultado", res),
    saldoFinal: fim,
    atrasado,
  };
}
