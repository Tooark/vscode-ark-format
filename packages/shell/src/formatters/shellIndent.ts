import { hasContinuationLine } from '@tooark/ark-format-shared/indent';
import { findCommentStartInLine, getCodePartsOnly, getQuoteModeAfterLine, isFullLineComment, isShebang } from './shellLex';
import { IndentState, ParenBlock, QuoteState } from './types';
import { updateIndentAfterLineWithContinuation } from './utils';

// Limites de palavra shell. Uma palavra só termina em espaço ou metacaractere (`;&|()<>`), e não em
// `-`, `=`, `.` etc. como o `\b` de regex: `end-of-line`, `end=5` e `done-task` são palavras comuns,
// não as palavras reservadas `end` e `done`.
const WORD_START = '(?<![^\\s;&|()<>])';
const WORD_END = '(?![^\\s;&|()<>])';
// Fim de `if`/`elif`: aceita também `[` colado (`if[ ... ]`), que o espaçamento separa em seguida.
const IF_WORD_END = '(?![^\\s;&|()<>[])';
// Fim de linha após uma palavra, com comentário inline opcional. O `#` só inicia um comentário no
// início de uma palavra, então precisa de espaço antes: `${#var}` no fim da linha não é `{` + comentário.
const END_AFTER_WORD = '(?:\\s+#.*|\\s*)$';
// Fim de linha após um metacaractere (`)`, `;;`), onde o comentário pode vir colado.
const END_AFTER_METACHAR = '\\s*(?:#.*)?$';

