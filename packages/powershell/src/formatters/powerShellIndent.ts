import { hasContinuationLine } from '@tooark/ark-format-shared/indent';
import { getCodePartsOnly, isFullLineComment, isShebang } from './powerShellLex';
import { IndentState, QuoteState } from './types';
import { updateIndentAfterLineWithContinuation } from './utils';

/**
 * Função para calcular o saldo de um par de delimitadores em uma linha (aberturas menos fechamentos).
 * Recebe apenas as partes de código da linha (strings, comentários e variáveis `${...}` já removidos
 * pelo chamador via `getCodePartsOnly`), então delimitadores literais não contam. Um delimitador
 * escapado por crase (`` `{ ``) também não conta.
 * @param text O texto de controle da linha (apenas código).
 * @param open O caractere de abertura (`(` ou `{`).
 * @param close O caractere de fechamento (`)` ou `}`).
 * @returns O saldo: positivo quando a linha abre sem fechar, negativo quando fecha.
 */
function netBalance (text: string, open: string, close: string): number {
  let balance = 0;

  // Percorre os caracteres somando aberturas e subtraindo fechamentos
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (ch === '`') {
      i++;
    } else if (ch === open) {
      balance++;
    } else if (ch === close) {
      balance--;
    }
  }

  return balance;
}

/**
 * Função para aplicar à pilha os parênteses de uma linha, na ordem em que aparecem.
 * Cada `(` empilha um item que indica se o parêntese soma um nível; cada `)` fecha o parêntese do
 * topo e só remove um nível se ele tiver somado. Um `)` sem abertura pendente é ignorado e um
 * parêntese escapado por crase (`` `( ``) não conta.
 * @param text O texto de controle da linha (apenas código).
 * @param stack A pilha de parênteses pendentes, alterada no lugar.
 * @param indents Se os parênteses abertos nesta linha somam um nível.
 * @returns A variação de nível causada pelos parênteses da linha.
 */
function applyParens (text: string, stack: boolean[], indents: boolean): number {
  let delta = 0;

  // Percorre os caracteres empilhando aberturas e desempilhando fechamentos
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (ch === '`') {
      i++;
    } else if (ch === '(') {
      stack.push(indents);
      delta += indents ? 1 : 0;
    } else if (ch === ')' && stack.length > 0) {
      delta -= stack.pop() ? 1 : 0;
    }
  }

  return delta;
}

/**
 * Função para contar quantos dos parênteses mais internos da pilha somaram um nível.
 * Usada para os `)` que iniciam uma linha: só os que fecham um parêntese que somou um nível
 * reduzem a indentação da própria linha.
 * @param stack A pilha de parênteses pendentes.
 * @param count Quantos parênteses do topo considerar.
 * @returns A quantidade de parênteses, entre os `count` do topo, que somaram um nível.
 */
function countIndentingParens (stack: readonly boolean[], count: number): number {
  let total = 0;

  // Percorre a pilha do topo para a base, no máximo `count` itens
  for (let i = stack.length - 1; i >= 0 && i >= stack.length - count; i--) {
    total += stack[i] ? 1 : 0;
  }

  return total;
}

/**
 * Função para contar os fechamentos (`}` e `)`) que iniciam uma linha, como em `}`, `})` ou `))`.
 * Esses fechamentos alinham a linha com a que abriu o bloco, por isso reduzem o nível antes de a
 * linha ser escrita.
 * @param trimmed A linha de código já trimada.
 * @returns A quantidade de `}` e de `)` na sequência inicial de fechamentos.
 */
function countLeadingClosers (trimmed: string): { braces: number; parens: number } {
  let braces = 0;
  let parens = 0;

  // Percorre a sequência inicial de fechamentos, aceitando espaços entre eles
  for (const ch of trimmed) {
    if (ch === '}') {
      braces++;
    } else if (ch === ')') {
      parens++;
    } else if (ch !== ' ' && ch !== '	') {
      break;
    }
  }

  return { braces, parens };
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
    continuation: false,
    parenStack: []
  };
}

/**
 * Função para verificar se uma linha é uma continuação de linha (line continuation) em PowerShell.
 * Uma linha é considerada uma continuação de linha se termina com uma crase (`) que não é escapada por outra crase.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @returns `true` se a linha for uma continuação de linha, `false` caso contrário.
 */
export function isLineContinuation (trimmed: string): boolean {
  return hasContinuationLine(trimmed, '`');
}

/**
 * Função para ajustar a indentação antes de processar uma linha de código.
 * Esta função verifica se a linha atual começa fechando blocos (`}`) ou parênteses multilinha (`)`)
 * e, se for o caso, reduz a indentação para que a linha fique alinhada com a que os abriu.
 * Cláusulas `else`, `elseif`, `catch` e `finally` em linha própria não precisam de ajuste: o bloco
 * anterior já foi fechado pelas chaves, seja em `}` isolado, em `... }` ou em `{ ... }` de uma linha.
 * @param trimmed A linha de código já trimada (sem espaços em branco no início e no fim).
 * @param st O estado atual de indentação.
 */
