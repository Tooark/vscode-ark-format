import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  Range: class {
    constructor (public start: unknown, public end: unknown) { }
  },
  TextEdit: {
    replace: (range: unknown, newText: string) => ({ range, newText }),
  },
}));

import { PowerShellFormatter } from './powerShellFormatter';
import { PowerShellRangeFormatter } from './powerShellRangeFormatter';
import { PowerShellFormatterOptions } from './types';

const options: PowerShellFormatterOptions = {
  indentSize: 2,
  indentStyle: 'space',
  trimTrailingWhitespace: true,
  maxConsecutiveBlankLines: 1,
  removeLeadingBlankLines: true,
  insertFinalNewline: true,
  lineEnding: 'LF',
  collapseSpaces: true
};

const formatDocument = (input: string): string => new PowerShellFormatter(options).formatText(input);

const formatSelection = (reindent: boolean) => (input: string): string =>
  new PowerShellRangeFormatter({ ...options, removeLeadingBlankLines: false, insertFinalNewline: false, lineEnding: 'Auto', reindent, baseIndent: 0 })
    .formatSelectedText(input);

const formatters: Array<[string, (input: string) => string]> = [
  ['documento', formatDocument],
  ['seleção', formatSelection(false)],
  ['seleção com reindent', formatSelection(true)]
];

const inFunction = (...lines: string[]): string => ['function Test {', ...lines, '}', 'Write-Host end', ''].join('\n');

// O código em volta já está formatado: qualquer diferença na saída é uma alteração do texto.
describe.each(formatters)('texto literal preservado: %s', (_name, format) => {
  describe.each([['aspas simples', '\''], ['aspas duplas', '"']])('string de %s', (_kind, quote) => {
    it.each([
      ['linha na coluna 0 e recuo próprio', [`  $t = ${quote}a`, 'coluna zero', '    quatro', `  fim${quote}`]],
      ['recuo comum maior que o do bloco', [`  $t = ${quote}a`, '      seis', '        oito', `      fim${quote}`]],
      ['espaços e tab no fim das linhas', [`  $t = ${quote}a`, '  b   ', '  c\t', `  fim${quote}`]],
      ['espaços no fim da linha que abre a string', [`  $t = ${quote}a   `, `  fim${quote}`]],
      ['linhas em branco repetidas', [`  $t = ${quote}a`, '', '', '', `  fim${quote}`]],
      ['linha só com espaços', [`  $t = ${quote}a`, '    ', `  fim${quote}`]],
      ['linha que fecha uma string e abre outra', [`  $t = ${quote}a`, `b${quote} + ${quote}c   `, '', '', `  fim${quote}`]]
    ])('%s', (_case, lines) => {
      const input = inFunction(...lines);

      expect(format(input)).toBe(input);
    });
  });

  describe.each([['@\'...\'@', '\''], ['@"..."@', '"']])('here-string %s', (_kind, quote) => {
    it.each([
      ['linha na coluna 0 e recuo próprio', ['coluna zero', '    quatro']],
      ['espaços e tab no fim das linhas', ['  b   ', 'c\t']],
      ['linhas em branco repetidas', ['a', '', '', '', 'b']],
      ['linha só com espaços', ['a', '    ', 'b']],
      // O terminador só vale na coluna 0: recuado, ele é texto.
      ['terminador recuado no meio do texto', ['a', `  ${quote}@`, 'x   =   1', '      y']]
    ])('%s', (_case, body) => {
      const input = inFunction(`  $t = @${quote}`, ...body, `${quote}@`);

      expect(format(input)).toBe(input);
    });
  });

  it('subexpressão com outra here-string dentro de @"..."@', () => {
    const input = inFunction(
      '  $t = @"', 'a   ', '$(if ($x)   {', '@"', '   b   ', '"@', '', '', '    \'c   d\'', '})', 'it\'s   ', '  x   =   1', '"@', '  Get-Date'
    );

    expect(format(input)).toBe(input);
  });

  it('string e here-string dentro de "$(...)"', () => {
    const nested = inFunction('  $t = "x $(', '  \'a   ', 'coluna zero', '', '', '      fim\'', '  )"');
    const hereString = inFunction('  $t = "x $(@\'', 'a   ', '', '', '    b', '\'@', '  )"');

    expect(format(nested)).toBe(nested);
    expect(format(hereString)).toBe(hereString);
  });
});

describe('texto literal e código em "$(...)": documento', () => {
  it('reindenta só o código, sem alterar o texto antes e depois dele', () => {
    const input = inFunction('  $t = "a', 'coluna zero $(', 'Get-Date', ') depois   ', '    quatro', '  fim"');
    const expected = inFunction('  $t = "a', 'coluna zero $(', '  Get-Date', '  ) depois   ', '    quatro', '  fim"');

    expect(formatDocument(input)).toBe(expected);
    expect(formatDocument(expected)).toBe(expected);
  });
});

// O código depois do fim de uma string conta para a indentação das linhas seguintes. O arquivo já está
// formatado: antes, o resto dele ficava deslocado ou deixava de ser formatado.
describe.each([formatters[0], formatters[2]])('indentação depois de texto literal: %s', (_name, format) => {
  it.each([
    ['here-string seguida de pipe', ['  @\'', 'a', '\'@ | Set-Content a.txt', '  Get-Date']],
    ['here-string seguida de -f', ['  $t = @"', 'a {0}', '"@ -f $x', '  Get-Date']],
    ['here-string que fecha um parêntese', ['  Foo (@\'', 'a', '\'@)', '  Get-Date']],
    ['here-string que fecha chave e parêntese', ['  Foo ({ @\'', 'a', '\'@ })', '  Get-Date']],
    ['string que fecha um parêntese', ['  Foo ("a', 'b")', '  Get-Date']],
    ['string que fecha um bloco', ['  if ($x) { "a', 'b" }', '  Get-Date']],
    ['string que abre um bloco', ['  if ($x -eq "a', 'b") {', '    Get-Date', '  }']],
    ['parêntese aberto entre duas strings', ['  $t = \'a', 'b\' + @(\'c', 'd\'', '    \'e\'', '  )', '  Get-Date']],
    ['chave aberta entre duas strings', ['  Foo \'a', 'b\' { Bar \'c', 'd\'', '    Get-Date', '  }']],
    ['string em uma linha de continuação', ['  Foo `', '    -A \'a', 'b\' `', '    -B 1', '  Get-Date']]
  ])('%s', (_case, lines) => {
    const input = inFunction(...lines);

    expect(format(input)).toBe(input);
  });

  it('formata o código depois do terminador da here-string', () => {
    const input = inFunction('  @\'', 'a   ', '\'@ | Out-Null', 'if ($x)   {', '$y   =   1', '}');
    const expected = inFunction('  @\'', 'a   ', '\'@ | Out-Null', '  if ($x) {', '    $y = 1', '  }');

    expect(format(input)).toBe(expected);
  });
});

describe('espaços no fim da linha que abre uma here-string', () => {
  // Os espaços depois de `@'` não fazem parte do valor.
  it.each(formatters)('são removidos: %s', (_name, format) => {
    expect(format(inFunction('  $t = @\'   ', 'a   ', '\'@'))).toBe(inFunction('  $t = @\'', 'a   ', '\'@'));
  });
});
