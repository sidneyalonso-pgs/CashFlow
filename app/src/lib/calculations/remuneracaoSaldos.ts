/**
 * Remuneração de saldos: o saldo de fim de dia do cliente rende o CDI diário e a remuneração
 * é dividida entre a PagSmile e o cliente/parceiro. O CDI só conta em dia útil (sem fim de semana
 * e sem feriado nacional, pelo calendário ANBIMA).
 */

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), em UTC. */
function pascoa(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(ano, mes - 1, dia));
}

const somaDias = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);

/** Feriados nacionais do ano (AAAA-MM-DD): fixos + Carnaval (seg e ter), Sexta-feira Santa e Corpus Christi. */
export function feriadosNacionais(ano: number): Set<string> {
  const fixos = ["01-01", "04-21", "05-01", "09-07", "10-12", "11-02", "11-15", "11-20", "12-25"].map((md) => `${ano}-${md}`);
  const p = pascoa(ano);
  return new Set([...fixos, iso(somaDias(p, -48)), iso(somaDias(p, -47)), iso(somaDias(p, -2)), iso(somaDias(p, 60))]);
}

export function ehDiaUtil(dataIso: string): boolean {
  const d = new Date(`${dataIso}T00:00:00Z`);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !feriadosNacionais(d.getUTCFullYear()).has(dataIso);
}

/** Dias úteis entre duas datas (inclusive), em AAAA-MM-DD. */
export function diasUteis(inicio: string, fim: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || !/^\d{4}-\d{2}-\d{2}$/.test(fim) || inicio > fim) return [];
  const out: string[] = [];
  for (let d = new Date(`${inicio}T00:00:00Z`); iso(d) <= fim; d = somaDias(d, 1)) {
    const s = iso(d);
    if (ehDiaUtil(s)) out.push(s);
  }
  return out;
}

export type DiaSaldo = { data: string; saldo: number };
export type DiaRemuneracao = DiaSaldo & { rem: number };

export type ResultadoSaldos = {
  dias: DiaRemuneracao[];
  /** remuneração total do período (100%): o que o saldo rendeu no CDI contratado */
  bruta: number;
  /** parte do cliente/parceiro: vira o repasse */
  cliente: number;
  /** parte da PagSmile */
  pagsmile: number;
  saldoAtual: number;
};

/**
 * @param cdiDiario CDI do dia em % (ex.: 0,0507880035 = 0,0507880035% ao dia), o mesmo para o período todo
 * @param percCdi % do CDI contratado (100 = 100% do CDI)
 * @param percCliente % da remuneração que fica com o cliente/parceiro
 *
 * A remuneração de cada dia mostrada no demonstrativo é a do cliente, arredondada por linha;
 * os totais são arredondados uma única vez, sobre a soma sem arredondar.
 */
export function calculaRemuneracaoSaldos(dias: DiaSaldo[], cdiDiario: number, percCdi: number, percCliente: number): ResultadoSaldos {
  const taxa = (cdiDiario / 100) * (percCdi / 100);
  const ordenados = [...dias].sort((a, b) => a.data.localeCompare(b.data));
  const brutaRaw = ordenados.reduce((s, d) => s + d.saldo * taxa, 0);
  const clienteRaw = brutaRaw * (percCliente / 100);
  const bruta = round2(brutaRaw);
  const cliente = round2(clienteRaw);
  return {
    dias: ordenados.map((d) => ({ ...d, rem: round2(d.saldo * taxa * (percCliente / 100)) })),
    bruta,
    cliente,
    pagsmile: round2(bruta - cliente),
    saldoAtual: ordenados.length ? ordenados[ordenados.length - 1].saldo : 0,
  };
}

export type ContaSaldos = { conta: string; nome: string; dias: DiaSaldo[] };
export type LinhaConta = { conta: string; nome: string; dias: number; saldo_atual: number; rem_total: number; rem: number };

/** Arredonda cada valor para centavos e ajusta os centavos de resto para a soma bater com o total. */
function distribuiCentavos(valores: number[], totalReais: number): number[] {
  const base = valores.map((x) => Math.floor(x * 100 + 1e-9));
  let faltam = Math.round(totalReais * 100) - base.reduce((s, x) => s + x, 0);
  const ordem = valores.map((x, i) => ({ i, resto: x * 100 - base[i] })).sort((a, b) => b.resto - a.resto);
  for (let k = 0; faltam > 0 && k < ordem.length; k++, faltam--) base[ordem[k].i] += 1;
  return base;
}

/**
 * Remuneração por conta (um cliente com várias contas, como a Netlolo): cada conta rende o CDI sobre o saldo
 * dos seus dias úteis. O total é arredondado uma vez só; as linhas por conta são arredondadas e os centavos que
 * sobram ou faltam vão para as contas com maior resto, para a soma das linhas ser igual ao total.
 */
export function calculaRemuneracaoPorConta(contas: ContaSaldos[], cdiDiario: number, percCdi: number, percCliente: number) {
  const taxa = (cdiDiario / 100) * (percCdi / 100);
  const brutas = contas.map((c) => c.dias.reduce((s, d) => s + d.saldo * taxa, 0));
  const bruta = round2(brutas.reduce((s, x) => s + x, 0));
  const clientes = brutas.map((x) => x * (percCliente / 100));
  const cliente = round2(clientes.reduce((s, x) => s + x, 0));
  const base = distribuiCentavos(clientes, cliente);
  const baseTotal = distribuiCentavos(brutas, bruta);
  const linhas: LinhaConta[] = contas.map((c, i) => {
    const ord = [...c.dias].sort((a, b) => a.data.localeCompare(b.data));
    return { conta: c.conta, nome: c.nome, dias: ord.length, saldo_atual: ord.length ? ord[ord.length - 1].saldo : 0, rem_total: baseTotal[i] / 100, rem: base[i] / 100 };
  });
  return {
    contas: linhas.sort((a, b) => b.rem - a.rem || a.conta.localeCompare(b.conta)),
    bruta,
    cliente,
    pagsmile: round2(bruta - cliente),
    saldoAtual: round2(linhas.reduce((s, l) => s + l.saldo_atual, 0)),
  };
}
