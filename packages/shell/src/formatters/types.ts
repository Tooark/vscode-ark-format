import type { FormatterOptions } from '@tooark/ark-format-shared/types';
export type {
  IndentStyle,
  LineEnding,
  ShellLanguageId
} from '@tooark/ark-format-shared/types';

export { SHELL_LANGUAGE_IDS, SUPPORTED_DOCUMENT_SCHEMES } from '@tooark/ark-format-shared/types';

/**
 * Tipagem para o motor de formatação utilizado.
 * - `internal`: Usa o formatador interno puro em TypeScript.
 * - `shfmt`: Usa o binário externo `shfmt` para formatação.
 */
export type FormatterEngine = 'internal' | 'shfmt';

/**
 * Tipagem para o modo de aspas ativo durante o processamento linha a linha do lexer Shell.
 * Indica se o formatador está em código normal ou dentro de um literal de string.
 * O conteúdo em modo de string não deve ser reprocessado como código (sem spacing, sem reindentação).
 * - `code`: código normal, fora de qualquer string.
 * - `sq`: dentro de uma string de aspas simples `'...'` (verbatim, sem interpolação).
 * - `dq`: dentro de uma string de aspas duplas `"..."` (com interpolação e escapes).
 * - `ansi`: dentro de ANSI-C quoting `$'...'` (escapes estilo C: `\n`, `\t`, etc.).
 * - `bt`: dentro de substituição de comando por crases `` `...` `` (equivalente a `$(...)`).
 */
export type QuoteKind =
  'code' // código normal, fora de aspas
  | 'sq'   // 'single-quoted string'
  | 'dq'   // "double-quoted string"
  | 'ansi' // ANSI-C quoting: $'...'
  | 'bt';  // backtick quoting: `...`

/**
 * Tipagem para o estado de aspas carregado de uma linha para a seguinte pelo lexer Shell.
 * - Nos casos simples, é um único `QuoteKind` (`code`, `sq`, `dq`, `ansi` ou `bt`).
 * - Quando a linha termina dentro de contextos aninhados — por exemplo, dentro de uma substituição
 *   de comando `$(...)` que está entre aspas duplas, onde as aspas formam um novo contexto —, a
 *   pilha de contextos é serializada de fora para dentro, separada por `>`. Exemplos: `dq>cs1`
 *   (dentro de `"$(`) e `dq>cs1>sq` (dentro de `'...'` em `"$( ...`), onde `csN` é uma
 *   substituição de comando com N parênteses abertos.
 * - Com um `case` aberto na substituição, a quantidade em cada parêntese vem em seguida: `dq>cs2:1.0`.
 * - Dentro de crases, uma string ainda aberta é indicada por `bt:sq` ou `bt:dq`.
 * O contexto mais externo é sempre uma string; o formatador só distingue `code` dos demais estados.
 */
export type QuoteState = QuoteKind | 'bt:sq' | 'bt:dq' | `${Exclude<QuoteKind, 'code'>}>${string}`;

/**
 * Interface para um bloco aberto por um `(` no fim da linha: array (`itens=(`), subshell (`(`),
 * substituição de comando (`x=$(`) ou de processo (`done < <(`). O estado de indentação de fora dos
 * parênteses fica guardado aqui e volta no `)`, então o que acontece dentro não afeta o que vem depois.
 * - `indent`: Nível da linha que abriu o bloco, que é também o nível da linha que começa com o `)`.
 * - `continuation`: Se a linha que abriu o bloco era a continuação de um comando.
 * - `bodyIndent`: Níveis abertos por palavras antes do `(` na mesma linha (`for ...; do (`), que passam
 *   a valer depois da linha do `)`.
 * - `startsCompound`: Se um comando composto começou nessa linha de continuação (`cmd |` seguido de
 *   `for x in $(`), para o bloco dele ser tratado como em `continuationBlocks`.
 * - `array`: Se é a lista de um array, em que palavras como `done` e `fi` são apenas itens.
 * - `openCases`: Pilha com um item por parêntese aberto e ainda não fechado, a começar pelo do próprio
 *   bloco. Cada item é a quantidade de `case` abertos nele, cujos padrões (`a)`) têm um `)` sem par.
 * - `caseStack` e `continuationBlocks`: Estado de `case` e de blocos em continuação de fora do bloco.
 */
export interface ParenBlock {
  indent: number;
  continuation: boolean;
  bodyIndent: number;
  startsCompound: boolean;
  array: boolean;
  openCases: number[];
  caseStack: boolean[];
  continuationBlocks: number[];
}

