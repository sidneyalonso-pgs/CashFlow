/**
 * Aviso no Slack por Incoming Webhook (canal #baas-financeiro).
 * A URL vem da variável de ambiente SLACK_WEBHOOK_URL, lida aqui dentro — nunca vai para o código
 * nem para o log. Sem a variável, o aviso é ignorado e o fluxo segue normalmente.
 */
export async function avisarSlack(texto: string, variavel = "SLACK_WEBHOOK_URL"): Promise<boolean> {
  const url = process.env[variavel];
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: texto }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const dataBR = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
