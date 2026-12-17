import { Breadcrumb } from "./nav/Breadcrumb";

// Todos os botões do cabeçalho seguem o mesmo formato (pílula), qualquer que seja o estilo de origem
export const ACOES_PILULA = "[&_a]:!rounded-full [&_button]:!rounded-full";

/**
 * Cabeçalho da página: faixa clara fixa no topo, com uma linha fina embaixo. Sobe até o topo
 * (a Topbar) cancelando o padding do <main>.
 *
 * Alinhamento: o usuário (Topbar) fica no canto superior direito, com as informações de estado logo abaixo; o título logo abaixo, com as migalhas acima dele. O cabeçalho é fixo e não se desloca ao rolar.
 * O "voltar" e o subtítulo são posicionados em volta do título sem empurrá-lo.
 *
 * As ações (botões/links) ficam na parte clara, logo abaixo da curva, alinhadas à direita, com o
 * estilo original de cada botão. Telas com filtros usam o <Toolbar> para pôr filtros e ações na
 * mesma linha — nesse caso não passam `actions` aqui.
 */
export function PageHeader({
  title,
  subtitle,
  actions,
  meta,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  /** Informações de estado (data, atualização, contagens) alinhadas à direita da faixa, sem poluir o subtítulo. */
  meta?: React.ReactNode;
}) {
  return (
    <>
      <div className="md:sticky md:top-0 z-20 -mx-8 -mt-8 mb-2 bg-ps-bg shadow-[0_1px_0_#E0E8E5] print:shadow-none print:static print:bg-transparent print:mx-0 print:mt-0">
        <div className="relative px-8 max-md:pl-[72px] max-md:pt-[78px] pt-[46px] pb-4 md:min-h-[112px] print:min-h-0 print:pt-0">
          <div className="relative">
            {/* migalhas pelo endereço real + favorito: tela interna nova já nasce com navegação */}
            <div className="absolute bottom-full left-0 mb-1.5 max-w-[calc(100vw-120px)] print:hidden">
              <Breadcrumb />
            </div>
            <h1 className="text-[28px] leading-8 font-semibold tracking-tight text-ps-ink">{title}</h1>
            {subtitle && (
              <p className="md:absolute left-0 md:top-full mt-0.5 md:w-[min(60ch,70vw)] text-sm text-ps-muted print:static print:w-auto">
                {subtitle}
              </p>
            )}
          </div>
          {/* abaixo de 1280px os chips descem para uma linha própria (não cobrem o subtítulo); a partir daí ficam no canto */}
          {meta && <div className="hidden md:flex mt-9 xl:mt-0 xl:absolute xl:right-8 xl:bottom-4 flex-wrap items-center xl:justify-end gap-2 print:hidden">{meta}</div>}
        </div>
      </div>
      {actions && (
        <div className={`flex items-center justify-end gap-2 flex-wrap mb-4 print:hidden ${ACOES_PILULA}`}>{actions}</div>
      )}
    </>
  );
}
