import { describe, it, expect } from 'vitest';
import {
  continuesOnNextLine,
  createInitialState,
  dedentBeforeLine,
  getCodeForIndent,
  indentAfterLine,
  indentAfterQuotedLine,
  isLineContinuation,
  trackParensInQuotedLine
} from './shellIndent';

describe('isLineContinuation', () => {
  it('detects trailing backslash', () => {
    expect(isLineContinuation('echo hello \\')).toBe(true);
  });
  it('ignores escaped backslash', () => {
    expect(isLineContinuation('echo hello \\\\')).toBe(false);
  });
  it('rejects no backslash', () => {
    expect(isLineContinuation('echo hello')).toBe(false);
  });
});

describe('dedentBeforeLine', () => {
  it('dedents on fi with word boundary', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('fi', st);
    expect(st.indent).toBe(0);
  });

  it('dedents on endif with word boundary (tcsh)', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('endif', st);
    expect(st.indent).toBe(0);
  });

  it('does NOT dedent on words starting with fi', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('final_var=1', st);
    expect(st.indent).toBe(1);
  });

  it('dedents on done with word boundary', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('done', st);
    expect(st.indent).toBe(0);
  });

  it('does NOT dedent on words starting with done', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('donext=1', st);
    expect(st.indent).toBe(1);
  });

  it('dedents on end with word boundary (tcsh)', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('end', st);
    expect(st.indent).toBe(0);
  });

  it('dedents on esac', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    dedentBeforeLine('esac', st);
    expect(st.indent).toBe(0);
    expect(st.inCase).toBe(false);
  });

  it('dedents on else and elif', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('else', st);
    expect(st.indent).toBe(0);
  });

  it('dedents on closing brace', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('}', st);
    expect(st.indent).toBe(0);
  });

  it('handles case terminator ;;&', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    dedentBeforeLine(';;&', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });

  it('handles case terminator ;&', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    dedentBeforeLine(';&', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });

  it('does not dedent a non-terminator line that merely ends with ;; after other code', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    dedentBeforeLine('CLI_BRANCH="${2}"; shift 2 ;;', st);
    expect(st.indent).toBe(2);
    expect(st.inCasePatternBody).toBe(true);
  });

  it('does NOT remove continuation indent before line (happens in indentAfterLine)', () => {
    const st = createInitialState();
    st.indent = 2;
    st.continuation = true;
    dedentBeforeLine('echo continued', st);
    // continuation is preserved until indentAfterLine
    expect(st.indent).toBe(2);
    expect(st.continuation).toBe(true);
  });

  it('dedents tcsh case label when inCasePatternBody', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    dedentBeforeLine('case "stop":', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });

  it('dedents tcsh default: label when inCasePatternBody', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    dedentBeforeLine('default:', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });

  it('does not dedent shebang', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('#!/bin/bash', st);
    expect(st.indent).toBe(1);
  });

  it('does not dedent empty line', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('', st);
    expect(st.indent).toBe(1);
  });

  it('does not dedent full line comment', () => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine('# comment', st);
    expect(st.indent).toBe(1);
  });

  it('dedents endsw (tcsh)', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    dedentBeforeLine('endsw', st);
    expect(st.indent).toBe(0);
    expect(st.inCase).toBe(false);
  });

  it('dedents esac without inCasePatternBody', () => {
    const st = createInitialState();
    st.indent = 1;
    st.inCase = true;
    st.inCasePatternBody = false;
    dedentBeforeLine('esac', st);
    expect(st.indent).toBe(0);
    expect(st.inCase).toBe(false);
  });
});

