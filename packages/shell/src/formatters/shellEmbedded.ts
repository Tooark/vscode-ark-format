import type { QuotedBlock } from '@tooark/ark-format-shared/types';
import { splitOpenCommand } from './shellLex';
import { QuoteState } from './types';

/**
 * Tipagem para as linguagens cujo programa, passado entre aspas simples, pode ser reindentado: nelas
 * os espaços no início da linha não têm significado, ao contrário de Python, YAML ou texto.
 */
type ProgramLanguage = 'jq' | 'awk';

/**
 * Interface para as opções de um comando que recebe o programa como primeiro argumento posicional.
 * Uma opção fora destas listas (como `-f arquivo`) faz a string ser preservada, por não ser possível
 * afirmar que ela é o programa.
 * - `flags`: Opções sem valor, ou com o valor na mesma palavra.
 * - `values`: Quantidade de palavras de valor das opções que as têm.
 */
interface ProgramCommand {
  language: ProgramLanguage;
  flags: RegExp;
  values: Readonly<Record<string, number>>;
}

const JQ: ProgramCommand = {
  language: 'jq',
  flags: /^(?:-[nrcsSCMaejR]+|--(?:null-input|raw-output0?|raw-input|join-output|compact-output|slurp|sort-keys|color-output|monochrome-output|ascii-output|exit-status|tab|unbuffered|seq|stream|stream-errors|args|jsonargs))$/,
  values: { '--arg': 2, '--argjson': 2, '--slurpfile': 2, '--rawfile': 2, '--argfile': 2, '--indent': 1, '-L': 1 }
};

const AWK: ProgramCommand = {
  language: 'awk',
  flags: /^(?:-[Fv].+|-b|--|--posix|--re-interval|--(?:field-separator|assign)=.*)$/,
  values: { '-F': 1, '-v': 1, '--field-separator': 1, '--assign': 1 }
};

const COMMANDS: Readonly<Record<string, ProgramCommand>> = {
  jq: JQ, gojq: JQ, jaq: JQ, awk: AWK, gawk: AWK, mawk: AWK, nawk: AWK
};

