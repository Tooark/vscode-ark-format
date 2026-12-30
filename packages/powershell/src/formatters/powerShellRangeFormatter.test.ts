import { describe, it, expect, vi } from 'vitest';

vi.mock('vscode', () => ({
  Range: class {
    constructor (public start: unknown, public end: unknown) { }
  },
  TextEdit: {
    replace: (range: unknown, newText: string) => ({ range, newText }),
  },
}));

import { PowerShellRangeFormatter } from './powerShellRangeFormatter';
import { PowerShellRangeFormatterOptions } from './types';

function createRange (startLine: number, startChar: number, endLine: number, endChar: number) {
  return {
    start: { line: startLine, character: startChar },
    end: { line: endLine, character: endChar },
    isEmpty: startLine === endLine && startChar === endChar,
    isSingleLine: startLine === endLine,
    contains: () => false,
    isEqual: () => false,
    intersection: () => undefined,
    union: () => ({}) as any,
    with: () => ({}) as any,
  } as any;
}

const defaultOpts: PowerShellRangeFormatterOptions = {
  indentSize: 2,
  indentStyle: 'space',
  trimTrailingWhitespace: true,
  maxConsecutiveBlankLines: 1,
  removeLeadingBlankLines: false,
  insertFinalNewline: false,
  lineEnding: 'Auto',
  collapseSpaces: true,
  reindent: true,
  baseIndent: 0,
};

function formatRange (input: string, opts?: Partial<PowerShellRangeFormatterOptions>): string {
  return new PowerShellRangeFormatter({ ...defaultOpts, ...opts }).formatSelectedText(input);
}

describe('PowerShellRangeFormatter.formatRange', () => {
  it('retorna edição quando texto muda', () => {
    const formatter = new PowerShellRangeFormatter(defaultOpts);
    const range = createRange(0, 0, 1, 5);
    const doc = {
      getText: () => 'function Test{\nWrite-Host "ok"\n}',
    } as any;
    const edits = formatter.formatRange(doc, range);
    expect(edits).toHaveLength(1);
    expect(edits[0].newText).toContain('function Test {');
  });

  it('retorna array vazio quando texto não muda', () => {
    const formatter = new PowerShellRangeFormatter(defaultOpts);
    const range = createRange(0, 0, 0, 5);
    const doc = {
      getText: () => 'Write-Host "ok"',
    } as any;
    const edits = formatter.formatRange(doc, range);
    expect(edits).toHaveLength(0);
  });
});

describe('PowerShellRangeFormatter.formatSelectedText (reindent)', () => {
  it('reindenta conteúdo dentro de bloco param multilinha', () => {
    const input = [
      'param (',
      '[string]$Name = "Mundo",',
      '[string]$Greeting = "Olá"',
      ')'
    ].join('\n');

    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');

    expect(lines[0]).toBe('param (');
    expect(lines[1]).toBe('  [string]$Name = "Mundo",');
    expect(lines[2]).toBe('  [string]$Greeting = "Olá"');
    expect(lines[3]).toBe(')');
  });

  it('aplica baseIndent ao reindentar seleção', () => {
    const input = 'if ($true){\nWrite-Host "hi"\n}';
    const result = formatRange(input, { reindent: true, baseIndent: 1 });
    const lines = result.split('\n');

    expect(lines[0]).toBe('  if ($true) {');
    expect(lines[1]).toBe('    Write-Host "hi"');
    expect(lines[2]).toBe('  }');
  });

  it('preserva conteúdo de here-string durante reindent', () => {
    const input = [
      '$text = @"',
      '  linha interna',
      '"@',
      'Write-Host $text'
    ].join('\n');

    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');

    expect(lines[0]).toBe('$text = @"');
    expect(lines[1]).toBe('  linha interna');
    expect(lines[2]).toBe('"@');
    expect(lines[3]).toBe('Write-Host $text');
  });

  it('reindenta com tab quando indentStyle for tab', () => {
    const input = 'if ($true){\nWrite-Host "hi"\n}';
    const result = formatRange(input, { reindent: true, baseIndent: 0, indentStyle: 'tab' });
    const lines = result.split('\n');

    expect(lines[0]).toBe('if ($true) {');
    expect(lines[1]).toBe('\tWrite-Host "hi"');
    expect(lines[2]).toBe('}');
  });

  it('trata linhas vazias no reindent', () => {
    const input = 'if ($true) {\n\nWrite-Host "hi"\n}';
    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');

    expect(lines[0]).toBe('if ($true) {');
    expect(lines[1]).toBe('');
    expect(lines[2]).toBe('  Write-Host "hi"');
    expect(lines[3]).toBe('}');
  });

  it('reduz linhas em branco consecutivas no reindent', () => {
    const input = 'Write-Host "a"\n\n\n\nWrite-Host "b"';
    const result = formatRange(input, { reindent: true, baseIndent: 0, maxConsecutiveBlankLines: 1 });
    const lines = result.split('\n');

    expect(lines).toEqual(['Write-Host "a"', '', 'Write-Host "b"']);
  });

  it('não colapsa espaços quando collapseSpaces é false (reindent)', () => {
    const input = '$x  =  1';
    const result = formatRange(input, { reindent: true, baseIndent: 0, collapseSpaces: false });
    expect(result).toBe('$x  =  1');
  });
});

