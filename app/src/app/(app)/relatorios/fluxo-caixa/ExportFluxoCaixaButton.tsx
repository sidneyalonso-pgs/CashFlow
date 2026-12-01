"use client";

import * as XLSX from "xlsx";
import type { RelatorioFluxo } from "@/lib/calculations/fluxoCaixaRelatorio";

const FMT_BRL = "#,##0.00;[Red]-#,##0.00";
const FMT_DATA = "dd/mm/yyyy";

const txt = (v: string): XLSX.CellObject => ({ t: "s", v });
const num = (v: number, f?: string): XLSX.CellObject => ({ t: "n", v, z: FMT_BRL, ...(f ? { f } : {}) });
const data = (iso: string): XLSX.CellObject => ({
  t: "n",
  v: Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / 86400000 + 25569,
  z: FMT_DATA,
});
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

function aba(linhas: XLSX.CellObject[][], larguras: number[]): XLSX.WorkSheet {
  const ws: XLSX.WorkSheet = {};
  linhas.forEach((linha, r) =>
    linha.forEach((c, k) => {
      if (c && !(c.t === "s" && c.v === "")) ws[XLSX.utils.encode_cell({ r, c: k })] = c;
    })
  );
  ws["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(linhas.length - 1, 0), c: Math.max(...linhas.map((l) => l.length), 1) - 1 },
  });
  ws["!cols"] = larguras.map((wch) => ({ wch }));
  return ws;
}

