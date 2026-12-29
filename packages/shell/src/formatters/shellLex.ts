import { QuoteKind, QuoteState } from "./types";
export { isShebang, isFullLineComment } from '@tooark/ark-format-shared/lex';

/**
 * Tipagem para um contexto da pilha do lexer Shell:
 * - `sq`, `dq`, `ansi`: strings, com as mesmas regras de `QuoteKind`.
 * - `bt`: crases. O conteúdo é código, então guarda também a string aberta dentro delas (`quote`). A
 *   próxima crase encerra o contexto mesmo com essa string aberta, como no Bash.
 * - `cs`: substituição de comando `$(...)` aberta dentro de aspas duplas. Dentro dela as aspas
 *   formam um novo contexto, como no código normal. Guarda um item por parêntese ainda aberto, com
 *   a quantidade de `case` abertos nele (`openCases`), se é uma expansão aritmética `$((...))`
 *   (`arith`) e os delimitadores dos heredocs declarados na linha atual (`heredocs`), cujo corpo
 *   começa na linha seguinte.
 * - `hd`: corpo de heredoc declarado dentro de uma substituição de comando; as linhas são
 *   literais até a linha que contém apenas o delimitador.
 * A pilha vazia representa o código normal, fora de qualquer string.
 */
type LexFrame =
  { kind: Exclude<QuoteKind, 'code' | 'bt'> }
  | { kind: 'bt'; quote?: 'sq' | 'dq' }
  | { kind: 'cs'; openCases: number[]; arith: boolean; heredocs: string[] }
  | { kind: 'hd'; delimiter: string };

