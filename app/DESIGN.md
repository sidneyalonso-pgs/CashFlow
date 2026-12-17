# Treasury — guia de interface

Padrões visuais e de tela do Treasury. Fonte dos valores: `tailwind.config.ts` e `src/app/globals.css`.
Este documento não contém dados financeiros nem de clientes.

## Tokens

| Uso | Token Tailwind |
|---|---|
| Fundo da página / faixa alternada | `bg-ps-bg` / `bg-ps-bg-2` |
| Texto principal / secundário | `text-ps-ink` / `text-ps-muted` |
| Cor de marca (botões, abas ativas) | `bg-ps-navy`, `hover:bg-ps-navy-700` |
| Positivo / confirmação | `text-ps-green-700`, `bg-ps-green-200` |
| Cantos | `rounded-ps` (20px, cartões), `rounded-ps-sm` (12px, campos e botões), pílula para ações do cabeçalho |
| Sombras | `shadow-ps-sm` (cartões), `shadow-ps` (menus e painéis flutuantes) |

Cores de estado (fora da marca): vencido/erro vermelho, a vencer azul, atenção amarelo/laranja, pago verde.

## Estrutura de tela

1. `PageHeader` no topo (título, subtítulo opcional, migalhas automáticas). Altura mínima 112px no desktop.
2. `Toolbar` com filtros e ações, quando houver.
3. Conteúdo: cartões de resumo → abas/filtros → tabela.

## Tabelas

- Valores monetários e numéricos **à direita**, com `tabular-nums`.
- Texto longo **truncado** com o conteúdo completo no `title`; detalhes completos no painel lateral (`DetalheLinha`).
- Colunas que podem ser ocultadas e densidade confortável/compacta via `TabelaControles` (preferência guardada só no navegador).
- Estado vazio contextual: diz o que faltou e oferece "Limpar filtros" quando há filtro ativo.
- Abas de status no lugar de seletor quando há poucos estados.
- `DataTable` aceita `align: "right"`, `truncate`, `id` por coluna.

## Componentes de apoio

| Componente | Função |
|---|---|
| `DetalheLinha` | Painel lateral de leitura da linha (Esc fecha, foco volta ao botão) |
| `TabelaControles` | Colunas visíveis e densidade |
| `ViewsSalvas` | Visões salvas de filtros por módulo (no navegador) |
| `EmpresaLembrada` | Lembra a empresa escolhida entre Pagamentos, Receitas e Agenda |
| `CriticidadeBadge` | Selo de atraso; faixas em `src/lib/criticidade.ts` |
| `StatusBadge` | Estados padronizados |

## Regras

- Apresentação não altera cálculo: saldo, baixa, totais e conciliação seguem as regras de negócio existentes.
- Histórico anterior à data de corte (`src/lib/corte.ts`) não é exibido.
- Datas "de hoje" usam o horário de Brasília.
- Ação de escrita fica fora dos perfis de consulta; o menu é só UX, quem barra é o middleware.
