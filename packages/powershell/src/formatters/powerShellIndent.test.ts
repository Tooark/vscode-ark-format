import { describe, it, expect } from 'vitest';
import { createInitialState, dedentBeforeLine, getControlText, indentAfterLine, indentAfterQuotedLine, isLineContinuation } from './powerShellIndent';

describe('isLineContinuation', () => {
  it('detects trailing backtick', () => {
    expect(isLineContinuation('Write-Host "hi" `')).toBe(true);
  });

  it('ignores escaped backtick', () => {
    expect(isLineContinuation('Write-Host "hi" ``')).toBe(false);
  });

  it('rejects no backtick', () => {
    expect(isLineContinuation('Write-Host "hi"')).toBe(false);
  });
});

describe('dedentBeforeLine', () => {
  it('dedents on closing parenthesis with pending multiline paren', () => {
    const st = createInitialState();
    st.indent = 1;
    st.parenStack = [true];
    dedentBeforeLine(')', st);
    expect(st.indent).toBe(0);
  });

  it('does not dedent on closing parenthesis without pending multiline paren', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine(')', st);
    expect(st.indent).toBe(1);
  });

  it('dedents on closing brace', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('}', st);
    expect(st.indent).toBe(0);
  });

  it.each([
    'else {',
    'ElseIf ($x) {',
    'CATCH {',
    'finally { Close-Thing }',
    'Catch-Errors $x',
    'Else = 2',
  ])('não dedenta em "%s": o bloco anterior já foi fechado pelas chaves', (line) => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine(line, st);
    expect(st.indent).toBe(1);
  });

  it('mantém a cláusula em linha própria no nível do bloco após um } isolado', () => {
    const st = createInitialState();
    st.indent = 2;
    dedentBeforeLine('}', st);
    indentAfterLine('}', st);
    expect(st.indent).toBe(1);

    dedentBeforeLine('catch {', st);
    expect(st.indent).toBe(1);
    indentAfterLine('catch {', st);
    expect(st.indent).toBe(2);
  });

  it('mantém a cláusula em linha própria no nível do bloco após um bloco de uma linha', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('try { Get-Item x }', st);
    indentAfterLine('try { Get-Item x }', st);
    expect(st.indent).toBe(1);

    dedentBeforeLine('catch { Write-Host err }', st);
    expect(st.indent).toBe(1);
    indentAfterLine('catch { Write-Host err }', st);
    expect(st.indent).toBe(1);
  });

  it('dedenta um nível para cada fechamento no início da linha', () => {
    const st = createInitialState();
    st.indent = 3;
    st.parenStack = [true];
    dedentBeforeLine('})', st);
    expect(st.indent).toBe(1);

    indentAfterLine('})', st);
    expect(st.indent).toBe(1);
    expect(st.parenStack).toHaveLength(0);
  });

  it('does not dedent on prefix words', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('elseifExtra = $true', st);
    expect(st.indent).toBe(1);
  });

  it('does not remove continuation indent before line (happens in indentAfterLine)', () => {
    const st = createInitialState();
    st.indent = 2;
    st.continuation = true;
    dedentBeforeLine('Write-Host "continued"', st);
    expect(st.indent).toBe(2);
    expect(st.continuation).toBe(true);
  });

  it('ignores empty lines', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('', st);
    expect(st.indent).toBe(1);
  });

  it('ignores shebang lines', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('#!/usr/bin/env pwsh', st);
    expect(st.indent).toBe(1);
  });

  it('ignores full line comments', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('# this is a comment', st);
    expect(st.indent).toBe(1);
  });

  it('does not go below zero indent', () => {
    const st = createInitialState();
    st.indent = 0;
    dedentBeforeLine('}', st);
    expect(st.indent).toBe(0);
  });
});

