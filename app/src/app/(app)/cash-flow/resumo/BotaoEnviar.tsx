"use client";

import { useFormState, useFormStatus } from "react-dom";
import { enviarResumo } from "./actions";

function Botao({ bloqueado }: { bloqueado: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || bloqueado} className="rounded-md bg-[#1f4e43] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
      {pending ? "Enviando…" : "Enviar resumo no Slack"}
    </button>
  );
}

export function BotaoEnviar({ companyId, bloqueado }: { companyId: string; bloqueado: boolean }) {
  const [retorno, acao] = useFormState(enviarResumo, "");
  return (
    <form action={acao} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="company_id" value={companyId} />
      <Botao bloqueado={bloqueado} />
      {retorno && <span className="text-sm text-slate-700" role="status">{retorno}</span>}
    </form>
  );
}