describe('PowerShellRangeFormatter.formatSelectedText (no reindent)', () => {
  it('não aplica baseIndent quando reindent é false', () => {
    const input = '  if ($true){\n  Write-Host "hi"\n  }';
    const result = formatRange(input, { reindent: false, baseIndent: 2 });
    const lines = result.split('\n');

    expect(lines[0]).toBe('  if ($true) {');
    expect(lines[1]).toBe('  Write-Host "hi"');
    expect(lines[2]).toBe('  }');
  });

  it('preserva here-string sem reindent', () => {
    const input = [
      '$text = @"',
      '  internal',
      '"@'
    ].join('\n');

    const result = formatRange(input, { reindent: false });
    const lines = result.split('\n');

    expect(lines[0]).toBe('$text = @"');
    expect(lines[1]).toBe('  internal');
    expect(lines[2]).toBe('"@');
  });

  it('trata linhas vazias sem reindent', () => {
    const input = 'Write-Host "a"\n\nWrite-Host "b"';
    const result = formatRange(input, { reindent: false });
    const lines = result.split('\n');

    expect(lines[0]).toBe('Write-Host "a"');
    expect(lines[1]).toBe('');
    expect(lines[2]).toBe('Write-Host "b"');
  });

  it('aplica trim e redução de linhas no modo sem reindent', () => {
    const input = 'Write-Host "a"  \n\n\n\nWrite-Host "b"  ';
    const result = formatRange(input, { reindent: false, trimTrailingWhitespace: true, maxConsecutiveBlankLines: 1 });
    const lines = result.split('\n');

    expect(lines).toEqual(['Write-Host "a"', '', 'Write-Host "b"']);
  });

  it('aplica spacing mesmo quando trimTrailingWhitespace é false', () => {
    const input = 'function Test{';
    const result = formatRange(input, { reindent: false, trimTrailingWhitespace: false });
    expect(result).toBe('function Test {');
  });
});

describe('PowerShellRangeFormatter: blocos de uma linha, # no meio de palavras e diretivas', () => {
  it('reconstrói a indentação com cláusulas após blocos de uma linha', () => {
    const expected = [
      'function Test {',
      '  #region Setup',
      '  try { Get-Item x }',
      '  catch { Write-Host err }',
      '  if ($a) { 1 }',
      '  else { 2 }',
      '  $map = @{',
      '    Else = 2',
      '  }',
      '  Invoke-RestMethod https://x.io/#/api | ForEach-Object {',
      '    dotnet new console -lang C# -o "My   App"',
      '  }',
      '  #endregion',
      '}',
      'Write-Host end',
    ].join('\n');

    const flattened = expected.split('\n').map((line) => line.trimStart()).join('\n');

    expect(formatRange(flattened, { reindent: true, baseIndent: 0 })).toBe(expected);
    expect(formatRange(expected, { reindent: true, baseIndent: 0 })).toBe(expected);
  });

  it('mantém strings, diretivas e variáveis entre chaves sem reindentar', () => {
    const input = ['  #Requires -Version 7.0', '  dotnet   new -lang C# -o "My   App"', '  if (${#x#})   { 1 }'].join('\n');
    const expected = ['  #Requires -Version 7.0', '  dotnet new -lang C# -o "My   App"', '  if (${#x#}) { 1 }'].join('\n');

    expect(formatRange(input, { reindent: false })).toBe(expected);
  });
});

