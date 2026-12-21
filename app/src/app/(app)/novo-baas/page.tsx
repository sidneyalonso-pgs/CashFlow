import { PageHeader } from "@/components/PageHeader";
import { NovoBaasForm } from "./NovoBaasForm";

export const dynamic = "force-dynamic";

export default function NovoBaasPage() {
  return (
    <div>
      <PageHeader title="Novo contrato BaaS / Setup" subtitle="Escolha o tipo e informe as condições. O financeiro confere." />
      <NovoBaasForm />
    </div>
  );
}