describe('indentAfterLine', () => {
  it('indents after case...in', () => {
    const st = createInitialState();
    indentAfterLine('case "$1" in', st);
    expect(st.indent).toBe(1);
    expect(st.inCase).toBe(true);
  });

  it('indents after case...in with inline comment', () => {
    const st = createInitialState();
    indentAfterLine('case "$1" in # options', st);
    expect(st.indent).toBe(1);
    expect(st.inCase).toBe(true);
  });

  it('indents after then', () => {
    const st = createInitialState();
    indentAfterLine('if [ true ]; then', st);
    expect(st.indent).toBe(1);
  });

  it('indents after then with inline comment', () => {
    const st = createInitialState();
    indentAfterLine('if [ true ]; then # explanation', st);
    expect(st.indent).toBe(1);
  });

  it('indents after if with inline then body when block continues', () => {
    const st = createInitialState();
    indentAfterLine('if [[ "$target_set" == "false" ]]; then target="$1"; shift', st);
    expect(st.indent).toBe(1);
  });

  it('does not indent after else when fi closes on the same line', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    indentAfterLine('else break; fi ;;', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });

  it('dedents after inline fi when line does not start with fi', () => {
    const st = createInitialState();
    st.indent = 1;
    indentAfterLine('return; fi', st);
    expect(st.indent).toBe(0);
  });

  it('does not dedent one-line if that opens and closes on the same line', () => {
    const st = createInitialState();
    st.indent = 1;
    indentAfterLine('if [ "$ok" = "true" ]; then echo "ok"; fi', st);
    expect(st.indent).toBe(1);
  });

  it('indents after do', () => {
    const st = createInitialState();
    indentAfterLine('for i in 1 2 3; do', st);
    expect(st.indent).toBe(1);
  });

  it('indents after do with inline comment', () => {
    const st = createInitialState();
    indentAfterLine('for i in 1 2 3; do # loop', st);
    expect(st.indent).toBe(1);
  });

  it('indents after tcsh foreach', () => {
    const st = createInitialState();
    indentAfterLine('foreach svc ($services)', st);
    expect(st.indent).toBe(1);
  });

  it('indents after opening brace', () => {
    const st = createInitialState();
    indentAfterLine('myfunc() {', st);
    expect(st.indent).toBe(1);
  });

  it('indents case pattern', () => {
    const st = createInitialState();
    st.inCase = true;
    indentAfterLine('start)', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(true);
  });

  it('indents case pattern with inline comment', () => {
    const st = createInitialState();
    st.inCase = true;
    indentAfterLine('start) # comment', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(true);
  });

  it('closes case pattern body when terminator is inline at end of line', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    indentAfterLine('CLI_BRANCH="${2}"; shift 2 ;;', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });

  it('closes case pattern body when inline terminator has trailing comment', () => {
    const st = createInitialState();
    st.indent = 2;
    st.inCase = true;
    st.inCasePatternBody = true;
    indentAfterLine('CLI_BRANCH="${2}"; shift 2 ;;& # fallthrough', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });

  it('sets continuation on line ending with backslash', () => {
    const st = createInitialState();
    indentAfterLine('echo hello \\', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
  });

  it('does not double-indent on continuation', () => {
    const st = createInitialState();
    st.indent = 1;
    st.continuation = true;
    indentAfterLine('--option \\', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
  });

  it('removes continuation indent after non-continuation line', () => {
    const st = createInitialState();
    st.indent = 1;
    st.continuation = true;
    indentAfterLine('world', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });

  it('does NOT treat line ending with ) inside case body as new pattern', () => {
    const st = createInitialState();
    st.inCase = true;
    st.inCasePatternBody = true;
    st.indent = 3;
    indentAfterLine('trivy_extras=("$@")', st);
    expect(st.indent).toBe(3);
    expect(st.inCasePatternBody).toBe(true);
  });

  it('does treat line ending with ) as new pattern when not in body', () => {
    const st = createInitialState();
    st.inCase = true;
    st.inCasePatternBody = false;
    st.indent = 1;
    indentAfterLine('--)', st);
    expect(st.indent).toBe(2);
    expect(st.inCasePatternBody).toBe(true);
  });

  it('does not indent after shebang', () => {
    const st = createInitialState();
    indentAfterLine('#!/bin/bash', st);
    expect(st.indent).toBe(0);
  });

  it('does not indent after empty line', () => {
    const st = createInitialState();
    indentAfterLine('', st);
    expect(st.indent).toBe(0);
  });

  it('does not indent after full line comment', () => {
    const st = createInitialState();
    indentAfterLine('# comment', st);
    expect(st.indent).toBe(0);
  });

  it('indents after else', () => {
    const st = createInitialState();
    indentAfterLine('else', st);
    expect(st.indent).toBe(1);
  });

  it('indents after elif...then', () => {
    const st = createInitialState();
    indentAfterLine('elif [ "$x" = "1" ]; then', st);
    expect(st.indent).toBe(1);
  });

  it('indents after tcsh while', () => {
    const st = createInitialState();
    indentAfterLine('while ($count < 10)', st);
    expect(st.indent).toBe(1);
  });

  it('indents after opening brace with inline comment', () => {
    const st = createInitialState();
    indentAfterLine('myfunc() { # start', st);
    expect(st.indent).toBe(1);
  });

  it('indents after switch (tcsh)', () => {
    const st = createInitialState();
    indentAfterLine('switch ($1)', st);
    expect(st.indent).toBe(1);
    expect(st.inCase).toBe(true);
  });

  it('indents tcsh case label', () => {
    const st = createInitialState();
    st.inCase = true;
    st.inCasePatternBody = false;
    indentAfterLine('case "start":', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(true);
  });

  it('indents tcsh default: label', () => {
    const st = createInitialState();
    st.inCase = true;
    st.inCasePatternBody = false;
    indentAfterLine('default:', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(true);
  });

  it('dedents after breaksw (tcsh)', () => {
    const st = createInitialState();
    st.inCase = true;
    st.inCasePatternBody = true;
    st.indent = 2;
    indentAfterLine('breaksw', st);
    expect(st.indent).toBe(1);
    expect(st.inCasePatternBody).toBe(false);
  });
});

describe('shell word boundaries (issue #39)', () => {
  it.each([
    'end-of-line',
    'end=5',
    'end.sh',
    'done=1',
    'done-task',
    'fi-tool',
    'endif=1',
    'esac-x',
    'endsw=1',
    'else-x',
    'elif=1',
  ])('does NOT dedent before "%s"', (line) => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine(line, st);
    expect(st.indent).toBe(1);
  });

  it.each([
    'fi;',
    'fi)',
    'fi # comment',
    'fi && echo ok',
    'done<f',
    'done|sort',
    'done)',
    'done &',
    'done < <(cmd)',
    'esac;',
    'else echo no',
    'elif[ -f a ];then',
    'end',
    '} ;',
  ])('dedents before "%s"', (line) => {
    const st = createInitialState();
    st.indent = 1;
    dedentBeforeLine(line, st);
    expect(st.indent).toBe(0);
  });

  it.each(['end \\', 'done \\', 'fi \\', 'esac \\'])('does NOT dedent before "%s" in the middle of a continued command', (line) => {
    const st = createInitialState();
    st.indent = 2;
    st.continuation = true;
    dedentBeforeLine(line, st);
    expect(st.indent).toBe(2);
  });

  it.each(['done', 'fi', 'esac', '}'])('dedents before "%s" even when the continuation state is still pending', (line) => {
    const st = createInitialState();
    st.indent = 2;
    st.continuation = true;
    dedentBeforeLine(line, st);
    expect(st.indent).toBe(1);
  });

  it.each([
    'CURSOR=${#BUFFER}',
    'echo ${#}',
    'while-x',
    'foreach-x',
    'switch-user root',
    'case-x in',
    'echo foo-then',
    'echo foo-do',
    'to-do',
  ])('does NOT indent after "%s"', (line) => {
    const st = createInitialState();
    indentAfterLine(line, st);
    expect(st.indent).toBe(0);
  });

  it.each([
    'f() { # ${#x}',
    'if[ -f a ];then',
    'if [ -f a ]; then # comment',
    'if true; then echo a',
    'for x in a b;do',
    'for ((i = 0; i < 3; i++)) do',
    'case $x in',
    'while ($i < 5)',
    'while($i < 5)',
    'foreach f (a b)',
    'else',
  ])('indents after "%s"', (line) => {
    const st = createInitialState();
    indentAfterLine(line, st);
    expect(st.indent).toBe(1);
  });

  it('does not treat a word that contains "then" as the keyword in an inline if', () => {
    const st = createInitialState();
    indentAfterLine('if authenticate; then echo ok; fi', st);
    expect(st.indent).toBe(0);
  });
});

describe('while without "do" at the end of the line', () => {
  it('undoes the level of "while" when "do" comes on the next line', () => {
    const st = createInitialState();
    indentAfterLine('while read -r x', st);
    expect(st.indent).toBe(1);

    dedentBeforeLine('do', st);
    expect(st.indent).toBe(0);

    indentAfterLine('do', st);
    expect(st.indent).toBe(1);

    dedentBeforeLine('done', st);
    expect(st.indent).toBe(0);
  });

  it('keeps waiting for "do" across full-line comments', () => {
    const st = createInitialState();
    indentAfterLine('while read -r x', st);
    dedentBeforeLine('# comment', st);
    indentAfterLine('# comment', st);
    dedentBeforeLine('do # comment', st);
    expect(st.indent).toBe(0);
  });

  it('keeps the level of a tcsh while when the next line is not "do"', () => {
    const st = createInitialState();
    indentAfterLine('while ($i < 5)', st);
    dedentBeforeLine('echo $i', st);
    indentAfterLine('echo $i', st);
    expect(st.indent).toBe(1);

    // Um `do` posterior não desfaz mais o nível do while
    dedentBeforeLine('do', st);
    expect(st.indent).toBe(1);
  });

  it.each([
    'while true; do sleep 1; done',
    'while read -r l; do echo; done < file',
    'while a; do while b; do c; done; done',
  ])('does NOT indent after the one-line loop "%s"', (line) => {
    const st = createInitialState();
    indentAfterLine(line, st);
    expect(st.indent).toBe(0);
  });

  it('indents after "while ...; do" with the body on the same line', () => {
    const st = createInitialState();
    indentAfterLine('while true; do sleep 1', st);
    expect(st.indent).toBe(1);
    dedentBeforeLine('do', st);
    expect(st.indent).toBe(1);
  });
});

describe('block opened on a continuation line', () => {
  /** Processa as linhas em sequência e devolve o nível em que cada uma seria escrita. */
  const levelsOf = (lines: string[], st = createInitialState()): number[] => lines.map((line) => {
    dedentBeforeLine(line, st);
    const level = st.indent;
    indentAfterLine(line, st);

    return level;
  });

  it('keeps the continuation level until the block is closed', () => {
    const st = createInitialState();

    indentAfterLine('find . |', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);

    indentAfterLine('while read -r p; do', st);
    expect(st.indent).toBe(2);
    expect(st.continuation).toBe(false);
    expect(st.continuationBlocks).toEqual([1]);

    dedentBeforeLine('done', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
    expect(st.continuationBlocks).toEqual([]);

    indentAfterLine('done', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });

  it('resumes the continuation when the closing line continues the command', () => {
    const st = createInitialState();

    expect(levelsOf(['cmd |', 'while read l; do', 'echo', 'done |', 'sort', 'echo after'], st)).toEqual([0, 1, 2, 1, 1, 0]);
    expect(st.continuation).toBe(false);
    expect(st.continuationBlocks).toEqual([]);
  });

  it.each([
    ['fi', ['cmd &&', 'if a; then', 'b', 'else', 'c', 'fi', 'after'], [0, 1, 2, 1, 2, 1, 0]],
    ['esac', ['cmd |', 'case x in', 'a)', 'b', ';;', 'esac', 'after'], [0, 1, 2, 3, 2, 1, 0]],
    ['}', ['cmd |', '{', 'a', '}', 'after'], [0, 1, 2, 1, 0]],
    ['inline fi', ['cmd &&', 'if a; then', 'b; fi', 'after'], [0, 1, 2, 0]],
    ['end (tcsh)', ['cmd |', 'while (1)', 'a', 'end', 'after'], [0, 1, 2, 1, 0]],
  ])('closes the block on "%s"', (_closer, lines, levels) => {
    expect(levelsOf(lines)).toEqual(levels);
  });

  it('does not close the block on "else", "elif" or ";;"', () => {
    const st = createInitialState();

    levelsOf(['cmd &&', 'if a; then', 'b', 'elif c; then', 'd', 'else'], st);
    expect(st.continuationBlocks).toEqual([1]);
    expect(st.continuation).toBe(false);
  });

  it('tracks one item per nested block', () => {
    const st = createInitialState();

    levelsOf(['a |', 'while read x; do', 'b |', 'while read y; do'], st);
    expect(st.indent).toBe(4);
    expect(st.continuationBlocks).toEqual([1, 3]);

    expect(levelsOf(['c', 'done', 'mid', 'done', 'after'], st)).toEqual([4, 3, 2, 1, 0]);
    expect(st.continuationBlocks).toEqual([]);
  });

  it.each([
    ['for x in a b', 'do', 'done'],
    ['until a', 'do', 'done'],
    ['select x in a b', 'do', 'done'],
    ['if a', 'then', 'fi'],
  ])('waits for the opener on the line after the header "%s"', (header, opener, closer) => {
    const st = createInitialState();

    indentAfterLine('cmd &&', st);
    indentAfterLine(header, st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
    expect(st.compoundAwaitingOpener).toBe(true);

    expect(levelsOf([opener, 'body', closer, 'after'], st)).toEqual([1, 2, 1, 0]);
    expect(st.compoundAwaitingOpener).toBe(false);
  });

  it('gives up waiting for the opener when the next line does not open a block', () => {
    const st = createInitialState();

    expect(levelsOf(['cmd &&', 'if a', 'b', 'then', 'c', 'fi', 'after'], st)).toEqual([0, 1, 1, 0, 1, 0, 0]);
    expect(st.continuationBlocks ?? []).toEqual([]);
  });

  it('handles "while" with "do" on the next line', () => {
    expect(levelsOf(['cmd |', 'while read l', 'do', 'echo', 'done', 'after'])).toEqual([0, 1, 1, 2, 1, 0]);
  });

  it.each([
    [['for w in a \\', 'b; do', 'echo', 'done', 'after'], [0, 1, 1, 0, 0]],
    [['if a &&', 'b; then', 'echo', 'fi', 'after'], [0, 1, 1, 0, 0]],
    [['a |', 'b | while read x; do', 'echo', 'done', 'after'], [0, 1, 1, 0, 0]],
    [['a ||', 'b || {', 'echo', '}', 'after'], [0, 1, 1, 0, 0]],
    [['cmd |', 'while read l; do echo; done', 'after'], [0, 1, 0]],
    [['cmd \\', '"" || {', 'echo', '}', 'after'], [0, 1, 1, 0, 0]],
    [['echo waiting \\', 'for server', 'echo next'], [0, 1, 0]],
    [['echo waiting \\', 'if needed', 'echo next'], [0, 1, 0]],
    [['echo \\', 'while true; do', 'x', 'done', 'after'], [0, 1, 1, 0, 0]],
    [['f() \\', '{', 'x', '}', 'after'], [0, 1, 1, 0, 0]],
  ])('keeps the previous behaviour for %j', (lines, levels) => {
    const st = createInitialState();

    expect(levelsOf(lines, st)).toEqual(levels);
    expect(st.continuationBlocks ?? []).toEqual([]);
  });

  it.each(['| while read x; do', '|| if a; then', '&& for x in a; do', '|& until a; do', '| {'])('accepts an operator before the first word in "%s"', (line) => {
    const st = createInitialState();

    indentAfterLine('cmd \\', st);
    indentAfterLine(line, st);
    expect(st.indent).toBe(2);
    expect(st.continuationBlocks).toEqual([1]);
  });

  it.each(['while-x; do', 'for=1; do', 'iffy; then', 'case-x in'])('does not read the word in "%s" as a keyword', (line) => {
    const st = createInitialState();

    indentAfterLine('cmd &&', st);
    indentAfterLine(line, st);
    expect(st.continuationBlocks ?? []).toEqual([]);
  });

  it('closes the block when a continuation is still pending inside its body', () => {
    const st = createInitialState();

    // Corpo no nível 2 com uma continuação pendente (ex.: `docker run \` seguido de uma linha só com string)
    st.indent = 3;
    st.continuation = true;
    st.continuationBlocks = [1];

    dedentBeforeLine('done', st);
    expect(st.indent).toBe(1);
    expect(st.continuation).toBe(true);
    expect(st.continuationBlocks).toEqual([]);

    indentAfterLine('done', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });

  it.each(['cmd |', 'cmd &&', 'cmd ||', 'cmd | \\', 'cmd && \\'])('reads the first word after "%s" as a command', (line) => {
    const st = createInitialState();

    indentAfterLine(line, st);
    expect(st.continuationAfterOperator).toBe(true);
    indentAfterLine('while read x; do', st);
    expect(st.continuationBlocks).toEqual([1]);
  });

  it.each(['cmd \\', 'cmd --flag \\', 'cmd "a|b" \\'])('reads the first word after "%s" as an argument', (line) => {
    const st = createInitialState();

    indentAfterLine(getCodeForIndent(line).trim(), st);
    expect(st.continuationAfterOperator).toBe(false);
    indentAfterLine('for server', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
  });

  it('drops blocks deeper than the current level when the input is unbalanced', () => {
    const st = createInitialState();

    st.indent = 1;
    st.continuationBlocks = [3];
    dedentBeforeLine('done', st);
    expect(st.indent).toBe(0);
    expect(st.continuation).toBe(false);
    expect(st.continuationBlocks).toEqual([]);
  });
});

describe('block opened by "(" at the end of the line', () => {
  /** Aplica as duas etapas de cada linha e retorna o nível em que ela é escrita. */
  function levels (lines: string[], st = createInitialState()): number[] {
    return lines.map((line) => {
      dedentBeforeLine(line, st);
      const { indent } = st;

      indentAfterLine(line, st);

      return indent;
    });
  }

  it('keeps the outer state in the block and restores it at the ")"', () => {
    const st = createInitialState();

    st.continuationBlocks = [1];
    expect(levels(['case $x in', 'a)', 'y=$('], st)).toEqual([0, 1, 2]);
    expect(st).toMatchObject({ indent: 3, inCase: false, inCasePatternBody: false, continuationBlocks: [] });
    expect(st.parenBlocks).toHaveLength(1);

    expect(levels(['foo', ')'], st)).toEqual([3, 2]);
    expect(st).toMatchObject({ indent: 2, inCase: true, inCasePatternBody: true, continuationBlocks: [1], parenBlocks: [] });
  });

  it('ignores a ")" without an open block', () => {
    const st = createInitialState();

    st.indent = 1;
    expect(levels([')', 'a )', '))'], st)).toEqual([1, 1, 1]);
    expect(st.indent).toBe(1);
  });

  it('ignores escaped parentheses', () => {
    expect(levels(['(', 'find . \\( -name a \\) \\) \\(', ')', 'a'])).toEqual([0, 1, 0, 0]);
  });

  it('counts the parentheses of a line inside a multi-line string', () => {
    const st = createInitialState();

    levels(['(', 'x=$(a'], st);
    trackParensInQuotedLine(') $(b', st);
    expect(st.parenBlocks?.[0].openCases).toEqual([0, 0]);
    trackParensInQuotedLine('))', st);
    expect(st.parenBlocks).toEqual([]);
    expect(st.indent).toBe(0);
  });

  it('applies the code after the end of a multi-line string', () => {
    const st = createInitialState();

    indentAfterQuotedLine("end' | while read x; do", 'sq', 'code', st);
    expect(st.indent).toBe(1);
    indentAfterQuotedLine("do' 'do", 'sq', 'sq', st);
    expect(st.indent).toBe(1);
  });
});

describe('getCodeForIndent', () => {
  it.each([
    ['echo "a" | b', 'echo  | b'],
    ['  | while read x; do', '  | while read x; do'],
    ['&& if a; then', '&& if a; then'],
    ['"str"', ''],
    ['x="a" # note', 'x= '],
  ])('returns the code parts of "%s"', (line, expected) => {
    expect(getCodeForIndent(line)).toBe(expected);
  });

  it.each([
    ['"str" || {', '"" || {'],
    ["  'a' | while read x; do", '"" | while read x; do'],
    ['"$a" && if b; then', '"" && if b; then'],
  ])('marks the string removed before the leading operator in "%s"', (line, expected) => {
    expect(getCodeForIndent(line)).toBe(expected);
  });

  it.each([
    ['"b")', '"" )'],
    ['x=("a"', 'x=( ""'],
    ['x=("a (', 'x=( ""'],
    ['x=( # note', 'x=( '],
    [')', ')'],
  ])('marks the string next to a parenthesis at the edge of "%s"', (line, expected) => {
    expect(getCodeForIndent(line)).toBe(expected);
  });

  it('marks the end of a multi-line string followed by an operator', () => {
    expect(getCodeForIndent('sort)" || {', 'dq>cs1')).toBe('"" || {');
    expect(getCodeForIndent('end" | wc -l', 'dq')).toBe('"" | wc -l');
  });
});

describe('continuesOnNextLine', () => {
  it.each(['cmd --one \\', 'cmd |', 'cmd &&', 'cmd ||', 'echo "a # b" \\'])('detects continuation in "%s"', (line) => {
    expect(continuesOnNextLine(line)).toBe(true);
  });

  it.each(['x=1 # a | b |', 'x=1 # a && b &&', 'x=1 # path C:\\', '# comment \\', 'echo ok'])('ignores the comment text in "%s"', (line) => {
    expect(continuesOnNextLine(line)).toBe(false);
  });

  it('respects the quote state from the previous line', () => {
    expect(continuesOnNextLine('still # in string \\', 'dq')).toBe(true);
    expect(continuesOnNextLine('end" # comment \\', 'dq')).toBe(false);
  });
});