export function ExportFluxoCaixaButton({
  rel,
  visao,
  empresa,
  conta,
  from,
  to,
}: {
  rel: RelatorioFluxo;
  visao: "ambos" | "realizado";
  empresa: string;
  conta: string;
  from: string;
  to: string;
}) {
  function exportar() {
    const ambos = visao === "ambos";
    const wb = XLSX.utils.book_new();

    // ---- Resumo por conta: saldo inicial + entradas − saídas = saldo final (e o projetado ao lado) ----
    const r: XLSX.CellObject[][] = [];
    r.push([txt(`Fluxo de caixa — ${empresa}`)]);
    r.push([txt(`${conta} · ${dataBR(from)} a ${dataBR(to)} · ${ambos ? "Realizado + projetado" : "Só realizado"}`)]);
    r.push([]);
    const cab = [txt("CONTA"), txt("SALDO INICIAL"), txt("ENTRADAS REALIZADAS"), txt("SAÍDAS REALIZADAS"), txt("SALDO FINAL REALIZADO")];
    if (ambos) cab.push(txt("EM ABERTO DE ANTES DO PERÍODO"), txt("A RECEBER"), txt("A PAGAR"), txt("SALDO FINAL PROJETADO"));
    r.push(cab);
    const ini = r.length + 1;
    const linhaConta = (lin: number, c: { conta: string; saldoInicial: number; entradas: number; saidas: number; anteriorProj: number; entradasProj: number; saidasProj: number }) => {
      const l = [txt(c.conta), num(c.saldoInicial), num(c.entradas), num(c.saidas), num(0, `B${lin}+C${lin}-D${lin}`)];
      if (ambos) l.push(num(c.anteriorProj), num(c.entradasProj), num(c.saidasProj), num(0, `E${lin}+F${lin}+G${lin}-H${lin}`));
      return l;
    };
    rel.contas.forEach((c, i) => {
      const lin = ini + i;
      const l = linhaConta(lin, c);
      // valor em cache das fórmulas, para visualizadores que não recalculam
      l[4] = num(c.saldoFinal, `B${lin}+C${lin}-D${lin}`);
      if (ambos) l[8] = num(c.saldoFinalProj, `E${lin}+F${lin}+G${lin}-H${lin}`);
      r.push(l);
    });
    const fim = r.length;
    const lt = r.length + 1;
    const tot = [
      txt("TOTAL"),
      num(rel.saldoInicial, `SUM(B${ini}:B${fim})`),
      num(rel.entradas, `SUM(C${ini}:C${fim})`),
      num(rel.saidas, `SUM(D${ini}:D${fim})`),
      num(rel.saldoFinal, `B${lt}+C${lt}-D${lt}`),
    ];
    if (ambos)
      tot.push(
        num(rel.anteriorProj, `SUM(F${ini}:F${fim})`),
        num(rel.entradasProj, `SUM(G${ini}:G${fim})`),
        num(rel.saidasProj, `SUM(H${ini}:H${fim})`),
        num(rel.saldoFinalProj, `E${lt}+F${lt}+G${lt}-H${lt}`)
      );
    r.push(tot);
    r.push([]);
    r.push([txt("Saldo inicial: saldo cadastrado da conta + movimentos realizados até o dia anterior ao início do período.")]);
    if (ambos) {
      r.push([txt("Projetado: pagamentos a pagar (vencimento, pelo que falta pagar) e receitas a receber (data esperada, valor ponderado pela probabilidade).")]);
      r.push([txt("Em aberto de antes do período: o que venceu antes do início e segue sem liquidação; entra no saldo projetado, não nas linhas.")]);
    }
    wb.SheetNames.push("Resumo");
    wb.Sheets["Resumo"] = aba(r, [34, 18, 20, 20, 22, 22, 18, 18, 22]);

    // ---- Movimentos, com saldo acumulado em fórmula ----
    const movs = ambos ? rel.movimentos : rel.movimentos.filter((m) => m.status === "Realizado");
    const saldoIni = ambos ? rel.saldoInicial + rel.anteriorProj : rel.saldoInicial;
    const m: XLSX.CellObject[][] = [];
    m.push([
      txt("DATA"), txt("CONTA"), txt("ORIGEM"), txt("TIPO"), txt("STATUS"), txt("DESCRIÇÃO"), txt("CONTRAPARTE"),
      txt("ENTRADA"), txt("SAÍDA"), txt(ambos ? "SALDO PROJETADO" : "SALDO"),
    ]);
    m.push([txt(""), txt(""), txt(""), txt(""), txt(""), txt(ambos ? "Saldo inicial (inclui em aberto de antes do período)" : "Saldo inicial"), txt(""), txt(""), txt(""), num(saldoIni)]);
    movs.forEach((mv, i) => {
      const lin = i + 3; // linha (1-based) deste movimento; a anterior é a do saldo
      m.push([
        data(mv.data),
        txt(mv.conta),
        txt(mv.origem),
        txt(mv.tipo),
        txt(mv.status),
        txt(mv.descricao),
        txt(mv.contraparte),
        mv.entrada ? num(mv.entrada) : txt(""),
        mv.saida ? num(mv.saida) : txt(""),
        num(ambos ? mv.saldoProj : mv.saldo, `J${lin - 1}+N(H${lin})-N(I${lin})`),
      ]);
    });
    const ult = movs.length + 2;
    const entradasTot = ambos ? rel.entradas + rel.entradasProj : rel.entradas;
    const saidasTot = ambos ? rel.saidas + rel.saidasProj : rel.saidas;
    m.push([
      txt(""), txt(""), txt(""), txt(""), txt(""), txt(ambos ? "Saldo final projetado" : "Saldo final"), txt(""),
      num(entradasTot, `SUM(H3:H${Math.max(ult, 3)})`),
      num(saidasTot, `SUM(I3:I${Math.max(ult, 3)})`),
      num(ambos ? rel.saldoFinalProj : rel.saldoFinal, `J${ult}`),
    ]);
    wb.SheetNames.push("Movimentos");
    const ws = aba(m, [12, 28, 14, 24, 12, 46, 30, 16, 16, 20]);
    ws["!autofilter"] = { ref: `A1:J${ult}` };
    wb.Sheets["Movimentos"] = ws;

    const nome = `Fluxo_de_caixa_${empresa.replace(/[^\w]+/g, "_")}_${from}_a_${to}.xlsx`;
    XLSX.writeFile(wb, nome);
  }

  return (
    <button
      onClick={exportar}
      className="bg-ps-navy text-white text-sm font-medium rounded-full px-4 py-2 hover:bg-ps-navy-700 transition-colors"
    >
      Exportar Excel
    </button>
  );
}