// `case` e `esac` como palavras inteiras. O `case` precisa ter o `in` na mesma linha ou ser só o
// cabeçalho, com o `in` na linha seguinte.
const CASE_WORD_RE = /(?<![^\s;&|()<>])case(?=\s.*\sin(?![^\s;&|()<>])|(?:\s+\S*[^\s:])?\s*$)/y;
const ESAC_WORD_RE = /(?<![^\s;&|()<>])esac(?![^\s;&|()<>])/y;
// Texto depois do qual a próxima palavra inicia um comando.
const COMMAND_POSITION_RE = /(?:^|[;&|(){]|(?:^|[\s;&|()])(?:then|do|else|elif|if|while|until|!))\s*$/;
// Expansão de parâmetro sem outra expansão nem aspas dentro. Os parênteses dela são texto: `${v%)}`.
const PARAMETER_EXPANSION_RE = /\$\{[^\s'"`{}$]*\}/y;

/**
 * Função para verificar se há, na posição informada, a palavra `case` ou `esac` iniciando um comando.
 * Entre as duas, um `)` sem par é o fim de um padrão (`a)`), e não o fechamento de um parêntese.
 * @param text - A linha em análise.
 * @param i - A posição a verificar.
 * @returns 1 para `case`, -1 para `esac` ou 0 para nenhuma delas.
 */
export function caseWordAt (text: string, i: number): -1 | 0 | 1 {
  CASE_WORD_RE.lastIndex = i;
  ESAC_WORD_RE.lastIndex = i;

  const word = CASE_WORD_RE.test(text) ? 1 : ESAC_WORD_RE.test(text) ? -1 : 0;

  return word !== 0 && COMMAND_POSITION_RE.test(text.slice(0, i)) ? word : 0;
}

/**
 * Função para medir a expansão de parâmetro (`${v%)}`) que começa na posição informada.
 * @param text - A linha em análise.
 * @param i - A posição a verificar.
 * @returns O tamanho da expansão, ou 0 se não houver uma expansão simples na posição.
 */
export function parameterExpansionLength (text: string, i: number): number {
  PARAMETER_EXPANSION_RE.lastIndex = i;

  return PARAMETER_EXPANSION_RE.exec(text)?.[0].length ?? 0;
}

/**
 * Função para ler o delimitador de um heredoc a partir da posição logo após o operador `<<`.
 * Aceita `<<-`, espaços antes da palavra e a palavra inteira, como no Bash: termina em espaço ou
 * metacaractere (`;&|<>()`) e tem as aspas removidas (`'EOF'`, `"EOF"`, `E"O"F` e `\EOF` → `EOF`;
 * `END-MSG` e `'END MSG'` são aceitos inteiros).
 * @param line - A linha em análise.
 * @param start - A posição logo após `<<`.
 * @returns O delimitador e a posição logo após ele, ou null se não houver palavra válida.
 */
function readHeredocDelimiter (line: string, start: number): { delimiter: string; end: number } | null {
  let i = start;

  // Operador `<<-` e espaços antes da palavra
  if (line[i] === '-') {
    i++;
  }

  while (line[i] === ' ' || line[i] === '\t') {
    i++;
  }

  let delimiter = '';
  let quoted = false;

  // Ler a palavra, removendo aspas e escapes
  while (i < line.length && !/[\s;&|<>()]/.test(line[i])) {
    const ch = line[i];

    // Trecho entre aspas: conteúdo literal
    if (ch === "'" || ch === '"') {
      const close = line.indexOf(ch, i + 1);

      // Aspas sem fechamento: não é um delimitador válido
      if (close === -1) {
        return null;
      }

      delimiter += line.slice(i + 1, close);
      quoted = true;
      i = close + 1;
      continue;
    }

    // Barra invertida: o próximo caractere é literal
    if (ch === '\\' && i + 1 < line.length) {
      delimiter += line[i + 1];
      i += 2;
      continue;
    }

    delimiter += ch;
    i++;
  }

  // Sem palavra (ex.: `<<` no fim da linha) não há heredoc; `<<''` é um delimitador vazio válido
  if (delimiter === '' && !quoted) {
    return null;
  }

  return { delimiter, end: i };
}

/**
 * Função para converter o estado de aspas recebido da linha anterior em uma pilha de contextos.
 * @param state - O estado serializado (`code`, `dq`, `bt:sq`, `dq>cs1>sq`, `dq>cs1>hd:EOF`, ...).
 * @returns A pilha de contextos, do mais externo para o mais interno.
 */
function parseQuoteState (state: QuoteState): LexFrame[] {
  // Código normal não tem contexto aberto
  if (state === 'code') {
    return [];
  }

  return state.split('>').map((token): LexFrame => {
    // Corpo de heredoc: `hd:<delimitador codificado>`
    if (token.startsWith('hd:')) {
      return { kind: 'hd', delimiter: decodeURIComponent(token.slice(3)) };
    }

    // Substituição de comando (`csN`) ou expansão aritmética (`arN`), com N parênteses abertos e,
    // se houver algum `case` aberto, a quantidade em cada um deles (`cs2:1.0`)
    const subst = /^(cs|ar)(\d+)(?::([\d.]+))?$/.exec(token);
    if (subst) {
      const openCases = subst[3]?.split('.').map(Number) ?? new Array<number>(Math.max(1, Number(subst[2]))).fill(0);

      return { kind: 'cs', openCases, arith: subst[1] === 'ar', heredocs: [] };
    }

    // Crases, com a string aberta dentro delas (`bt:sq` ou `bt:dq`)
    const backtick = /^bt(?::(sq|dq))?$/.exec(token);
    if (backtick) {
      return { kind: 'bt', quote: backtick[1] as 'sq' | 'dq' | undefined };
    }

    return { kind: token as Exclude<QuoteKind, 'code' | 'bt'> };
  });
}

/**
 * Função para serializar a pilha de contextos como estado de aspas para a próxima linha.
 * Pilhas de um único nível geram exatamente o `QuoteKind` correspondente.
 * @param stack - A pilha de contextos, do mais externo para o mais interno.
 * @returns O estado serializado.
 */
function serializeQuoteState (stack: LexFrame[]): QuoteState {
  // Pilha vazia representa código normal
  if (stack.length === 0) {
    return 'code';
  }

  return stack.map((frame) => {
    switch (frame.kind) {
      case 'cs': {
        const cases = frame.openCases.some((count) => count > 0) ? `:${frame.openCases.join('.')}` : '';

        return `${frame.arith ? 'ar' : 'cs'}${frame.openCases.length}${cases}`;
      }
      case 'hd':
        return `hd:${encodeURIComponent(frame.delimiter)}`;
      case 'bt':
        return frame.quote ? `bt:${frame.quote}` : 'bt';
      default:
        return frame.kind;
    }
  }).join('>') as QuoteState;
}

/**
 * Função para verificar se a posição informada está no início de uma palavra shell, onde `#`
 * inicia um comentário. `$#`, `${#var}` e `a#b`, por exemplo, não são comentários.
 * @param input - A linha em análise.
 * @param i - A posição do caractere `#`.
 * @returns `true` se o caractere estiver no início da linha ou após espaço ou metacaractere.
 */
function isWordStart (input: string, i: number): boolean {
  return i === 0 || /[\s;&|()<>]/.test(input[i - 1]);
}

/**
 * Função para consumir, no início de uma linha, o corpo de um heredoc aberto dentro de uma
 * substituição de comando: a linha inteira é literal, e a linha que contém apenas o
 * delimitador encerra o heredoc.
 * @param input - A linha em análise.
 * @param stack - A pilha de contextos, alterada no lugar.
 * @returns `true` se a linha pertence ao heredoc (e já foi consumida).
 */
function consumeHeredocLine (input: string, stack: LexFrame[]): boolean {
  const top = stack[stack.length - 1];

  // Fora de heredoc a linha é processada normalmente
  if (top?.kind !== 'hd') {
    return false;
  }

  // A linha do delimitador encerra o heredoc (mesma tolerância a espaços do formatador)
  if (input.trim() === top.delimiter) {
    stack.pop();
  }

  return true;
}

/**
 * Função para abrir, ao final de uma linha, os heredocs declarados nela dentro de substituições
 * de comando. O corpo começa na linha seguinte; com mais de um heredoc, o primeiro declarado
 * fica no topo da pilha, pois é lido primeiro.
 * @param stack - A pilha de contextos, alterada no lugar.
 */
function openPendingHeredocs (stack: LexFrame[]): void {
  const delimiters: string[] = [];

  // Coletar os heredocs pendentes de todas as substituições abertas
  for (const frame of stack) {
    if (frame.kind === 'cs' && frame.heredocs.length > 0) {
      delimiters.push(...frame.heredocs);
      frame.heredocs = [];
    }
  }

  // Empilhar na ordem inversa para que o primeiro declarado fique no topo
  for (let k = delimiters.length - 1; k >= 0; k--) {
    stack.push({ kind: 'hd', delimiter: delimiters[k] });
  }
}

/**
 * Função para avançar o lexer sobre o caractere na posição `i`, atualizando a pilha de contextos.
 * Regras:
 * - Código normal (pilha vazia): `\x` é um escape; `'`, `"`, `` ` `` e `$'` abrem strings.
 *   Comentários no código normal são tratados por quem chama, pois cada função tem sua regra.
 * - `sq`: tudo é literal até a próxima `'`.
 * - `dq`, `ansi`, `bt`: `\x` é um escape; o delimitador correspondente fecha o contexto.
 *   Em `dq`, `$(` abre uma substituição de comando (`cs`) e `$((`, uma expansão aritmética.
 * - `cs`: como o código normal, mas parênteses fora de aspas são contados e o `)` que zera a
 *   contagem fecha a substituição. Não são contados o `)` de um padrão de `case` nem os parênteses
 *   de `${v%)}`; `$((` aninhado abre uma expansão aritmética própria. Fora de
 *   expansão aritmética, `#` no início de uma palavra é comentário até o fim da linha, `<<DELIM`
 *   declara um heredoc e `<<<` (here-string) é consumido inteiro.
 * - `hd`: linhas de heredoc são consumidas inteiras por `consumeHeredocLine`.
 * @param input - A linha em análise.
 * @param i - A posição do caractere atual.
 * @param stack - A pilha de contextos, alterada no lugar.
 * @returns A quantidade de caracteres consumidos (pelo menos 1).
 */
function lexStep (input: string, i: number, stack: LexFrame[]): number {
  const ch = input[i];
  const next = input[i + 1];
  const hasNext = i + 1 < input.length;
  const top = stack[stack.length - 1];

  // Código normal ou substituição de comando: aspas abrem um novo contexto
  if (top === undefined || top.kind === 'cs') {
    // Barra invertida escapa o próximo caractere (ex.: \' e \" são literais)
    if (ch === '\\' && hasNext) {
      return 2;
    }

    // Regras exclusivas de substituição de comando (fora de expansão aritmética)
    if (top !== undefined && !top.arith) {
      // Comentário: resto da linha não altera o estado
      if (ch === '#' && isWordStart(input, i)) {
        return input.length - i;
      }

      // Heredoc: o corpo começa na próxima linha
      if (ch === '<' && next === '<') {
        // Here-string `<<<` não é heredoc: consumido inteiro para que o segundo `<` não seja relido
        if (input[i + 2] === '<') {
          return 3;
        }

        const heredoc = readHeredocDelimiter(input, i + 2);

        // Delimitador só numérico é tratado como deslocamento (`<< 2`), pois `((` aninhado não é rastreado aqui
        if (heredoc && !/^[0-9]+$/.test(heredoc.delimiter)) {
          top.heredocs.push(heredoc.delimiter);

          return heredoc.end - i;
        }
      }

      // Parênteses de uma expansão de parâmetro são texto
      const expansion = parameterExpansionLength(input, i);

      if (expansion > 0) {
        return expansion;
      }

      const last = top.openCases.length - 1;

      top.openCases[last] = Math.max(0, top.openCases[last] + caseWordAt(input, i));
    }

    // Expansão aritmética aninhada em uma substituição: `<<` é deslocamento, não heredoc
    if (top !== undefined && ch === '$' && next === '(' && input[i + 2] === '(') {
      stack.push({ kind: 'cs', openCases: [0], arith: true, heredocs: [] });

      return 2;
    }

    // $'...' ANSI-C quoting
    if (ch === '$' && next === "'") {
      stack.push({ kind: 'ansi' });

      return 2;
    }

    // Verificar os caracteres que iniciam strings
    switch (ch) {
      case "'":
        stack.push({ kind: 'sq' });

        return 1;
      case '"':
        stack.push({ kind: 'dq' });

        return 1;
      case '`':
        stack.push({ kind: 'bt' });

        return 1;
    }

    // Contagem de parênteses da substituição de comando
    if (top !== undefined) {
      if (ch === '(') {
        top.openCases.push(0);
      } else if (ch === ')' && top.openCases[top.openCases.length - 1] === 0) {
        top.openCases.pop();

        // O parêntese que zera a contagem fecha a substituição
        if (top.openCases.length === 0) {
          stack.pop();
        }
      }
    }

    return 1;
  }

  // Corpo de heredoc: literal (normalmente consumido linha a linha por consumeHeredocLine)
  if (top.kind === 'hd') {
    return 1;
  }

  // Aspas simples: tudo é literal até a próxima aspa simples
  if (top.kind === 'sq') {
    if (ch === "'") {
      stack.pop();
    }

    return 1;
  }

  // Aspas duplas, ANSI-C quoting e crases aceitam escapes com barra invertida
  if (ch === '\\' && hasNext) {
    return 2;
  }

  // Aspas duplas: `$(` abre uma substituição de comando, onde as aspas formam um novo contexto
  if (top.kind === 'dq') {
    if (ch === '"') {
      stack.pop();

      return 1;
    }

    if (ch === '$' && next === '(') {
      stack.push({ kind: 'cs', openCases: [0], arith: input[i + 2] === '(', heredocs: [] });

      return 2;
    }

    return 1;
  }

  // ANSI-C quoting fecha com aspa simples; crase fecha com crase
  if ((top.kind === 'ansi' && ch === "'") || (top.kind === 'bt' && ch === '`')) {
    stack.pop();
  } else if (top.kind === 'bt' && (ch === "'" || ch === '"')) {
    const quote = ch === "'" ? 'sq' : 'dq';

    // Abre ou fecha a string dentro das crases; a outra aspa, dentro dela, é texto
    if (top.quote === undefined || top.quote === quote) {
      top.quote = top.quote ? undefined : quote;
    }
  }

  return 1;
}

/**
 * Função para verificar se um estado de aspas está dentro de texto literal: uma string (`'...'`,
 * `"..."` ou `$'...'`) ou um heredoc declarado dentro de uma substituição de comando. Os espaços desse
 * texto fazem parte do dado (Python, YAML, mensagens), e o delimitador de `<<EOF` só é reconhecido pelo
 * shell na coluna original, então a linha que começa nesse estado é preservada sem reindentação.
 * Dentro de `"$(...)"` e de crases há código, que pode ser reindentado.
 * @param state - O estado de aspas vindo da linha anterior.
 * @returns `true` se o estado for de texto literal.
 */
export function isLiteralQuoteState (state: QuoteState): boolean {
  const stack = parseQuoteState(state);
  const top = stack[stack.length - 1];

  return top !== undefined && top.kind !== 'cs' && !(top.kind === 'bt' && top.quote === undefined);
}

/**
 * Função para dividir uma linha de código shell em partes, preservando o tipo de cada parte
 * (código, aspas simples, aspas duplas, ANSI-C quoting ou crases).
 * Uma string que contém contextos aninhados (ex.: `"$(echo '"')"`) forma uma única parte, com o
 * tipo da string mais externa.
 * @param input - A linha de código a ser dividida.
 * @returns Um array de objetos, onde cada objeto tem uma propriedade `kind` indicando o
 * tipo da parte (code, sq, dq, ansi, bt) e uma propriedade `text` com o conteúdo original dessa parte.
 */
export function splitByQuotesPreserve (input: string): Array<{ kind: QuoteKind; text: string }> {
  const parts: Array<{ kind: QuoteKind; text: string }> = [];
  const stack: LexFrame[] = [];
  let buf = '';
  let kind: QuoteKind = 'code';

  // Iterar pela linha, avançando o lexer a cada passo
  for (let i = 0; i < input.length;) {
    // Comentário inline no código normal: resto da linha não é processado como código.
    // `#` no meio de uma palavra (`$#`, `${#var}`) não é comentário: as strings seguintes continuam protegidas.
    if (stack.length === 0 && input[i] === '#' && isWordStart(input, i)) {
      buf += input.slice(i);
      break;
    }

    const wasCode = stack.length === 0;
    const consumed = lexStep(input, i, stack);
    const chunk = input.slice(i, i + consumed);
    i += consumed;

    // Abertura de uma string: fecha a parte de código acumulada e inicia a parte da string
    if (wasCode && stack.length > 0) {
      if (buf) {
        parts.push({ kind: 'code', text: buf });
      }

      buf = chunk;
      kind = stack[0].kind as QuoteKind;
      continue;
    }

    buf += chunk;

    // Fechamento da string mais externa: registra a parte e volta ao código normal
    if (!wasCode && stack.length === 0) {
      parts.push({ kind, text: buf });
      buf = '';
      kind = 'code';
    }
  }

  // Verificar se há um buffer acumulado ao final da linha (código ou string não fechada)
  if (buf) {
    parts.push({ kind, text: buf });
  }

  return parts;
}

/**
 * Função para verificar se o `#` na posição informada inicia, com certeza, um comentário inline:
 * no início da linha ou após espaço. Usada para descartar o texto do comentário nas decisões de
 * indentação, por isso é mais restrita que `isWordStart`: após `(` ou `)` o `#` pode ser código,
 * como nas flags e operadores de glob do zsh (`(#b)`, `*(#qN)`, `(dir)#`), e cortar a linha ali
 * esconderia o `then`/`do` que vem depois.
 * @param input - A linha em análise.
 * @param i - A posição do caractere `#`.
 * @returns `true` se o caractere estiver no início da linha ou após espaço.
 */
function isInlineCommentStart (input: string, i: number): boolean {
  return i === 0 || /\s/.test(input[i - 1]);
}

/**
 * Função para localizar o início do comentário de uma linha: o primeiro `#` no código normal
 * (fora de aspas) que está no início da linha ou após espaço.
 * @param input - Linha original de shell.
 * @param initialMode - Estado de aspas de entrada (vindo da linha anterior).
 * @returns A posição do `#` que inicia o comentário, ou -1 se a linha não tiver comentário.
 */
export function findCommentStartInLine (input: string, initialMode: QuoteState = 'code'): number {
  const stack = parseQuoteState(initialMode);

  // Linha de corpo de heredoc dentro de substituição de comando: é literal, não há comentário
  if (consumeHeredocLine(input, stack)) {
    return -1;
  }

  // Iterar pela linha até o primeiro `#` de comentário fora de qualquer string
  for (let i = 0; i < input.length;) {
    if (stack.length === 0 && input[i] === '#' && isInlineCommentStart(input, i)) {
      return i;
    }

    i += lexStep(input, i, stack);
  }

  return -1;
}

/**
 * Retorna apenas as partes de código fora de aspas, útil para decisões de indentação.
 * Caracteres literais dentro de strings não devem abrir ou fechar blocos shell, e o texto de um
 * comentário inline também não: em `exit 0 # nothing to do`, o `do` não abre um laço.
 * Um comentário de linha inteira é mantido, para continuar reconhecido como comentário.
 * @param input - Linha original de shell.
 * @param initialMode - Estado de aspas de entrada (vindo da linha anterior).
 * @returns O conteúdo concatenado das partes classificadas como código.
 */
export function getCodePartsOnly (input: string, initialMode: QuoteState = 'code'): string {
  const stack = parseQuoteState(initialMode);
  let code = '';

  // Linha de corpo de heredoc dentro de substituição de comando: não há código
  if (consumeHeredocLine(input, stack)) {
    return code;
  }

  // Iterar pela linha, mantendo apenas o que está fora de qualquer string
  for (let i = 0; i < input.length;) {
    // Comentário no código normal: o texto após o código não participa das decisões de indentação
    if (stack.length === 0 && input[i] === '#' && isInlineCommentStart(input, i)) {
      // Linha sem código antes do `#`: comentário de linha inteira, mantido como está
      if (code.trim() === '') {
        code += input.slice(i);
      }

      break;
    }

    const wasCode = stack.length === 0;
    const consumed = lexStep(input, i, stack);

    // Somente trechos que começam e terminam no código normal são código
    if (wasCode && stack.length === 0) {
      code += input.slice(i, i + consumed);
    }

    i += consumed;
  }

  return code;
}

/**
 * Função para calcular o estado de aspas final após processar uma linha inteira de código shell.
 * @param input - Linha original (sem trim) para preservar semântica de escapes.
 * @param initialMode - Estado de aspas de entrada (vindo da linha anterior).
 * @returns O estado final após processar a linha: um `QuoteKind` nos casos simples ou a pilha
 * serializada quando a linha termina dentro de contextos aninhados (ver `QuoteState`).
 */
export function getQuoteModeAfterLine (input: string, initialMode: QuoteState = 'code'): QuoteState {
  const stack = parseQuoteState(initialMode);

  // Linha de corpo de heredoc dentro de substituição de comando: só o delimitador muda o estado
  if (consumeHeredocLine(input, stack)) {
    return serializeQuoteState(stack);
  }

  // Iterar pela linha, avançando o lexer a cada passo
  for (let i = 0; i < input.length;) {
    // Comentário fora de aspas: resto da linha não altera o estado de aspas.
    // `#` no meio de uma palavra (`$#`, `${#var}`) não é comentário: uma string aberta depois dele conta.
    if (stack.length === 0 && input[i] === '#' && isWordStart(input, i)) {
      break;
    }

    i += lexStep(input, i, stack);
  }

  // Heredocs declarados nesta linha começam na próxima
  openPendingHeredocs(stack);

  return serializeQuoteState(stack);
}

/**
 * Função para detectar se um operador `<<` de heredoc aparece na parte de código da linha
 * (ou seja, fora de aspas e de comentários) e retornar o seu delimitador.
 * Lida com `<<EOF`, `<<-EOF`, `<<'EOF'`, `<<"EOF"`, `<<\EOF`, `<<E"O"F` e delimitadores com outros
 * caracteres (`<<END-MSG`, `<<'END MSG'`). Não são heredocs: o here-string `<<<`, o deslocamento
 * `<<` em expressões aritméticas (`$(( 1 << 2 ))`, `(( x << n ))`) e `<<` em comentários.
 * @param trimmed - A linha de código já trimada (sem espaços no início ou no final).
 * @returns O delimitador do heredoc se encontrado, ou null caso contrário.
 */
export function detectHeredocInCode (trimmed: string): string | null {
  const stack: LexFrame[] = [];
  // Parênteses abertos no código normal; `true` marca uma expressão aritmética `((`/`$((`.
  const parens: boolean[] = [];

  // Iterar pela linha; o lexer cuida de aspas e escapes, e o código normal é analisado aqui
  for (let i = 0; i < trimmed.length;) {
    // Dentro de aspas: delegar ao lexer
    if (stack.length > 0) {
      i += lexStep(trimmed, i, stack);
      continue;
    }

    const ch = trimmed[i];

    // Comentário no início de uma palavra: o restante da linha não é código
    if (ch === '#' && isWordStart(trimmed, i)) {
      break;
    }

    // Here-string `<<<`: não é heredoc
    if (trimmed.startsWith('<<<', i)) {
      i += 3;
      continue;
    }

    // Operador de heredoc fora de expressão aritmética
    if (trimmed.startsWith('<<', i)) {
      const heredoc = parens.includes(true) ? null : readHeredocDelimiter(trimmed, i + 2);

      if (heredoc) {
        return heredoc.delimiter;
      }

      i += 2;
      continue;
    }

    // Expressão aritmética: `$((` ou `((`
    if (trimmed.startsWith('$((', i) || trimmed.startsWith('((', i)) {
      parens.push(true);
      i += ch === '$' ? 3 : 2;
      continue;
    }

    // Fechamento de expressão aritmética: `))`
    if (trimmed.startsWith('))', i) && parens[parens.length - 1] === true) {
      parens.pop();
      i += 2;
      continue;
    }

    // Parênteses comuns (subshell, `$(...)`): heredocs continuam válidos dentro deles
    if (ch === '(') {
      parens.push(false);
    } else if (ch === ')') {
      parens.pop();
    }

    i += lexStep(trimmed, i, stack);
  }

  return null;
}

/**
 * Função para obter as palavras do comando que contém a string ainda aberta no fim do texto. Em
 * `x=$(jq --arg a "$b" '.c |`, as palavras são `jq`, `--arg`, `a` e `"$b"`, e a palavra aberta é `'.c |`.
 * @param input - O texto do comando, com as linhas continuadas por `\` já unidas.
 * @returns As palavras antes da string (com as aspas) e a palavra aberta, ou null se não houver string
 * aberta ou se o comando tiver um redirecionamento antes dela.
 */
export function splitOpenCommand (input: string): { words: string[]; openWord: string } | null {
  const stack: LexFrame[] = [];
  // Um item por parêntese aberto: ao fechar, continua o comando de fora
  const outer: Array<{ words: string[]; word: string }> = [];
  let words: string[] = [];
  let word = '';

  const endWord = (): void => {
    if (word !== '') {
      words.push(word);
      word = '';
    }
  };

  for (let i = 0; i < input.length;) {
    const top = stack[stack.length - 1];
    const inCode = top === undefined || top.kind === 'cs';
    const depth = stack.length;
    const ch = input[i];
    const consumed = lexStep(input, i, stack);
    const opensSubstitution = !inCode && stack.length > depth;

    // `(` e `$(` começam outro comando; o `)` volta ao anterior, ou encerra um padrão de `case`
    if (opensSubstitution || (inCode && ch === '(')) {
      outer.push({ words, word: `${word}(` });
      words = [];
      word = '';
    } else if (inCode && ch === ')') {
      const previous = outer.pop();

      words = previous?.words ?? [];
      word = previous ? `${previous.word})` : '';
    } else if (inCode && /\s/.test(ch)) {
      endWord();
    } else if (inCode && /[;&|]/.test(ch)) {
      words = [];
      word = '';
    } else if (inCode && /[<>]/.test(ch)) {
      return null;
    } else {
      word += input.slice(i, i + consumed);
    }

    i += consumed;
  }

  return stack.length > 0 ? { words, openWord: word } : null;
}
