import { PageHeader } from "@/components/PageHeader";
import { listarMeusLancamentos } from "../actions";
import { MeusLancamentos } from "./MeusLancamentos";

export const dynamic = "force-dynamic";

export default async function MeusContratosPage() {
  const itens = await listarMeusLancamentos();
  return (
    <div>
      <PageHeader title="Meus contratos" subtitle="Pagamentos via Pix aguardando o comprovante do cliente" />
      <MeusLancamentos itens={itens as any[]} />
    </div>
  );
}