/**
 * Interface para representar o estado de indentação durante a formatação de shell. Permite rastrear:
 * - `indent`: Nível atual de indentação.
 * - `inHeredoc`: Se o processador está atualmente dentro de um heredoc.
 * - `heredocEnd`: O marcador de término do heredoc atual, se estiver dentro de um.
 * - `inCase`: Se o processador está atualmente dentro de um bloco `case`.
 * - `inCasePatternBody`: Se o processador está dentro do corpo de um padrão em um bloco `case`.
 * - `continuation`: Se a linha anterior terminou com uma continuação (`\`).
 * - `whileAwaitingDo`: Se a última linha de código foi um `while` sem `do`; o `do` pode vir na linha seguinte.
 * - `continuationBlocks`: Pilha com um item por bloco aberto na última linha de um comando continuado
 *   (`cmd |` seguido de `while ...; do`). Cada item é o nível da linha que abriu o bloco, que é também
 *   o nível do fechamento (`done`, `fi`, `esac`, `}`); o nível da continuação vale até esse fechamento.
 * - `compoundAwaitingOpener`: Se a última linha de um comando continuado iniciou um `for`, `until`,
 *   `select` ou `if` sem o `do`/`then`, que pode vir na linha seguinte.
 * - `continuationAfterOperator`: Se a última linha de continuação terminou em um operador (`|`, `&&`,
 *   `||`), e não só em `\`. Depois de um operador, a primeira palavra da linha seguinte inicia um comando.
 * - `parenBlocks`: Pilha de blocos abertos por um `(` no fim da linha e ainda não fechados.
 * - `leadingParens`: Resultado dos `)` do início da linha atual, já tratados antes de ela ser escrita:
 *   a posição logo após eles e, se fecharam um bloco, os níveis que passam a valer depois da linha.
 */
export interface IndentState {
  indent: number;
  inHeredoc: boolean;
  heredocEnd: string;
  inCase: boolean;
  inCasePatternBody: boolean;
  continuation: boolean;
  whileAwaitingDo?: boolean;
  continuationBlocks?: number[];
  compoundAwaitingOpener?: boolean;
  continuationAfterOperator?: boolean;
  parenBlocks?: ParenBlock[];
  leadingParens?: { end: number; bodyIndent: number | null };
}

/**
 * Interface para opções de formatação de shell. Estende as opções gerais de formatação (`FormatterOptions`) e adiciona:
 * - `spacing`: Configurações específicas de espaçamento para formatação de shell.
 */
export interface ShellFormatterOptions extends FormatterOptions {
  spacing: SpacingOptions;
}

/**
 * Interface para opções específicas do formatador de intervalo de shell.
 * Estende as opções gerais de formatação de shell (`ShellFormatterOptions`) e adiciona:
 * - `reindent`: Se deve reindentar o intervalo selecionado.
 * - `baseIndent`: Nível de indentação base calculado a partir do contexto do documento (linhas anteriores à seleção).
 * - `continuationBlocks`: Blocos abertos em linha de continuação antes da seleção e ainda não fechados
 *   (ver `IndentState.continuationBlocks`), para o fechamento deles dentro da seleção encerrar a continuação.
 * - `parenBlocks`: Blocos abertos por um `(` no fim da linha antes da seleção e ainda não fechados (ver
 *   `IndentState.parenBlocks`), para o `)` dentro da seleção voltar ao nível da linha que os abriu.
 */
export interface ShellRangeFormatterOptions extends ShellFormatterOptions {
  reindent: boolean;
  baseIndent: number;
  continuationBlocks?: number[];
  parenBlocks?: ParenBlock[];
}

/**
 * Interface para a configuração de espaçamento efetiva aplicada a uma linha.
 * Estende as opções de espaçamento (`SpacingOptions`) com:
 * - `collapseSpaces`: Se deve colapsar múltiplos espaços em um único espaço, exceto para espaços iniciais (indentação) e espaços em comentários.
 */
export interface ShellSpacingConfig extends SpacingOptions {
  collapseSpaces: boolean;
}

/**
 * Interface para o resultado da execução do binário `shfmt` para formatação de shell. Permite representar:
 * - `success`: Se a formatação foi bem-sucedida.
 * - `formatted`: O texto formatado, presente apenas se `success` for true.
 * - `errorLine`: A linha onde ocorreu um erro de sintaxe, presente apenas se `success` for false.
 * - `errorColumn`: A coluna onde ocorreu um erro de sintaxe, presente apenas se `success` for false.
 * - `errorMessage`: A mensagem de erro detalhada, presente apenas se `success` for false.
 */
export interface ShfmtResult {
  success: boolean;
  formatted?: string;
  errorLine?: number;
  errorColumn?: number;
  errorMessage?: string;
}

/**
 * Interface para configurações de espaçamento em formatação de shell. Permite configurar:
 * - `spaceBeforeThenDo`: Se deve adicionar um espaço antes de `then` e `do` em comandos como `if` e `while`.
 * - `spaceAfterKeywords`: Se deve adicionar um espaço após palavras-chave como `if`, `while`, `until` antes de colchetes ou parênteses.
 * - `spaceBeforeFunctionBrace`: Se deve adicionar um espaço antes da chave de abertura em definições de função.
 */
export interface SpacingOptions {
  spaceBeforeThenDo: boolean;
  spaceAfterKeywords: boolean;
  spaceBeforeFunctionBrace: boolean;
}
