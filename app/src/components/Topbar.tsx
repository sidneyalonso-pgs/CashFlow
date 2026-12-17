import { SignOutButton } from "./SignOutButton";
import { BotaoMenuMobile } from "./nav/TopbarAcoes";

function iniciais(nome: string) {
  const p = nome.trim().split(/\s+/).filter(Boolean);
  if (p.length === 0) return "?";
  return (p[0][0] + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase();
}

// Sem altura própria: o cabeçalho de cada página sobe até o topo da faixa verde e os controles
// ficam no canto direito, na altura do título (alinhado à logo do menu).
export function Topbar({ userEmail, userName }: { userEmail?: string; userName?: string }) {
  const nome = (userName ?? "").trim() || (userEmail ?? "").split("@")[0];
  return (
    <header className="relative md:sticky md:top-0 z-30 h-0 print:hidden">
      <BotaoMenuMobile />
      {/* top-[14px]: a pílula do usuário (48px) ocupa y = 14–62px; as informações de estado da página ficam abaixo dela (PageHeader). O cabeçalho não se desloca ao rolar. */}
      <div className="absolute top-[14px] right-4 md:right-8 flex items-center">
        <div className="flex items-center gap-3 rounded-full border border-[#E0E8E5] bg-white pr-4 py-1 pl-1" title={userEmail}>
          <span aria-hidden="true" className="w-10 h-10 rounded-full bg-ps-mint text-ps-navy-900 font-semibold text-sm flex items-center justify-center ring-2 ring-white shrink-0">
            {iniciais(nome)}
          </span>
          <span className="hidden sm:inline text-sm font-medium text-ps-ink">{nome}</span>
          <span className="hidden sm:inline w-px h-4 bg-ps-navy/15" />
          <SignOutButton />
        </div>
      </div>
    </header>
  );
}
