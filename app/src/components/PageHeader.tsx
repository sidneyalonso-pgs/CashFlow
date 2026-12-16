import { Breadcrumb } from "./nav/Breadcrumb";

// Todos os botões do cabeçalho seguem o mesmo formato (pílula), qualquer que seja o estilo de origem
export const ACOES_PILULA = "[&_a]:!rounded-full [&_button]:!rounded-full";

/**
 * Cabeçalho da página dentro da faixa verde. Sobe até a faixa do topo (a Topbar) cancelando o
 * padding do <main>, e termina com a borda arredondada do conteúdo claro.
 *
 * Alinhamento: o usuário (Topbar) fica na linha da logo do menu (y = 36px); o título logo abaixo, com as migalhas acima dele. O cabeçalho é fixo e não se desloca ao rolar.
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
      <div className="sticky top-0 z-20 -mx-8 -mt-8 mb-2 bg-[#123A35] print:static print:bg-transparent print:mx-0 print:mt-0">
        <div className="relative px-8 max-md:pl-[72px] pt-[34px] pb-3 min-h-[96px] print:min-h-0 print:pt-0">
          <div className="relative">
            {/* migalhas pelo endereço real + favorito: tela interna nova já nasce com navegação */}
            <div className="absolute bottom-full left-0 mb-1.5 max-w-[calc(100vw-120px)] print:hidden">
              <Breadcrumb />
            </div>
            <h1 className="text-[28px] leading-8 font-semibold tracking-tight text-white print:text-ps-ink">{title}</h1>
            {subtitle && (
              <p className="absolute left-0 top-full mt-0.5 w-[min(60ch,70vw)] text-sm text-white/70 print:static print:w-auto print:text-ps-muted">
                {subtitle}
              </p>
            )}
          </div>
          {meta && <div className="absolute right-8 bottom-3 hidden md:flex flex-wrap items-center justify-end gap-2 print:hidden">{meta}</div>}
        </div>
        <div className="h-4 bg-ps-bg rounded-tl-[24px] print:hidden" />
      </div>
      {actions && (
        <div className={`flex items-center justify-end gap-2 flex-wrap mb-4 print:hidden ${ACOES_PILULA}`}>{actions}</div>
      )}
    </>
  );
}
