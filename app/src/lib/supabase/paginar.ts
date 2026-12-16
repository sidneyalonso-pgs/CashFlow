/**
 * Lê TODAS as linhas de uma consulta do Supabase.
 *
 * O PostgREST devolve no máximo 1.000 linhas por consulta e não avisa quando corta. Qualquer
 * soma sobre histórico (saldo, totais, relatórios) tem que passar por aqui, senão o resultado
 * fica errado em silêncio assim que a tabela passa de 1.000 linhas.
 *
 * Uso: `const { data, error } = await todasLinhas(supabase.from("t").select("...").eq(...))`.
 * Devolve o mesmo formato { data, error } de uma consulta normal; em erro, data é null.
 */
export async function todasLinhas(q: any, max = 50000): Promise<{ data: any[] | null; error: any }> {
  const out: any[] = [];
  for (let o = 0; o < max; o += 1000) {
    // order("id") deixa a paginação estável (sem repetir nem pular linha entre as páginas)
    const { data, error } = await q.order("id").range(o, o + 999);
    if (error) return { data: null, error };
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return { data: out, error: null };
}