describe('PowerShellRangeFormatter: blocos de comentário <# ... #>', () => {
  const input = [
    'function Test {',
    '  <#',
    '  .SYNOPSIS',
    "    Don't   do this {",
    '  #>',
    'if ($a) {',
    '$x   =   1',
    '}',
    '}',
  ].join('\n');

  it('preserva o bloco e continua formatando o código depois dele', () => {
    const expected = [
      'function Test {',
      '  <#',
      '  .SYNOPSIS',
      "    Don't   do this {",
      '  #>',
      '  if ($a) {',
      '    $x = 1',
      '  }',
      '}',
    ].join('\n');

    expect(formatRange(input, { reindent: true, baseIndent: 0 })).toBe(expected);
  });

  it('preserva o bloco e continua aplicando o espaçamento quando reindent é false', () => {
    const lines = formatRange(input, { reindent: false }).split('\n');

    expect(lines[3]).toBe("    Don't   do this {");
    expect(lines[6]).toBe('$x = 1');
  });
});

describe('PowerShellRangeFormatter: chaves em linhas de continuação', () => {
  it('fecha a conta de um bloco aberto ou fechado em linha de continuação', () => {
    const expected = [
      'function Test {',
      '  Invoke-Command -ScriptBlock { Get-Service `',
      '      -Name foo }',
      '  $a = $items | Where-Object { $_.A -and',
      '    $_.B } |',
      '    Sort-Object',
      '  Write-Host after',
      '}',
      'Write-Host end',
    ].join('\n');

    const flattened = expected.split('\n').map((line) => line.trimStart()).join('\n');

    expect(formatRange(flattened, { reindent: true, baseIndent: 0 })).toBe(expected);
    expect(formatRange(expected, { reindent: true, baseIndent: 0 })).toBe(expected);
  });
});

// Os casos de preservação do texto comuns ao documento e à seleção estão em powerShellLiteralText.test.ts
describe('PowerShellRangeFormatter: strings multilinha e here-strings', () => {
  const variants: Array<[string, Partial<PowerShellRangeFormatterOptions>]> = [
    ['sem reindent', { reindent: false }],
    ['com reindent', { reindent: true }],
    ['com reindent e alignAssignments', { reindent: true, alignAssignments: true }]
  ];

  it.each(variants)('preserva o texto da seleção que começa dentro de uma string: %s', (_name, opts) => {
    const text = 'a = 1\nlongo   =   2\n    x{   \n\n\n\nfim';

    expect(formatRange(text, { ...opts, start: { quoteMode: 'dq', midLine: false } })).toBe(text);
    expect(formatRange(text, { ...opts, start: { quoteMode: 'hereSq', midLine: false } })).toBe(text);
  });

  it.each(variants)('no meio de uma linha, o terminador no início da seleção é texto: %s', (_name, opts) => {
    const input = '\'@   \nx   =   1';

    expect(formatRange(input, { ...opts, start: { quoteMode: 'hereSq', midLine: true } })).toBe(input);
    expect(formatRange(input, { ...opts, start: { quoteMode: 'hereSq', midLine: false } })).toBe('\'@\nx = 1');
  });

  it('conta o código depois do fim da string para a indentação', () => {
    const input = 'a\n\'@) {\nGet-Date\n}\nGet-Date';

    expect(formatRange(input, { start: { quoteMode: 'hereSq', midLine: false } })).toBe('a\n\'@) {\n  Get-Date\n}\nGet-Date');
  });

  it('encerra a continuação quando a string dela termina', () => {
    const input = 'Test-Foo || Write-Error "a\nb\nc"\nGet-Date';

    expect(formatRange(input)).toBe(input);
  });
});
