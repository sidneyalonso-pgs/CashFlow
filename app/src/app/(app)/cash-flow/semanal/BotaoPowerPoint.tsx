"use client";

import { useState } from "react";

export type LinhaSlide = {
  celulas: string[]; // descrição, semanas e total, já formatados
  estilo: "saldo" | "entradas" | "despesas" | "item" | "projetada" | "resultado" | "final";
};

const VERDE = "1F4E43";

/** Símbolo da PagSmile em cinza e quase transparente, para o timbre do slide. */
async function timbreCinza(src: string): Promise<{ data: string; razao: number }> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d")!;
  ctx.filter = "grayscale(1)";
  ctx.globalAlpha = 0.07;
  ctx.drawImage(img, 0, 0);
  return { data: c.toDataURL("image/png"), razao: img.naturalHeight / img.naturalWidth };
}

async function dataUrl(src: string): Promise<string> {
  const blob = await (await fetch(src)).blob();
  return new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => erro(r.error);
    r.readAsDataURL(blob);
  });
}

export function BotaoPowerPoint({
  titulo,
  cabecalho,
  linhas,
  rodape,
  arquivo,
}: {
  titulo: string;
  cabecalho: string[];
  linhas: LinhaSlide[];
  rodape: string;
  arquivo: string;
}) {
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState("");

  async function baixar() {
    setGerando(true);
    setErro("");
    try {
      const PptxGenJS = (await import("pptxgenjs")).default;
      const pptx = new PptxGenJS();
      pptx.layout = "LAYOUT_WIDE"; // 13,33 x 7,5 pol.
      const slide = pptx.addSlide();
      const logo = "/logos/pagsmile-ip-logo.png";
      const timbre = await timbreCinza(logo);
      const lado = 5.2;
      slide.addImage({ data: timbre.data, x: -0.8, y: (7.5 - lado * timbre.razao) / 2, w: lado, h: lado * timbre.razao });
      slide.addImage({ data: await dataUrl(logo), x: 12.15, y: 0.15, w: 0.75, h: 0.75 * timbre.razao });
      slide.addText(titulo.toUpperCase(), { x: 1, y: 0.2, w: 11.33, h: 0.6, align: "center", bold: true, fontSize: 20, color: VERDE });

      const borda = { type: "solid" as const, pt: 0.5, color: "CBD5E1" };
      const sem = { type: "none" as const };
      const n = cabecalho.length;
      const larguraDesc = 3.6;
      const larguraCol = (12.5 - larguraDesc) / (n - 1);
      const rowH = Math.min(0.24, 5.9 / (linhas.length + 2));

      const topo = cabecalho.map((t, i) => ({
        text: t,
        options: { bold: true, align: "center" as const, color: i === 0 ? VERDE : "FFFFFF", fill: { color: i === 0 ? "90EEB4" : VERDE } },
      }));
      const corpo = linhas.map((l) =>
        l.celulas.map((t, i) => {
          const negativo = l.estilo === "resultado" && t.startsWith("(");
          const cor =
            l.estilo === "final" ? "FFFFFF"
            : l.estilo === "entradas" ? "047857"
            : l.estilo === "despesas" || negativo ? "B91C1C"
            : l.estilo === "projetada" ? "64748B"
            : "0F172A";
          const recuo = i === 0 && (l.estilo === "item" || l.estilo === "projetada");
          return {
            text: recuo ? `      ${t}` : t,
            options: {
              align: (i === 0 ? "left" : "center") as "left" | "center",
              color: cor,
              bold: !["item", "projetada"].includes(l.estilo),
              italic: l.estilo === "projetada",
              ...(l.estilo === "final" ? { fill: { color: VERDE } } : l.estilo === "saldo" ? { fill: { color: "E6FBEE" } } : {}),
            },
          };
        })
      );
      slide.addTable([topo, ...corpo], {
        x: 0.42,
        y: 0.95,
        colW: [larguraDesc, ...new Array(n - 1).fill(larguraCol)],
        rowH: [rowH * 2, ...new Array(linhas.length).fill(rowH)],
        fontSize: 9,
        fontFace: "Calibri",
        valign: "middle",
        margin: 0.02,
        border: [sem, sem, borda, sem],
      });
      slide.addText(rodape, { x: 0.42, y: 7.1, w: 12.5, h: 0.3, fontSize: 8, color: "64748B" });
      await pptx.writeFile({ fileName: arquivo });
    } catch (e) {
      console.error(e);
      setErro("Não foi possível gerar o PowerPoint. Atualize a página e tente de novo.");
    } finally {
      setGerando(false);
    }
  }

  return (
    <div className="flex items-center gap-3">
      {erro && <span className="text-xs text-red-600">{erro}</span>}
      <button
        type="button"
        onClick={baixar}
        disabled={gerando}
        className="rounded-md bg-[#1f4e43] px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
      >
        {gerando ? "Gerando…" : "Baixar PowerPoint"}
      </button>
    </div>
  );
}
