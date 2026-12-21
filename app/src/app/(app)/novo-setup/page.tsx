import { PageHeader } from "@/components/PageHeader";
import { NovoBaasForm } from "../novo-baas/NovoBaasForm";

export const dynamic = "force-dynamic";

export default function NovoSetupPage() {
  return (
    <div>
      <PageHeader title="Solicitação de setup" subtitle="Para clientes que não são BaaS: informe a cobrança do setup. O financeiro confere e provisiona." />
      <NovoBaasForm tipo="setup" />
    </div>
  );
}
