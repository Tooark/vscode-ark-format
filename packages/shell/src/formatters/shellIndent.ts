import { hasContinuationLine } from '@tooark/ark-format-shared/indent';
import { findCommentStartInLine, getCodePartsOnly, isFullLineComment, isShebang } from './shellLex';
import { IndentState, QuoteState } from './types';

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
const LEADING_OPERATOR_RE = /^\s*[|&]/;
// Marcador que ocupa o lugar de uma string removida do início da linha (ver getCodeForIndent).
const LEADING_STRING_MARK = '""';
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
  if (IF_START_RE.test(beforeInlineClose) && THEN_WORD_RE.test(beforeInlineClose)) {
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
 * (`|| {`, `| while read x; do`). Nesse caso um marcador ocupa o lugar da string, para o operador não
 * ser lido como o início da linha.
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @returns As partes de código da linha, com o marcador quando uma string antecede o operador inicial.
 */
export function getCodeForIndent (raw: string, quoteMode: QuoteState = 'code'): string {
  const code = getCodePartsOnly(raw, quoteMode);

  // A linha só começa com o operador quando ele é o primeiro caractere do texto original, em código normal
  if (LEADING_OPERATOR_RE.test(code) && !(quoteMode === 'code' && LEADING_OPERATOR_RE.test(raw))) {
    return `${LEADING_STRING_MARK} ${code.trimStart()}`;
  }

  return code;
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

  // Shebang e linhas vazias não afetam a indentação
  if (isShebang(trimmed) || trimmed === '') {
    return;
  }

  // Comentários de linha inteira não afetam a indentação
  if (isFullLineComment(trimmed)) {
    return;
  }

  // Primeira linha de código após um `while` sem `do`: se for o `do` (estilo Bash, com o `do` na
  // linha seguinte), ele fica no nível do `while` e abre o corpo; o nível dado pelo `while` é desfeito.
  if (st.whileAwaitingDo) {
    st.whileAwaitingDo = false;

    if (DO_ONLY_LINE_RE.test(trimmed)) {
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
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 */
export function indentAfterLine (trimmed: string, st: IndentState): void {
  // Shebang e linhas vazias não afetam a indentação
  if (isShebang(trimmed) || trimmed === '') {
    return;
  }

  // Comentários de linha inteira não afetam a indentação
  if (isFullLineComment(trimmed)) {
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

  const indentBeforeBlocks = st.indent;

  applyBlockRulesAfterLine(trimmed, st);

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
 * Função para aplicar as regras de abertura e fechamento de blocos após processar uma linha de código
 * que não continua na linha seguinte.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 */
function applyBlockRulesAfterLine (trimmed: string, st: IndentState): void {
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
  if (caseStack.length > 0 && !caseStack[caseStack.length - 1] && CASE_PATTERN_LINE_RE.test(trimmed) && !/^(;;?&?|;;&)/.test(trimmed)) {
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
