import { PageHeader } from "@/components/PageHeader";
import { NovoBaasForm } from "./NovoBaasForm";

export const dynamic = "force-dynamic";

export default function NovoBaasPage() {
  return (
    <div>
      <PageHeader title="Novo contrato BaaS / setup" subtitle="Escolha o tipo, informe as condições combinadas com o cliente. O financeiro confere e provisiona." />
      <NovoBaasForm />
    </div>
  );
}
