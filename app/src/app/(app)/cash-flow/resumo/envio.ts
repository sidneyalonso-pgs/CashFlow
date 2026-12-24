import type { createClient } from "@/lib/supabase/server";

const RESTRITOS = ["diretoria", "piloto", "comercial"];

/** Quem está enviando, se pode, e a hora de Brasília (janela das 9h às 18h). */
export async function dadosDoEnvio(supabase: ReturnType<typeof createClient>) {
  const hora = new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
  const h = Number(hora.slice(0, 2));
  const noHorario = (h >= 9 && h < 18) || hora === "18:00";
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { pode: false, nome: "", hora, noHorario };
  const { data: perfil, error } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  const nome = String((perfil as any)?.full_name || (perfil as any)?.name || user.email || "");
  return { pode: !error && !RESTRITOS.includes((perfil as any)?.role), nome, hora, noHorario };
}
