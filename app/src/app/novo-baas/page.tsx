import { tokenValido } from "./actions";
import { NovoBaasForm } from "./NovoBaasForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Novo contrato BaaS — PagSmile", robots: { index: false, follow: false } };

export default async function NovoBaasPage({ searchParams }: { searchParams: { k?: string } }) {
  const k = searchParams.k ?? "";
  if (!(await tokenValido(k))) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-ps-bg-2">
        <p className="text-sm text-ps-muted max-w-sm text-center">Link inválido ou expirado. Peça o link atualizado ao financeiro.</p>
      </main>
    );
  }
  return (
    <main className="min-h-screen bg-ps-bg-2 py-10 px-4">
      <div className="mx-auto max-w-2xl bg-white rounded-ps shadow-ps-sm border border-ps-navy/5 p-6">
        <h1 className="text-xl font-semibold text-ps-ink">Novo contrato BaaS</h1>
        <p className="text-sm text-ps-muted mt-1 mb-6">Informe as parcelas de setup combinadas com o cliente. O financeiro confere e provisiona.</p>
        <NovoBaasForm k={k} />
      </div>
    </main>
  );
}