// Expressões regulares para identificar padrões de início de blocos e outros elementos que afetam a indentação
const CASE_BRANCH_TERMINATOR_RE = /^(?:;;|;&|;;&)\s*(?:#.*)?$/;
const CASE_BRANCH_TERMINATOR_INLINE_RE = /(?:;;|;&|;;&)\s*(?:#.*)?$/;
const CASE_IN_START_RE = new RegExp(`^case${WORD_END}.*${WORD_START}in${END_AFTER_WORD}`);
const THEN_LINE_RE = new RegExp(`${WORD_START}then${END_AFTER_WORD}`);
const ELIF_THEN_LINE_RE = new RegExp(`^elif${IF_WORD_END}.*;\\s*then${END_AFTER_WORD}`);
const DO_LINE_RE = new RegExp(`${WORD_START}do${END_AFTER_WORD}`);
const OPEN_BRACE_LINE_RE = new RegExp(`\\{${END_AFTER_WORD}`);
const CASE_PATTERN_LINE_RE = new RegExp(`\\)${END_AFTER_METACHAR}`);
const TCSH_CASE_LABEL_RE = new RegExp(`^case${WORD_END}.*:${END_AFTER_WORD}`);
const TCSH_DEFAULT_LABEL_RE = new RegExp(`^default:${END_AFTER_WORD}`);
const TCSH_CASE_LABEL_ONLY_RE = new RegExp(`^case${WORD_END}.*:\\s*$`);
const TCSH_DEFAULT_LABEL_ONLY_RE = /^default:\s*$/;
const IF_START_RE = new RegExp(`^(?:if|elif)${IF_WORD_END}`);
const ELSE_START_RE = new RegExp(`^else${WORD_END}`);
const ELSE_ELIF_START_RE = new RegExp(`^(?:else${WORD_END}|elif${IF_WORD_END})`);
const IF_END_START_RE = new RegExp(`^(?:fi|endif)${WORD_END}`);
const LOOP_END_START_RE = new RegExp(`^(?:done|end)${WORD_END}`);
const CASE_END_START_RE = new RegExp(`^(?:esac|endsw)${WORD_END}`);
const SWITCH_START_RE = new RegExp(`^switch${WORD_END}`);
const FOREACH_START_RE = new RegExp(`^foreach${WORD_END}`);
const WHILE_START_RE = new RegExp(`^while${WORD_END}`);
const DO_ONLY_LINE_RE = new RegExp(`^do${END_AFTER_WORD}`);
const DO_PAREN_LINE_RE = /^do\s*\($/;
const DO_WORD_RE = new RegExp(`${WORD_START}do${WORD_END}`);
const DONE_WORD_RE = new RegExp(`${WORD_START}done${WORD_END}`);
const BREAKSW_START_RE = new RegExp(`^breaksw${WORD_END}`);
const THEN_WORD_RE = new RegExp(`${WORD_START}then${WORD_END}`);
const FI_WORD_RE = new RegExp(`${WORD_START}fi${WORD_END}`);
const INLINE_IF_END_RE = new RegExp(`;\\s*(?:fi|endif)${WORD_END}`);
// Primeira palavra de uma linha de continuação quando ela está em posição de comando (ver commandStartOf).
// Só a primeira palavra da linha conta: em `a |` + `b | while read x; do` ou `cmd \` + `arg || {`,
// o comando da linha começou antes do bloco e o fechamento fica no nível do início do comando.
const COMPOUND_START_RE = new RegExp(`^(?:if|while|until|for|select|case)${IF_WORD_END}`);
const COMPOUND_HEADER_START_RE = new RegExp(`^(?:if|until|for|select)${IF_WORD_END}`);
const GROUP_START_LINE_RE = new RegExp(`^\\{${END_AFTER_WORD}`);
// Operador no início da linha (`| while ...` após `cmd \`) e no fim dela, com `\` opcional (`cmd | \`).
const LEADING_OPERATOR_PREFIX_RE = /^(?:\|\||&&|\|&?)\s*/;
const TRAILING_OPERATOR_RE = /(?:\||&&)(?:\s*\\)*\s*$/;
const LEADING_OPERATOR_RE = /^\s*[|&)]/;
// Marcador que ocupa o lugar de uma string removida do início ou do fim da linha (ver getCodeForIndent).
const STRING_MARK = '""';
// Blocos abertos por `(`: atribuição de array (`itens=(`, `itens+=(`, `[a]=(`), `{` antes do `(` e
// `case ... in`/`esac` em posição de comando, dentro de um texto analisado caractere a caractere.
const ARRAY_OPEN_RE = /[\w\]+]=\($/;
const BRACE_BEFORE_PAREN_RE = /(?:^|\s)\{\s*\($/;
const THEN_START_RE = new RegExp(`^then${WORD_END}`);
const CASE_WORD_RE = new RegExp(`${WORD_START}case(?=\\s.*${WORD_START}in${WORD_END})`, 'y');
const ESAC_WORD_RE = new RegExp(`${WORD_START}esac${WORD_END}`, 'y');
const COMMAND_POSITION_RE = /(?:^|[;&|(){]|(?:^|[\s;&|()])(?:then|do|else|elif|if|while|until|!))\s*$/;
const CLOSING_BRACE_WORD_RE = new RegExp(`${WORD_START}\\}${WORD_END}`);
const CASE_STACK_BY_STATE = new WeakMap<IndentState, boolean[]>();

/**
 * Função para obter a pilha de estados de case associada ao estado de indentação atual.
 * A pilha de estados de case é usada para rastrear se estamos dentro de um bloco de case e
 * se estamos dentro do corpo de um padrão específico.
 * @param st O estado atual de indentação.
 * @returns A pilha de estados de case associada ao estado de indentação atual.
 */
function getCaseStack (st: IndentState): boolean[] {
  let stack = CASE_STACK_BY_STATE.get(st);

  // Verifica se já existe uma pilha de estados de case para o estado de indentação atual.
  if (!stack) {
    stack = st.inCase ? [Boolean(st.inCasePatternBody)] : [];
    CASE_STACK_BY_STATE.set(st, stack);
  }

  return stack;
}

/**
 * Função para sincronizar os flags de estado de case no estado de indentação com a pilha de estados de case.
 * Esta função é chamada sempre que a pilha de estados de case é modificada para garantir que os flags `inCase`
 * e `inCasePatternBody` no estado de indentação estejam sempre consistentes com o conteúdo da pilha.
 * @param st O estado atual de indentação.
 * @param stack A pilha de estados de case que deve ser sincronizada com o estado de indentação.
 */
function syncCaseFlagsFromStack (st: IndentState, stack: boolean[]): void {
  st.inCase = stack.length > 0;
  st.inCasePatternBody = stack.length > 0 ? stack[stack.length - 1] : false;
}

/**
 * Função para verificar se uma linha de código abre um bloco de corpo de `if` ou `else` na próxima linha.
 * Esta função é necessária para lidar com casos onde o `then` está presente na mesma linha do `if` ou `elif`,
 * mas o corpo do bloco começa na próxima linha.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @returns `true` se a linha abrir um bloco de corpo de `if` ou `else` na próxima linha, `false` caso contrário.
 */
function opensIfBodyOnNextLine (trimmed: string): boolean {
  // Verifica se a linha começa com `if` ou `elif` e contém `then`, mas não tem `fi` após o `then`.
  const thenMatch = IF_START_RE.test(trimmed) ? THEN_WORD_RE.exec(trimmed) : null;

  if (!thenMatch) {
    return false;
  }

  const afterThen = trimmed.slice(thenMatch.index + thenMatch[0].length);

  return !FI_WORD_RE.test(afterThen);
}

/**
 * Função para verificar se uma linha de código abre um bloco de corpo de `else` na próxima linha.
 * Esta função é necessária para lidar com casos onde o `else` está presente na mesma linha do `if` ou `elif`,
 * mas o corpo do bloco começa na próxima linha.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @returns `true` se a linha abrir um bloco de corpo de `else` na próxima linha, `false` caso contrário.
 */
function opensElseBodyOnNextLine (trimmed: string): boolean {
  return ELSE_START_RE.test(trimmed) && !FI_WORD_RE.test(trimmed);
}

/**
 * Função para verificar se uma linha de código fecha um bloco de corpo de `if` ou `elif` que foi aberto na mesma linha.
 * Esta função é necessária para lidar com casos onde o `then` está presente na mesma linha do `if` ou `elif`,
 * e o bloco de corpo é fechado na mesma linha com `fi` ou `endif`.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @returns `true` se a linha fechar um bloco de corpo de `if` ou `elif` que foi aberto na mesma linha, `false` caso contrário.
 */
function closesIfBodyInlineOnCurrentLine (trimmed: string): boolean {
  // Linhas que terminam com `fi` ou `endif` não devem ser consideradas como fechamento de bloco inline, pois já são tratadas em dedentBeforeLine.
  if (IF_END_START_RE.test(trimmed)) {
    return false;
  }

  const withoutInlineComment = trimmed.replace(/\s+#.*$/, '');
  const inlineCloseMatch = INLINE_IF_END_RE.exec(withoutInlineComment);

  // Se não encontrar um fechamento inline de `fi` ou `endif`, retorna false.
  if (!inlineCloseMatch) {
    return false;
  }

  // Linhas começando com else/elif já fazem dedent em dedentBeforeLine.
  if (ELSE_ELIF_START_RE.test(withoutInlineComment)) {
    return false;
  }

  const beforeInlineClose = withoutInlineComment.slice(0, inlineCloseMatch.index);

  // if/elif completo em uma única linha (abre e fecha na mesma linha) não deve alterar a indentação da próxima linha.
  // O mesmo vale quando o `if` abriu um `(` em uma linha anterior: `); then b; fi`.
  if ((IF_START_RE.test(beforeInlineClose) || beforeInlineClose.startsWith(')')) && THEN_WORD_RE.test(beforeInlineClose)) {
    return false;
  }

  return true;
}

/**
 * Função para obter o comando que começa em uma linha de continuação, quando a primeira palavra dela
 * está em posição de comando: depois de um operador no fim da linha anterior (`cmd |`, `cmd &&`) ou
 * no início da própria linha (`| while ...` após `cmd \`). Depois de um `\` simples, a primeira
 * palavra é um argumento do comando anterior (`echo waiting \` + `for server`), e não uma palavra reservada.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 * @returns O texto a partir da primeira palavra em posição de comando, ou `null` se ela for um argumento.
 */
function commandStartOf (trimmed: string, st: IndentState): string | null {
  const operator = LEADING_OPERATOR_PREFIX_RE.exec(trimmed);

  if (operator) {
    return trimmed.slice(operator[0].length);
  }

  return st.continuationAfterOperator ? trimmed : null;
}

/**
 * Função para verificar se a linha começa com um comando composto: `while`, `until`, `for`,
 * `select`, `if` ou `case` como primeira palavra, ou um grupo `{` sozinho na linha.
 * Distingue `cmd |` + `while read x; do`, em que o laço começa na linha continuada, de `if a &&` +
 * `b; then`, em que o `then` pertence ao `if` da primeira linha do comando.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 * @returns `true` se a linha começar com um comando composto, `false` caso contrário.
 */
function startsCompoundCommand (trimmed: string, st: IndentState): boolean {
  const command = commandStartOf(trimmed, st);

  return command !== null && (COMPOUND_START_RE.test(command) || GROUP_START_LINE_RE.test(command));
}

/**
 * Função para verificar se a linha inicia um `for`, `until`, `select` ou `if` e não traz o `do`/`then`
 * dele, que então é esperado na linha seguinte. O `while` não entra aqui: sem `do`, ele já abre um
 * nível (ver `whileAwaitingDo`).
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 * @returns `true` se a linha for apenas o cabeçalho de um comando composto, `false` caso contrário.
 */
function isCompoundHeaderAwaitingOpener (trimmed: string, st: IndentState): boolean {
  const command = commandStartOf(trimmed, st);

  return command !== null && COMPOUND_HEADER_START_RE.test(command) && !DO_WORD_RE.test(trimmed) && !THEN_WORD_RE.test(trimmed);
}

/**
 * Função para retomar a continuação quando a linha atual fecha um bloco aberto na última linha de um
 * comando continuado. Deve ser chamada depois de o fechamento (`done`, `fi`, `esac`, `}`) remover o
 * nível do bloco: nesse ponto `st.indent` é o nível da linha que abriu o bloco.
 * Com a continuação retomada, o nível dela é removido depois da linha (`done`) ou mantido para as
 * linhas seguintes do mesmo comando (`done |` seguido de `sort`).
 * @param st O estado atual de indentação.
 * @returns `true` se a linha fechou um bloco aberto em linha de continuação, `false` caso contrário.
 */
function resumeContinuationAfterBlock (st: IndentState): boolean {
  const blocks = st.continuationBlocks;

  if (!blocks) {
    return false;
  }

  // Uma continuação pode ter ficado pendente no corpo do bloco (ex.: comando continuado cuja última
  // linha é só uma string ou um comentário). O nível dela não faz parte do nível do fechamento.
  const level = st.continuation ? st.indent - 1 : st.indent;

  // Descarta blocos mais profundos que o nível atual: só sobram em entrada com blocos desbalanceados.
  while (blocks.length > 0 && blocks[blocks.length - 1] > level) {
    blocks.pop();
  }

  if (blocks.length === 0 || blocks[blocks.length - 1] !== level) {
    return false;
  }

  blocks.pop();
  st.indent = level;
  st.continuation = true;

  return true;
}

/**
 * Função para obter os níveis que a linha abre antes do `(` do fim dela e que não são fechados nela,
 * como em `for d in *; do (`. As regras de bloco só reconhecem essas palavras no fim da linha.
 * @param trimmed A linha de código já trimada, terminada em `(`.
 * @returns A quantidade de níveis, negativa se a linha fecha mais blocos do que abre.
 */
function bodyIndentBeforeParen (trimmed: string): number {
  const doMatch = DO_WORD_RE.exec(trimmed);
  const opensLoop = doMatch !== null && !DONE_WORD_RE.test(trimmed.slice(doMatch.index + doMatch[0].length));
  const opensIf = opensIfBodyOnNextLine(trimmed) || opensElseBodyOnNextLine(trimmed) || THEN_START_RE.test(trimmed);
  const opens = opensLoop || opensIf || BRACE_BEFORE_PAREN_RE.test(trimmed);

  return Number(opens) - Number(closesIfBodyInlineOnCurrentLine(trimmed));
}

/**
 * Função para abrir um bloco no `(` do fim da linha. O corpo fica um nível à direita da linha, e o
 * estado de fora é guardado para voltar no `)`.
 * @param trimmed A linha de código já trimada, terminada em `(`.
 * @param st O estado atual de indentação, ainda com o nível em que a linha foi escrita.
 */
function openParenBlock (trimmed: string, st: IndentState): void {
  (st.parenBlocks ??= []).push({
    indent: st.indent,
    continuation: st.continuation,
    bodyIndent: bodyIndentBeforeParen(trimmed),
    startsCompound: st.continuation && startsCompoundCommand(trimmed, st),
    array: ARRAY_OPEN_RE.test(trimmed),
    openCases: [0],
    caseStack: getCaseStack(st),
    continuationBlocks: st.continuationBlocks ?? []
  });

  CASE_STACK_BY_STATE.set(st, []);
  syncCaseFlagsFromStack(st, []);
  st.continuationBlocks = [];
  st.compoundAwaitingOpener = false;
  st.continuation = false;
  st.indent += 1;
}

/**
 * Função para tratar um `)`. Se for o par do `(` que abriu o bloco mais interno, fecha o bloco e
 * devolve o estado de fora dele.
 * @param st O estado atual de indentação.
 * @returns Os níveis que passam a valer depois da linha se o `)` fechou um bloco, ou `null` se ele é o
 * par de outro parêntese, o fim de um padrão de `case` ou não tem bloco aberto.
 */
function closeParen (st: IndentState): number | null {
  const block = st.parenBlocks?.[st.parenBlocks.length - 1];

  // Fora de um bloco, ou no padrão de um `case` (`a)`), o `)` não fecha nada
  if (!block || block.openCases[block.openCases.length - 1] > 0) {
    return null;
  }

  block.openCases.pop();

  // Ainda há parênteses do bloco abertos: este `)` era o par de um `(` do meio de uma linha
  if (block.openCases.length > 0) {
    return null;
  }

  st.parenBlocks?.pop();
  CASE_STACK_BY_STATE.set(st, block.caseStack);
  syncCaseFlagsFromStack(st, block.caseStack);
  st.continuationBlocks = block.continuationBlocks;
  st.compoundAwaitingOpener = block.startsCompound;
  st.whileAwaitingDo = false;
  st.continuation = block.continuation;
  st.indent = block.indent;

  return block.bodyIndent;
}

/**
 * Função para percorrer os parênteses de uma linha, fechando os blocos cujo `)` está nela e contando
 * os que são abertos e fechados no meio do texto.
 * @param text O texto de controle da linha, sem as strings.
 * @param start A posição inicial, depois dos `)` já tratados em dedentBeforeLine.
 * @param st O estado atual de indentação.
 * @returns `bodyIndent`: os níveis que passam a valer depois da linha, ou `null` se ela não fechou
 * bloco; `opens`: se a linha termina em um `(`, que abre um bloco.
 */
function scanParens (text: string, start: number, st: IndentState): { bodyIndent: number | null; opens: boolean } {
  let bodyIndent: number | null = null;

  for (let i = start; i < text.length; i++) {
    const ch = text[i];

    // Caractere escapado (`\(` e `\)` do find) não é parêntese de código
    if (ch === '\\') {
      i++;
      continue;
    }

    if (ch === ')') {
      bodyIndent = closeParen(st) ?? bodyIndent;
      continue;
    }

    if (ch === '(' && i === text.length - 1) {
      return { bodyIndent, opens: true };
    }

    const block = st.parenBlocks?.[st.parenBlocks.length - 1];

    if (block) {
      trackParenOrCase(text, i, block);
    }
  }

  return { bodyIndent, opens: false };
}

/**
 * Função para registrar, no bloco mais interno, um `(` do meio da linha ou uma palavra `case`/`esac`.
 * @param text O texto de controle da linha, sem as strings.
 * @param i A posição atual.
 * @param block O bloco mais interno.
 */
function trackParenOrCase (text: string, i: number, block: ParenBlock): void {
  const { openCases } = block;
  const last = openCases.length - 1;

  if (text[i] === '(') {
    openCases.push(0);

    return;
  }

  // Na lista de um array não há comandos: `case` e `esac` são itens
  if (block.array && last === 0) {
    return;
  }

  CASE_WORD_RE.lastIndex = i;
  ESAC_WORD_RE.lastIndex = i;

  if (CASE_WORD_RE.test(text) && COMMAND_POSITION_RE.test(text.slice(0, i))) {
    openCases[last]++;
  } else if (openCases[last] > 0 && ESAC_WORD_RE.test(text) && COMMAND_POSITION_RE.test(text.slice(0, i))) {
    openCases[last]--;
  }
}

/**
 * Função para fechar os blocos cujos `)` estão no início da linha, antes de ela ser escrita.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 * @returns `true` se a linha fechou um bloco e já está no nível da linha que o abriu.
 */
function closeLeadingParens (trimmed: string, st: IndentState): boolean {
  const leading = /^\)[)\s]*/.exec(trimmed);

  if (!leading) {
    return false;
  }

  const { bodyIndent } = scanParens(leading[0], 0, st);

  st.leadingParens = { end: leading[0].length, bodyIndent };

  return bodyIndent !== null;
}

/**
 * Função para verificar se a linha é um item da lista de um array, e não um comando.
 * @param st O estado atual de indentação.
 * @returns `true` se o bloco mais interno for a lista de um array.
 */
function isInArrayList (st: IndentState): boolean {
  return Boolean(st.parenBlocks?.[st.parenBlocks.length - 1]?.array);
}

/**
 * Função para criar o estado inicial de indentação.
 * @returns O estado inicial de indentação.
 */
export function createInitialState (): IndentState {
  return {
    indent: 0,
    inHeredoc: false,
    heredocEnd: '',
    inCase: false,
    inCasePatternBody: false,
    continuation: false
  };
}

/**
 * Função para verificar se uma linha é uma continuação de linha (line continuation) em shell script.
 * Uma linha é considerada uma continuação de linha se termina com uma barra invertida (`\`) que não é escapada por outra barra invertida.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @returns `true` se a linha for uma continuação de linha, `false` caso contrário.
 */
export function isLineContinuation (trimmed: string): boolean {
  return hasContinuationLine(trimmed, '\\');
}

/**
 * Função para verificar se uma linha original continua na linha seguinte, desconsiderando o texto
 * de um comentário: `x=1 # a | b |` e `x=1 # C:\` terminam em `|` e `\`, mas não continuam.
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @returns `true` se o código da linha terminar com continuação, `false` caso contrário.
 */
export function continuesOnNextLine (raw: string, quoteMode: QuoteState = 'code'): boolean {
  const commentStart = findCommentStartInLine(raw, quoteMode);

  return isLineContinuation((commentStart === -1 ? raw : raw.slice(0, commentStart)).trim());
}

/**
 * Função para obter as partes de código de uma linha (fora de aspas) usadas nas decisões de indentação.
 * Como as strings são removidas, `"texto" || {` ficaria igual a uma linha que começa com o operador
 * (`|| {`, `| while read x; do`), `"b")` igual a uma que começa com `)`, e `x=("a"` igual a uma que
 * termina em `(`. Nesses casos um marcador ocupa o lugar da string.
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @returns As partes de código da linha, com o marcador quando havia uma string antes do operador ou do
 * `)` inicial, ou depois do `(` final.
 */
export function getCodeForIndent (raw: string, quoteMode: QuoteState = 'code'): string {
  let code = getCodePartsOnly(raw, quoteMode);

  // A linha só começa com o operador quando ele é o primeiro caractere do texto original, em código normal
  if (LEADING_OPERATOR_RE.test(code) && !(quoteMode === 'code' && LEADING_OPERATOR_RE.test(raw))) {
    code = `${STRING_MARK} ${code.trimStart()}`;
  }

  // A linha só termina em `(` quando ele é o último caractere do código original, sem string depois
  if (code.trimEnd().endsWith('(') && !endsWithOpenParen(raw, quoteMode)) {
    code = `${code.trimEnd()} ${STRING_MARK}`;
  }

  return code;
}

/**
 * Função para verificar se o último caractere de código da linha original é um `(`, desconsiderando
 * espaços e comentário.
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @returns `true` se a linha terminar em `(` fora de qualquer string.
 */
function endsWithOpenParen (raw: string, quoteMode: QuoteState): boolean {
  const commentStart = findCommentStartInLine(raw, quoteMode);
  const code = commentStart === -1 ? raw : raw.slice(0, commentStart);

  return code.trimEnd().endsWith('(') && getQuoteModeAfterLine(raw, quoteMode) === 'code';
}

/**
 * Função para obter o texto de controle de uma linha: as partes de código usadas nas decisões de
 * indentação, com o sinal de continuação mantido mesmo quando ele ocorre dentro de uma string
 * multilinha. Isso permite aplicar o recuo correto em comandos quebrados dentro de "$(...)".
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @returns O texto de controle da linha, já trimado.
 */
export function getControlText (raw: string, quoteMode: QuoteState): string {
  const code = getCodeForIndent(raw, quoteMode).trim();

  return continuesOnNextLine(raw, quoteMode) ? `${code} \\`.trim() : code;
}

/**
 * Função para ajustar a indentação antes de processar uma linha de código.
 * Esta função verifica se a linha atual é um terminador de bloco (como `fi`, `done`, `esac`, etc.)
 * e, se for, reduz a indentação para a próxima linha.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 */
export function dedentBeforeLine (trimmed: string, st: IndentState): void {
  const caseStack = getCaseStack(st);

  st.leadingParens = undefined;

  // Shebang e linhas vazias não afetam a indentação
  if (isShebang(trimmed) || trimmed === '') {
    return;
  }

  // Comentários de linha inteira não afetam a indentação
  if (isFullLineComment(trimmed)) {
    return;
  }

  // O `)` que fecha um bloco fica no nível da linha que o abriu. Na lista de um array, as demais
  // linhas são itens: palavras como `done` e `fi` não fecham blocos.
  if (closeLeadingParens(trimmed, st) || isInArrayList(st)) {
    return;
  }

  // Primeira linha de código após um `while` sem `do`: se for o `do` (estilo Bash, com o `do` na
  // linha seguinte), ele fica no nível do `while` e abre o corpo; o nível dado pelo `while` é desfeito.
  if (st.whileAwaitingDo) {
    st.whileAwaitingDo = false;

    if (DO_ONLY_LINE_RE.test(trimmed) || DO_PAREN_LINE_RE.test(trimmed)) {
      st.indent = Math.max(0, st.indent - 1);

      return;
    }
  }

  // Linha no meio de um comando continuado (vem de uma continuação e também continua) é argumento,
  // e não o fechamento de um bloco: em `for w in \`, itens como `end \` e `done \` são apenas palavras.
  // A última linha do comando não entra aqui, pois o estado de continuação pode ter ficado pendente
  // (ex.: após um argumento só com string ou um comentário) e a linha ser um fechamento real.
  if (st.continuation && isLineContinuation(trimmed)) {
    return;
  }

  // caso termine com: ;; ; ;& ;;&
  if (caseStack.length > 0 && caseStack[caseStack.length - 1] && (/^(;;?&?|;;&)/.test(trimmed) || CASE_BRANCH_TERMINATOR_RE.test(trimmed))) {
    st.indent = Math.max(0, st.indent - 1);
    caseStack[caseStack.length - 1] = false;
    syncCaseFlagsFromStack(st, caseStack);

    return;
  }

  // tcsh switch labels: dedenta o corpo anterior para alinhar novo case/default
  if (caseStack.length > 0 && caseStack[caseStack.length - 1] && (TCSH_CASE_LABEL_ONLY_RE.test(trimmed) || TCSH_DEFAULT_LABEL_ONLY_RE.test(trimmed))) {
    st.indent = Math.max(0, st.indent - 1);
    caseStack[caseStack.length - 1] = false;
    syncCaseFlagsFromStack(st, caseStack);

    return;
  }

  // Blocos de controle
  if (IF_END_START_RE.test(trimmed)) {
    st.indent = Math.max(0, st.indent - 1);
    resumeContinuationAfterBlock(st);

    return;
  }

  // Blocos de loop - suporte legado tcsh (foreach/while)
  if (LOOP_END_START_RE.test(trimmed)) {
    st.indent = Math.max(0, st.indent - 1);
    resumeContinuationAfterBlock(st);

    return;
  }

  // Blocos de case
  if (CASE_END_START_RE.test(trimmed)) {
    // Se estiver dentro de um bloco de case, precisa verificar se está dentro do corpo de um padrão
    if (caseStack.length > 0 && caseStack[caseStack.length - 1]) {
      st.indent = Math.max(0, st.indent - 1);
      caseStack[caseStack.length - 1] = false;
    }

    if (caseStack.length > 0) {
      caseStack.pop();
    }

    st.indent = Math.max(0, st.indent - 1);
    syncCaseFlagsFromStack(st, caseStack);
    resumeContinuationAfterBlock(st);

    return;
  }

  // Blocos de função
  if (ELSE_ELIF_START_RE.test(trimmed)) {
    st.indent = Math.max(0, st.indent - 1);

    return;
  }

  // Blocos de código
  if (/^\}/.test(trimmed)) {
    st.indent = Math.max(0, st.indent - 1);
    resumeContinuationAfterBlock(st);

    return;
  }
}

/**
 * Função para ajustar a indentação após processar uma linha de código.
 * Esta função verifica se a linha atual é um iniciador de bloco (como `if`, `for`, `case`, etc.) e, se for, aumenta a indentação para a próxima linha.
 * Quando a linha é a última de um comando continuado e um comando composto começa nela e fica
 * aberto (`cmd |` seguido de `while ...; do`), o nível da continuação é mantido até o fechamento
 * do bloco, para o corpo ficar um nível à direita da linha que o abriu e o fechamento alinhado a ela.
 * Um `(` no fim da linha também abre um bloco, fechado pelo `)` correspondente (ver `ParenBlock`).
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 */
export function indentAfterLine (trimmed: string, st: IndentState): void {
  const leadingParens = st.leadingParens;

  st.leadingParens = undefined;

  // Shebang e linhas vazias não afetam a indentação
  if (isShebang(trimmed) || trimmed === '') {
    return;
  }

  // Comentários de linha inteira não afetam a indentação
  if (isFullLineComment(trimmed)) {
    return;
  }

  const parens = scanParens(trimmed, leadingParens?.end ?? 0, st);
  const bodyIndent = parens.bodyIndent ?? leadingParens?.bodyIndent ?? null;
  const closedParenBlock = bodyIndent !== null;

  if (closedParenBlock) {
    applyBodyIndent(trimmed, bodyIndent, st);
  }

  if (parens.opens) {
    openParenBlock(trimmed, st);

    return;
  }

  // Continuação de linha — mantém o estado de indentação para a próxima linha
  if (isLineContinuation(trimmed)) {
    st.compoundAwaitingOpener = false;
    st.continuationAfterOperator = TRAILING_OPERATOR_RE.test(trimmed);

    // Primeira linha de continuação — adiciona indentação para a próxima linha
    if (!st.continuation) {
      st.indent += 1;
      st.continuation = true;
    }

    return;
  }

  const endsContinuation = st.continuation;
  const awaitedOpener = Boolean(st.compoundAwaitingOpener);

  st.compoundAwaitingOpener = false;

  // Fim da continuação — remove a indentação temporária após esta linha ser processada
  if (st.continuation) {
    st.indent = Math.max(0, st.indent - 1);
    st.continuation = false;
  }

  // Itens de um array não abrem nem fecham blocos
  if (isInArrayList(st)) {
    return;
  }

  const indentBeforeBlocks = st.indent;

  applyBlockRulesAfterLine(trimmed, st, closedParenBlock);

  // As regras abaixo só valem para a última linha de um comando continuado
  if (!endsContinuation) {
    return;
  }

  // Bloco aberto por um comando composto que começa na linha continuada (ou cujo cabeçalho veio na
  // linha anterior): o nível da continuação vale até o fechamento do bloco (resumeContinuationAfterBlock).
  if (st.indent > indentBeforeBlocks && (awaitedOpener || startsCompoundCommand(trimmed, st))) {
    (st.continuationBlocks ??= []).push(indentBeforeBlocks + 1);
    st.indent += 1;

    return;
  }

  // Cabeçalho sem o `do`/`then` (`for x in a b` com o `do` na linha seguinte): a continuação
  // segue até a próxima linha de código, para o `do`/`then` ficar no nível do cabeçalho.
  if (st.indent === indentBeforeBlocks && isCompoundHeaderAwaitingOpener(trimmed, st)) {
    st.indent += 1;
    st.continuation = true;
    st.compoundAwaitingOpener = true;
  }
}

/**
 * Função para aplicar, depois da linha que fecha um bloco de parênteses, os níveis abertos antes do
 * `(` (`for ...; do (`). O `fi` na mesma linha do `)` é tratado pelas regras de bloco; o `done` e o
 * `}`, aqui: em `); done`, o laço termina na própria linha.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param bodyIndent Os níveis guardados na abertura do bloco.
 * @param st O estado atual de indentação.
 */
function applyBodyIndent (trimmed: string, bodyIndent: number, st: IndentState): void {
  if (bodyIndent > 0 && (DONE_WORD_RE.test(trimmed) || CLOSING_BRACE_WORD_RE.test(trimmed))) {
    return;
  }

  st.indent = Math.max(0, st.indent + bodyIndent);
}

/**
 * Função para atualizar o estado de indentação depois de uma linha que começa dentro de uma string
 * multilinha e que, por isso, não passa pelas regras normais. Quando a string termina na linha, o
 * código depois dela é tratado como o de qualquer outra; senão, só os parênteses são contados.
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @param nextQuoteMode O estado de aspas depois da linha.
 * @param st O estado atual de indentação.
 */
export function indentAfterQuotedLine (raw: string, quoteMode: QuoteState, nextQuoteMode: QuoteState, st: IndentState): void {
  const controlText = getControlText(raw, quoteMode);

  if (nextQuoteMode === 'code') {
    updateIndentAfterLineWithContinuation(controlText, st, indentAfterLine);
  } else {
    trackParensInQuotedLine(controlText, st);
  }
}

/**
 * Função para contar os parênteses de uma linha que começa e termina dentro de uma string multilinha,
 * mas tem código no meio (`fim' $(cmd 'início`). Sem isso, o `)` do bloco seria pareado com outro `(`.
 * @param controlText O texto de controle da linha.
 * @param st O estado atual de indentação.
 */
export function trackParensInQuotedLine (controlText: string, st: IndentState): void {
  const { bodyIndent } = scanParens(controlText, 0, st);

  if (bodyIndent !== null) {
    applyBodyIndent(controlText, bodyIndent, st);
  }
}

/**
 * Função para aplicar as regras de abertura e fechamento de blocos após processar uma linha de código
 * que não continua na linha seguinte.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 * @param closedParenBlock Se um `)` da linha fechou um bloco: ele não é o fim de um padrão de `case`.
 */
function applyBlockRulesAfterLine (trimmed: string, st: IndentState, closedParenBlock: boolean): void {
  const caseStack = getCaseStack(st);

  // Verifica se a linha fecha um bloco de corpo de `if` ou `elif` que foi aberto na mesma linha
  if (closesIfBodyInlineOnCurrentLine(trimmed)) {
    st.indent = Math.max(0, st.indent - 1);

    // O `fi` no fim da linha também pode fechar um bloco aberto em linha de continuação
    if (resumeContinuationAfterBlock(st)) {
      st.indent = Math.max(0, st.indent - 1);
      st.continuation = false;
    }
  }

  // Blocos de controle - bloco case
  if (CASE_IN_START_RE.test(trimmed)) {
    st.indent += 1;
    caseStack.push(false);
    syncCaseFlagsFromStack(st, caseStack);

    return;
  }

  // Bloco switch (tcsh)
  if (SWITCH_START_RE.test(trimmed)) {
    st.indent += 1;
    caseStack.push(false);
    syncCaseFlagsFromStack(st, caseStack);

    return;
  }

  // Blocos then, else, elif
  if (THEN_LINE_RE.test(trimmed) || ELIF_THEN_LINE_RE.test(trimmed) || opensIfBodyOnNextLine(trimmed) || opensElseBodyOnNextLine(trimmed)) {
    st.indent += 1;

    return;
  }

  // Blocos de loop - suporte legado tcsh (foreach, while)
  if (DO_LINE_RE.test(trimmed) || FOREACH_START_RE.test(trimmed)) {
    st.indent += 1;

    return;
  }

  // Laço while sem `do` no fim da linha
  if (WHILE_START_RE.test(trimmed)) {
    const doMatch = DO_WORD_RE.exec(trimmed);

    // `while ...; do ...` com corpo na mesma linha (Bash): só abre bloco se o `done` não estiver nela
    if (doMatch) {
      if (!DONE_WORD_RE.test(trimmed.slice(doMatch.index + doMatch[0].length))) {
        st.indent += 1;
      }

      return;
    }

    // Sem `do` na linha: `while (expr)` do tcsh, cujo corpo começa na próxima linha, ou `while` do
    // Bash com o `do` na linha seguinte. Nesse último caso o `do` desfaz este nível (dedentBeforeLine).
    st.indent += 1;
    st.whileAwaitingDo = true;

    return;
  }

  // Blocos {
  if (OPEN_BRACE_LINE_RE.test(trimmed)) {
    st.indent += 1;

    return;
  }

  // Padrões de case
  if (
    caseStack.length > 0 && !caseStack[caseStack.length - 1] && !closedParenBlock
    && CASE_PATTERN_LINE_RE.test(trimmed) && !/^(;;?&?|;;&)/.test(trimmed)
  ) {
    st.indent += 1;
    caseStack[caseStack.length - 1] = true;
    syncCaseFlagsFromStack(st, caseStack);

    return;
  }

  if (caseStack.length > 0 && caseStack[caseStack.length - 1] && CASE_BRANCH_TERMINATOR_INLINE_RE.test(trimmed)) {
    st.indent = Math.max(0, st.indent - 1);
    caseStack[caseStack.length - 1] = false;
    syncCaseFlagsFromStack(st, caseStack);

    return;
  }

  // Labels de switch tcsh
  if (caseStack.length > 0 && !caseStack[caseStack.length - 1] && (TCSH_CASE_LABEL_RE.test(trimmed) || TCSH_DEFAULT_LABEL_RE.test(trimmed))) {
    st.indent += 1;
    caseStack[caseStack.length - 1] = true;
    syncCaseFlagsFromStack(st, caseStack);

    return;
  }

  // Terminador de bloco de label tcsh
  if (caseStack.length > 0 && caseStack[caseStack.length - 1] && BREAKSW_START_RE.test(trimmed)) {
    st.indent = Math.max(0, st.indent - 1);
    caseStack[caseStack.length - 1] = false;
    syncCaseFlagsFromStack(st, caseStack);
  }
}
