import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/Sidebar";
import { Topbar } from "@/components/Topbar";
import { NavProvider } from "@/components/nav/NavProvider";
import { CommandPalette } from "@/components/nav/CommandPalette";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: factorsData } = await supabase.auth.mfa.listFactors();
  const hasVerifiedFactor = factorsData?.totp?.some((f) => f.status === "verified");
  if (!hasVerifiedFactor) {
    redirect("/login");
  }

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal && aal.nextLevel === "aal2" && aal.nextLevel !== aal.currentLevel) {
    redirect("/login");
  }

  // o papel decide o que o menu oferece; quem barra a rota de fato é o middleware
  const { data: perfil } = await supabase.from("profiles").select("role, full_name").eq("id", user.id).single();

  return (
    <div className="app-shell flex min-h-screen bg-ps-bg">
      <NavProvider role={perfil?.role} userId={user.id}>
        <Sidebar />
        <div className="flex-1 flex flex-col bg-[#123A35] min-w-0">
          <Topbar userEmail={user.email} userName={perfil?.full_name} />
          <main className="flex-1 p-8 bg-ps-bg rounded-tl-[24px] max-md:rounded-tl-none">{children}</main>
        </div>
        <CommandPalette />
      </NavProvider>
    </div>
  );
}