export function dedentBeforeLine (trimmed: string, st: IndentState): void {
  // Shebang e linhas vazias não afetam a indentação
  if (isShebang(trimmed) || trimmed === '') {
    return;
  }

  // Comentários de linha inteira não afetam a indentação
  if (isFullLineComment(trimmed)) {
    return;
  }

  // Alinha os fechamentos no início da linha: cada `}` fecha um bloco e cada `)` fecha um
  // parêntese multilinha (arrays `@(...)`, subexpressões `$(...)`, chamadas com argumentos
  // quebrados e blocos `param (...)`). Só dedentam os `)` que fecham um parêntese que somou um
  // nível; um `)` sem abertura pendente não dedenta.
  const leading = countLeadingClosers(trimmed);
  const closes = leading.braces + countIndentingParens(st.parenStack, leading.parens);

  if (closes > 0) {
    st.indent = Math.max(0, st.indent - closes);
  }
}

/**
 * Função para ajustar a indentação após processar uma linha de código.
 * Esta função aplica à próxima linha o saldo de chaves e de parênteses da linha atual e a
 * indentação temporária de uma continuação de linha.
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

  // Fechamentos no início da linha já reduziram o nível em dedentBeforeLine — não reduzem de novo
  const leading = countLeadingClosers(trimmed);

  // Blocos PowerShell delimitados por chaves: o nível acompanha o saldo de `{` e `}` da linha.
  // Assim `if ($a) { 1 }` não altera o nível, `function f { param($a)` abre um bloco e
  // `Write-Host 1 }` fecha um. O saldo vale também em linhas de continuação: um bloco aberto
  // em uma linha terminada em crase ou `|` e fechado na linha seguinte precisa fechar a conta.
  st.indent = Math.max(0, st.indent + netBalance(trimmed, '{', '}') + leading.braces);

  const continues = isLineContinuation(trimmed);

  // Parênteses multilinha: `(`, `@(` ou `$(` abertos sem fechamento na mesma linha
  // (arrays, subexpressões, chamadas com argumentos quebrados, blocos `param (...)`)
  // aumentam o nível para o conteúdo interno; fechamentos correspondentes reduzem.
  // Os abertos em uma linha de continuação não somam nível, pois a continuação já indenta,
  // mas entram na pilha: assim o `)` deles não fecha um `@(` externo. Os fechamentos contam
  // em qualquer linha: um `@(` fechado em uma linha terminada em `|` ou crase (`}) } |`) não
  // deixa o nível aberto até o fim do arquivo.
  const leadingParens = countIndentingParens(st.parenStack, leading.parens);
  const parenDelta = applyParens(trimmed, st.parenStack, !continues);

  st.indent = Math.max(0, st.indent + parenDelta + leadingParens);

  // Continuação de linha — mantém o estado de indentação para a próxima linha
  if (continues) {
    // Primeira linha de continuação — adiciona indentação para a próxima linha
    if (!st.continuation) {
      st.indent += 1;
      st.continuation = true;
    }

    return;
  }

  // Fim da continuação — remove a indentação temporária após esta linha ser processada
  if (st.continuation) {
    st.indent = Math.max(0, st.indent - 1);
    st.continuation = false;
  }
}

/**
 * Função para obter o texto de controle de uma linha: apenas o código, sem strings e comentários.
 * Em uma linha que começa dentro de uma string, um fechamento logo depois dela (`fim')`, `'@)`) não
 * está no início da linha e não alinha a linha com a que abriu o bloco. Um marcador no lugar da
 * string faz com que ele só conte no saldo.
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @returns O texto de controle, já trimado.
 */
export function getControlText (raw: string, quoteMode: QuoteState): string {
  const code = getCodePartsOnly(raw, quoteMode).trim();

  return quoteMode !== 'code' && /^[)}]/.test(code) ? `$_ ${code}` : code;
}

/**
 * Função para atualizar o estado de indentação depois de uma linha que começa dentro de uma string
 * multilinha e que, por isso, não passa pelas regras normais. O código que houver nela, depois da
 * string ou entre duas strings, conta para a indentação das linhas seguintes.
 * @param raw A linha original (sem trim).
 * @param quoteMode O estado de aspas vindo da linha anterior.
 * @param nextQuoteMode O estado de aspas depois da linha.
 * @param st O estado atual de indentação.
 */
export function indentAfterQuotedLine (raw: string, quoteMode: QuoteState, nextQuoteMode: QuoteState, st: IndentState): void {
  const controlText = getControlText(raw, quoteMode);

  // Quando a string termina na linha, uma continuação pendente também termina
  if (nextQuoteMode === 'code') {
    updateIndentAfterLineWithContinuation(controlText, st, indentAfterLine);
  } else {
    indentAfterLine(controlText, st);
  }
}
