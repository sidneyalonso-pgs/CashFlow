// Aparência do De-Para: cabeçalho escuro, saldo inicial e final em destaque, sem linhas de grade.
import XLSX from "xlsx-js-style";

const AZUL = "1F497D";
const DESTAQUE = "DCE6F1";
const LARGURAS = [13, 56, 46, 19, 19, 46, 31];
const NUMERICAS = [3, 4];

/** Recebe as linhas do De-Para (cabeçalho, saldo inicial, movimentos, saldo final). */
export function planilhaDePara(linhas: (string | number)[][]) {
  const aba = XLSX.utils.aoa_to_sheet(linhas);
  aba["!cols"] = LARGURAS.map((wch) => ({ wch }));
  const ultima = linhas.length - 1;
  linhas.forEach((linha, r) => {
    const saldo = r === 1 || (r === ultima && r > 1);
    linha.forEach((_, c) => {
      const celula = aba[XLSX.utils.encode_cell({ r, c })];
      if (!celula) return;
      const numero = NUMERICAS.includes(c);
      celula.s = {
        font: { name: "Calibri", sz: 12, bold: r === 0 || saldo, color: { rgb: r === 0 ? "FFFFFF" : "000000" } },
        alignment: { horizontal: numero ? "center" : "left", vertical: "center" },
        ...(r === 0 ? { fill: { patternType: "solid", fgColor: { rgb: AZUL } } } : {}),
        ...(saldo ? { fill: { patternType: "solid", fgColor: { rgb: DESTAQUE } } } : {}),
      };
      if (numero && celula.t === "n") celula.z = "#,##0.00";
    });
  });
  const pasta = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(pasta, aba, "De-Para");
  return pasta;
}