// Palavras que podem vir antes do nome do comando, inclusive atribuições (`LC_ALL=C awk ...`).
const COMMAND_PREFIX_RE = /^(?:if|elif|then|else|while|until|do|!|\{|time|command|exec|env|[A-Za-z_]\w*\+?=.*)$/s;

/**
 * Função para identificar a linguagem do programa quando a string aberta no fim do texto é o primeiro
 * argumento posicional de um `jq` ou `awk`.
 * @param words As palavras do comando antes da string.
 * @returns A linguagem, ou `null` se a string não for, com certeza, um programa.
 */
function programLanguageOf (words: string[]): ProgramLanguage | null {
  let i = 0;

  while (i < words.length && COMMAND_PREFIX_RE.test(words[i])) {
    i++;
  }

  const name = words[i]?.replace(/^.*\//, '') ?? '';
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;

  if (!command) {
    return null;
  }

  // Todas as palavras entre o nome e a string precisam ser opções conhecidas e seus valores
  for (i++; i < words.length; i++) {
    if (Object.hasOwn(command.values, words[i])) {
      i += command.values[words[i]];
    } else if (!command.flags.test(words[i])) {
      return null;
    }
  }

  // Faltam palavras para a última opção: a string é o valor dela (`--arg nome 'texto`)
  return i === words.length ? command.language : null;
}

/**
 * Função para verificar se as quebras de linha de um programa jq estão todas fora das strings dele.
 * Uma string jq aceita quebra de linha, e nesse caso os espaços da linha seguinte são texto.
 * @param lines As linhas do programa, sem a última, cujo fim já está fora do programa.
 * @returns `true` se for seguro alterar o início das linhas seguintes.
 */
function jqBreaksOutsideStrings (lines: string[]): boolean {
  // Pilha de contextos: 'str' é uma string; um número é uma interpolação `\(...)` e a quantidade de
  // parênteses abertos nela
  const stack: Array<'str' | number> = [];

  return lines.every((line) => {
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const top = stack[stack.length - 1];

      if (top === 'str') {
        if (ch === '\\') {
          i++;

          if (line[i] === '(') {
            stack.push(0);
          }
        } else if (ch === '"') {
          stack.pop();
        }
      } else if (ch === '"') {
        stack.push('str');
      } else if (ch === '#') {
        // Comentário até o fim da linha
        break;
      } else if (top !== undefined && ch === '(') {
        stack[stack.length - 1] = top + 1;
      } else if (top !== undefined && ch === ')') {
        if (top === 0) {
          stack.pop();
        } else {
          stack[stack.length - 1] = top - 1;
        }
      }
    }

    return stack[stack.length - 1] !== 'str';
  });
}

/**
 * Função para medir a coluna do primeiro caractere visível de uma linha.
 * @param line A linha a ser medida.
 * @param tabSize A largura de uma tabulação.
 * @returns A coluna, a partir de 0.
 */
function columnOf (line: string, tabSize: number): number {
  let column = 0;

  for (const ch of /^[ \t]*/.exec(line)?.[0] ?? '') {
    column += ch === '\t' ? tabSize - (column % tabSize) : 1;
  }

  return column;
}

/**
 * Função para reindentar um programa jq ou awk escrito entre aspas simples em várias linhas:
 * - programa que começa na linha seguinte à da aspa: o corpo fica um nível à direita da linha que abre
 *   a aspa, e a linha que começa com a aspa de fechamento fica no nível dela;
 * - programa que começa na mesma linha da aspa: as linhas acompanham o deslocamento dessa linha e não
 *   ficam à esquerda dela.
 * O recuo entre as linhas do programa é sempre mantido.
 * @param block O bloco de linhas da string multilinha.
 * @param opts O estilo e o tamanho da indentação.
 * @returns As linhas reindentadas, ou `null` se a string não for, com certeza, um programa desses em
 * que os espaços no início das linhas não têm significado.
 */
export function reindentEmbeddedProgram (
  block: QuotedBlock<QuoteState>,
  opts: { indentStyle: 'space' | 'tab'; indentSize: number }
): string[] | null {
  const { rawLines, openingIndex, openingIndent, lines, quoteModes } = block;
  const mode = quoteModes[0];

  // Todas as linhas precisam começar dentro da mesma string de aspas simples
  if (!/(?:^|>)sq$/.test(mode) || quoteModes.some((other) => other !== mode)) {
    return null;
  }

  // Reúne as linhas do comando até a aspa: `jq -n \` pode estar algumas linhas acima
  let start = openingIndex;

  while (start > 0 && /(?:^|[^\\])(?:\\\\)*\\$/.test(rawLines[start - 1])) {
    start--;
  }

  const text = rawLines.slice(start, openingIndex + 1).map((line, i, all) => (i < all.length - 1 ? line.slice(0, -1) : line)).join(' ');
  const command = splitOpenCommand(text);
  const language = command && /^'[^']*$/.test(command.openWord) ? programLanguageOf(command.words) : null;

  if (!command || !language) {
    return null;
  }

  const firstLine = command.openWord.slice(1);
  const beforeLast = [firstLine, ...lines.slice(0, -1)];

  // No awk, só um `\` no fim da linha leva uma string para a linha seguinte
  if (language === 'jq' ? !jqBreaksOutsideStrings(beforeLast) : beforeLast.some((line) => line.endsWith('\\'))) {
    return null;
  }

  const unit = Math.max(0, opts.indentSize);
  const tabSize = Math.max(1, unit);
  const columns = lines.map((line) => (line.trim() === '' ? null : columnOf(line, tabSize)));
  const openingColumn = columnOf(openingIndent, tabSize);
  const startsOnNextLine = firstLine.trim() === '';
  const closingIndex = startsOnNextLine && lines[lines.length - 1].trimStart().startsWith("'") ? lines.length - 1 : -1;
  const bodyColumn = Math.min(...columns.filter((column, i): column is number => column !== null && i !== closingIndex));

  const target = startsOnNextLine
    ? openingColumn + unit
    : Math.max(openingColumn, bodyColumn + openingColumn - columnOf(rawLines[openingIndex], tabSize));

  return lines.map((line, i) => {
    const column = columns[i];

    if (column === null) {
      return line;
    }

    const newColumn = i === closingIndex ? openingColumn : column - bodyColumn + target;
    const tabs = opts.indentStyle === 'tab' ? Math.floor(newColumn / tabSize) : 0;

    return '\t'.repeat(tabs) + ' '.repeat(newColumn - tabs * tabSize) + line.trimStart();
  });
}