describe('indentAfterLine', () => {
  it('indents after multiline param open', () => {
    const st = createInitialState();
    indentAfterLine('param (', st);
    expect(st.indent).toBe(1);
    expect(st.parenStack).toHaveLength(1);
  });

  it('does not indent for single-line param declaration', () => {
    const st = createInitialState();
    indentAfterLine('param ([string]$Name)', st);
    expect(st.indent).toBe(0);
    expect(st.parenStack).toHaveLength(0);
  });

  it('indents after multiline array open @(', () => {
    const st = createInitialState();
    indentAfterLine('$lista = @(', st);
    expect(st.indent).toBe(1);
    expect(st.parenStack).toHaveLength(1);
  });

  it('indents after multiline subexpression open $(', () => {
    const st = createInitialState();
    indentAfterLine('$x = $(', st);
    expect(st.indent).toBe(1);
    expect(st.parenStack).toHaveLength(1);
  });

  it('does not indent for single-line array', () => {
    const st = createInitialState();
    indentAfterLine("Tags = @('a', 'b')", st);
    expect(st.indent).toBe(0);
    expect(st.parenStack).toHaveLength(0);
  });

  it('closing parenthesis at line start does not dedent twice (dedent happens before line)', () => {
    const st = createInitialState();
    indentAfterLine('$lista = @(', st);
    dedentBeforeLine(')', st);
    indentAfterLine(')', st);
    expect(st.indent).toBe(0);
    expect(st.parenStack).toHaveLength(0);
  });

  it('indents after opening brace', () => {
    const st = createInitialState();
    indentAfterLine('if ($true) {', st);
    expect(st.indent).toBe(1);
  });

  it('indents after opening brace with inline comment', () => {
    const st = createInitialState();
    indentAfterLine('if ($true) { # comment', st);
    expect(st.indent).toBe(1);
  });

  it('sets continuation on line ending with backtick', () => {
    const st = createInitialState();
    indentAfterLine('Write-Host `', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
  });

  it('does not double-indent on continuation', () => {
    const st = createInitialState();
    st.indent = 1;
    st.continuation = true;
    indentAfterLine('-ArgumentList `', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
  });

  it('closes a pending paren on a line ending with a pipe', () => {
    const st = createInitialState();
    indentAfterLine("@{ A = @(@{ B = 'x'", st);
    expect(st.indent).toBe(3);
    expect(st.parenStack).toHaveLength(1);
    indentAfterLine("C = 'y' }) } |", st);
    expect(st.parenStack).toHaveLength(0);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
    indentAfterLine('ConvertTo-Json', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });

  it('tracks a paren opened on a continuation line without adding a level', () => {
    const st = createInitialState();
    indentAfterLine('$x = (Get-Item a |', st);
    expect(st.parenStack).toEqual([false]);
    expect(st.indent).toBe(1);
    indentAfterLine('Sort-Object)', st);
    expect(st.parenStack).toHaveLength(0);
    expect(st.indent).toBe(0);
  });

  it('does not let the ) of a paren opened on a continuation line close an outer paren', () => {
    const st = createInitialState();
    indentAfterLine('$r = @(', st);
    expect(st.indent).toBe(1);
    indentAfterLine('(Get-Item a |', st);
    expect(st.parenStack).toEqual([true, false]);
    expect(st.indent).toBe(2);
    indentAfterLine('Sort-Object)', st);
    expect(st.parenStack).toEqual([true]);
    expect(st.indent).toBe(1);
    dedentBeforeLine(')', st);
    expect(st.indent).toBe(0);
  });

  it('does not dedent a leading ) that closes a paren opened on a continuation line', () => {
    const st = createInitialState();
    st.indent = 1;
    st.parenStack = [true, false];
    dedentBeforeLine(') | Out-Null', st);
    expect(st.indent).toBe(1);
  });

  it('removes continuation indent after non-continuation line', () => {
    const st = createInitialState();
    st.indent = 1;
    st.continuation = true;
    indentAfterLine('$value', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });

  it('keeps level on single-line block clause', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('} catch {', st);
    indentAfterLine('} catch {', st);
    expect(st.indent).toBe(1);
  });

  it('ignores empty lines', () => {
    const st = createInitialState();
    st.indent = 0;
    indentAfterLine('', st);
    expect(st.indent).toBe(0);
  });

  it('ignores shebang lines', () => {
    const st = createInitialState();
    st.indent = 0;
    indentAfterLine('#!/usr/bin/env pwsh', st);
    expect(st.indent).toBe(0);
  });

  it('ignores full line comments', () => {
    const st = createInitialState();
    st.indent = 0;
    indentAfterLine('# this is a comment', st);
    expect(st.indent).toBe(0);
  });

  it('does not go below zero on continuation end', () => {
    const st = createInitialState();
    st.indent = 0;
    st.continuation = true;
    indentAfterLine('$value', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });
});

describe('saldo de chaves em linhas de continuação', () => {
  it('conta o bloco aberto em uma linha terminada em crase', () => {
    const st = createInitialState();
    st.indent = 1;
    indentAfterLine('Invoke-Command -ScriptBlock { Get-Service `', st);
    expect(st.indent).toBe(3);
    expect(st.continuation).toBe(true);

    dedentBeforeLine('-Name foo }', st);
    indentAfterLine('-Name foo }', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(false);
  });

  it('conta o bloco fechado em uma linha terminada em |', () => {
    const st = createInitialState();
    st.indent = 1;
    indentAfterLine('$a = $items | Where-Object { $_.A -and', st);
    expect(st.indent).toBe(2);

    dedentBeforeLine('$_.B } |', st);
    indentAfterLine('$_.B } |', st);
    expect(st.indent).toBe(2);
    expect(st.continuation).toBe(true);

    dedentBeforeLine('Sort-Object', st);
    indentAfterLine('Sort-Object', st);
    expect(st.indent).toBe(1);
  });

  it('não conta delimitadores escapados por crase', () => {
    const st = createInitialState();
    indentAfterLine('Write-Host `{ `(', st);
    expect(st.indent).toBe(0);
    expect(st.parenStack).toHaveLength(0);
  });
});

describe('getControlText', () => {
  it('mantém só o código da linha', () => {
    expect(getControlText('  if ($a -eq "x {") { # nota (', 'code')).toBe('if ($a -eq ) {');
    expect(getControlText('texto { ( |', 'sq')).toBe('');
    expect(getControlText('fim\' -f $x', 'sq')).toBe('-f $x');
  });

  it.each([
    ['fim\')', 'sq', '$_ )'],
    ['fim" }', 'dq', '$_ }'],
    ['\'@)', 'hereSq', '$_ )'],
    ['"@ })', 'hereDq', '$_ })']
  ] as const)('marca o fechamento que vem depois do fim de uma string: %s', (line, quoteMode, expected) => {
    expect(getControlText(line, quoteMode)).toBe(expected);
  });

  it('não marca o fechamento que inicia uma linha de código', () => {
    expect(getControlText('  }', 'code')).toBe('}');
    expect(getControlText('  ) -join "x"', 'code')).toBe(') -join');
  });
});

describe('indentAfterQuotedLine', () => {
  it('fecha o parêntese aberto antes da string', () => {
    const st = createInitialState();
    indentAfterLine(getControlText('Foo ("a', 'code'), st);
    expect(st.indent).toBe(1);

    indentAfterQuotedLine('b")', 'dq', 'code', st);
    expect(st.indent).toBe(0);
    expect(st.parenStack).toHaveLength(0);
  });

  it('fecha e abre blocos depois do fim da string', () => {
    const st = createInitialState();
    st.indent = 1;
    indentAfterQuotedLine('b" }', 'dq', 'code', st);
    expect(st.indent).toBe(0);

    indentAfterQuotedLine('\'@) {', 'hereSq', 'code', st);
    expect(st.indent).toBe(1);
  });

  it('conta o código entre duas strings', () => {
    const st = createInitialState();
    indentAfterQuotedLine('b\' + @(\'c', 'sq', 'sq', st);
    expect(st.indent).toBe(1);
    expect(st.parenStack).toEqual([true]);
  });

  it('ignora os delimitadores do texto', () => {
    const st = createInitialState();
    st.indent = 1;
    indentAfterQuotedLine('} ) { ( |', 'dq', 'dq', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(false);
  });

  it('encerra a continuação só quando a string termina', () => {
    const st = createInitialState();
    indentAfterLine(getControlText('Test-Foo || "a', 'code'), st);
    expect(st.continuation).toBe(true);

    indentAfterQuotedLine('b', 'dq', 'dq', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);

    indentAfterQuotedLine('c"', 'dq', 'code', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });
});
