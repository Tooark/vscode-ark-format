import type { FormatterOptions } from '@tooark/ark-format-shared/types';
export type {
  IndentStyle,
  LineEnding,
  PowerShellLanguageId
} from '@tooark/ark-format-shared/types';

export { POWERSHELL_LANGUAGE_IDS, SUPPORTED_DOCUMENT_SCHEMES } from '@tooark/ark-format-shared/types';

/**
 * Tipagem para o modo de aspas ativo durante o processamento linha a linha do lexer PowerShell.
 * Indica se o formatador está em código normal ou dentro de um literal de string multilinha.
 * Apenas literais que podem se estender por múltiplas linhas precisam de modo próprio,
 * pois seu conteúdo não deve ser reprocessado como código (sem spacing, sem reindentação).
 * - `code`: código normal, fora de qualquer string.
 * - `sq`: dentro de uma string de aspas simples `'...'` (verbatim, sem interpolação).
 * - `dq`: dentro de uma string de aspas duplas `"..."` (expansível, com interpolação).
 * - `hereSq`: dentro de uma here-string verbatim `@'...'@`.
 * - `hereDq`: dentro de uma here-string expansível `@"..."@`.
 * Subexpressões `$(...)` e arrays `@(...)` são tratados como código normal pelo indentador.
 */
export type QuoteKind =
  'code'    // código normal, fora de aspas
  | 'sq'      // 'single-quoted string'
  | 'dq'      // "double-quoted string"
  | 'hereSq'  // @' ... '@
  | 'hereDq'; // @" ... "@

/**
 * Tipagem para o estado de aspas carregado de uma linha para a seguinte pelo lexer PowerShell.
 * - Nos casos simples, é um único `QuoteKind` (`code`, `sq`, `dq`, `hereSq` ou `hereDq`).
 * - Quando a linha termina dentro de contextos aninhados — por exemplo, dentro de uma
 *   subexpressão `$(...)` de `"..."` ou de `@"..."@`, onde as aspas formam um novo contexto —,
 *   a pilha de contextos é serializada de fora para dentro, separada por `>`. Exemplos: `dq>sub1`
 *   (dentro de `"$(`) e `dq>sub1>sq` (dentro de `'...'` em `"$( ...`), onde `subN` é uma
 *   subexpressão com N parênteses abertos.
 * O contexto mais externo é sempre uma string; o formatador só distingue `code` dos demais estados.
 */
export type QuoteState = QuoteKind | `${Exclude<QuoteKind, 'code'>}>${string}`;

/**
 * Estado de indentação para o formatador PowerShell.
 * - `parenStack`: Parênteses multilinha pendentes (`(`, `@(`, `$(`, `param (`), do mais externo ao
 *   mais interno. Cada item indica se o parêntese somou um nível de indentação: os abertos em uma
 *   linha de continuação não somam, pois a continuação já indenta. Todo `)` fecha o parêntese do
 *   topo e só remove um nível se ele tiver somado, então a conta fecha em qualquer combinação.
 */
export interface IndentState {
  indent: number;
  inHeredoc: boolean;
  heredocEnd: string;
  continuation: boolean;
  parenStack: boolean[];
}

/**
 * Interface para opções de formatação de PowerShell.
 * Estende as opções gerais de formatação (`FormatterOptions`).
 * - `formatBlockComments`: Se habilitado, reindenta o conteúdo de blocos de comentário (`<# ... #>`)
 *   usando o tamanho de indentação configurado; caso contrário, preserva o bloco sem alterações.
 * - `alignAssignments`: Se habilitado, alinha verticalmente os operadores de atribuição em blocos
 *   contíguos de variáveis (`$var = ...`) e entradas de hashtable (`Chave = valor`).
 *   Desligado por padrão: o alinhamento gera ruído de diff quando um nome mais longo é adicionado ao bloco.
 */
export interface PowerShellFormatterOptions extends FormatterOptions {
  formatBlockComments?: boolean;
  alignAssignments?: boolean;
}

/**
 * Interface para opções específicas do formatador de intervalo de PowerShell.
 * Estende as opções gerais de formatação (`PowerShellFormatterOptions`) e adiciona:
 * - `reindent`: Se deve reindentar o intervalo selecionado.
 * - `baseIndent`: Nível de indentação base calculado a partir do contexto do documento.
 * - `start`: O ponto do documento em que a seleção começa. Sem ele, a seleção começa no código
 *   normal e no início de uma linha.
 */
export interface PowerShellRangeFormatterOptions extends PowerShellFormatterOptions {
  reindent: boolean;
  baseIndent: number;
  start?: SelectionStart;
}

/**
 * Ponto do documento em que uma seleção começa.
 * - `quoteMode`: O estado de aspas nesse ponto. Uma seleção pode começar dentro de uma string
 *   multilinha, e então o texto dela não é código.
 * - `midLine`: Se a seleção começa no meio de uma linha. O terminador de uma here-string só vale na
 *   coluna 0 do documento, que não é a do início da seleção nesse caso.
 */
export interface SelectionStart {
  quoteMode: QuoteState;
  midLine: boolean;
}

/**
 * Configurações internas de espaçamento do PowerShell.
 */
export interface PowerShellSpacingConfig {
  spaceBeforeFunctionBrace: boolean;
  collapseSpaces: boolean;
}
