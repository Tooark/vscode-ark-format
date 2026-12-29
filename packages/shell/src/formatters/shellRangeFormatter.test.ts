import { describe, it, expect } from 'vitest';
import { vi } from 'vitest';

// Mock do vscode
vi.mock('vscode', () => ({
  Range: class {
    constructor (public start: any, public end: any) { }
  },
  TextEdit: {
    replace: (range: any, newText: string) => ({ range, newText }),
  },
}));

import { ShellRangeFormatter } from './shellRangeFormatter';
import { ShellRangeFormatterOptions } from './types';

const defaultOpts: ShellRangeFormatterOptions = {
  indentSize: 2,
  indentStyle: 'space',
  trimTrailingWhitespace: true,
  maxConsecutiveBlankLines: 1,
  removeLeadingBlankLines: false,
  insertFinalNewline: false,
  lineEnding: 'Auto',
  collapseSpaces: true,
  spacing: {
    spaceBeforeThenDo: true,
    spaceAfterKeywords: true,
    spaceBeforeFunctionBrace: true,
  },
  reindent: true,
  baseIndent: 0,
};

function formatRange (input: string, opts?: Partial<ShellRangeFormatterOptions>): string {
  return new ShellRangeFormatter({ ...defaultOpts, ...opts }).formatSelectedText(input);
}

describe('ShellRangeFormatter with baseIndent (Feature 5)', () => {
  it('applies baseIndent offset when reindenting', () => {
    const input = 'if [ true ]; then\necho "hi"\nfi';
    // Com baseIndent=1, primeira linha também ganha 1 espaço, e echo fica com 3 (1 base + 2 do if)
    const result = formatRange(input, { reindent: true, baseIndent: 1 });
    const lines = result.split('\n');
    expect(lines[0]).toBe('  if [ true ]; then');
    expect(lines[1]).toBe('    echo "hi"');
    expect(lines[2]).toBe('  fi');
  });

  it('does NOT apply baseIndent when reindent is false', () => {
    const input = '  if [ true ]; then\n  echo "hi"\n  fi';
    const result = formatRange(input, { reindent: false, baseIndent: 2 });
    // Sem reindent, preserva a indentação existente
    const lines = result.split('\n');
    expect(lines[0]).toBe('  if [ true ]; then');
    expect(lines[1]).toBe('  echo "hi"');
  });

  it('handles nested structures with baseIndent', () => {
    const input = 'case "$1" in\nstart)\necho "start"\n;;\nesac';
    const result = formatRange(input, { reindent: true, baseIndent: 1 });
    const lines = result.split('\n');
    expect(lines[0]).toBe('  case "$1" in');
    expect(lines[1]).toBe('    start)');
    expect(lines[2]).toBe('      echo "start"');
    expect(lines[3]).toBe('    ;;');
    expect(lines[4]).toBe('  esac');
  });

  it('respects baseIndent=0 (default)', () => {
    const input = 'if [ true ]; then\necho "hi"\nfi';
    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');
    expect(lines[1]).toBe('  echo "hi"');
  });

  it('reindents with tabs when indentStyle is tab', () => {
    const input = 'if [ true ]; then\necho "hi"\nfi';
    const result = formatRange(input, { reindent: true, baseIndent: 0, indentStyle: 'tab' });
    const lines = result.split('\n');
    expect(lines[0]).toBe('if [ true ]; then');
    expect(lines[1]).toBe('\techo "hi"');
    expect(lines[2]).toBe('fi');
  });

  it('preserves heredoc content when reindenting', () => {
    const input = 'cat <<EOF\n  hello world\n    indented\nEOF\necho done';
    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');
    expect(lines[0]).toBe('cat <<EOF');
    expect(lines[1]).toBe('  hello world');
    expect(lines[2]).toBe('    indented');
    expect(lines[3]).toBe('EOF');
    expect(lines[4]).toBe('echo done');
  });

  it('handles blank lines when reindenting', () => {
    const input = 'echo a\n\necho b';
    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');
    expect(lines[0]).toBe('echo a');
    expect(lines[1]).toBe('');
    expect(lines[2]).toBe('echo b');
  });

  it('trims trailing whitespace when option is set', () => {
    const input = 'echo hi   \necho bye  ';
    const result = formatRange(input, { reindent: false, trimTrailingWhitespace: true });
    const lines = result.split('\n');
    expect(lines[0]).toBe('echo hi');
    expect(lines[1]).toBe('echo bye');
  });

  it('reduces consecutive blank lines', () => {
    const input = 'echo a\n\n\n\necho b';
    const result = formatRange(input, { reindent: false, maxConsecutiveBlankLines: 1 });
    expect(result).toBe('echo a\n\necho b');
  });
});

describe('ShellRangeFormatter multiline strings and heredocs', () => {
  it('preserves multiline string content when reindenting', () => {
    const input = 'msg="line one\n  raw   content\nlast line"\necho done';
    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');
    expect(lines[0]).toBe('msg="line one');
    expect(lines[1]).toBe('  raw   content');
    expect(lines[2]).toBe('last line"');
    expect(lines[3]).toBe('echo done');
  });

  it('does not let keywords inside multiline strings affect indentation', () => {
    const input = 'cmd="line1\ndo\n"\necho next';
    const result = formatRange(input, { reindent: true, baseIndent: 0 });
    const lines = result.split('\n');
    expect(lines[1]).toBe('do');
    expect(lines[3]).toBe('echo next');
  });

  it.each([true, false])('keeps trailing spaces and blank lines of strings and heredocs (reindent: %s)', (reindent) => {
    const input = "x='a  \n\n  \n\nb  '  \n\n\n\ncat <<EOF  \na  \n\n\n\nEOF  \necho ok  ";
    const expected = "x='a  \n\n  \n\nb  '\n\ncat <<EOF\na  \n\n\n\nEOF\necho ok";

    expect(formatRange(input, { reindent })).toBe(expected);
  });

  it('does not apply spacing inside multiline strings when reindent is false', () => {
    const input = 'msg="a\ncmd  x\nb"';
    const result = formatRange(input, { reindent: false });
    expect(result.split('\n')[1]).toBe('cmd  x');
  });

  it('preserves heredoc content when reindent is false', () => {
    const input = 'cat <<EOF\n  spaced   body\nEOF\necho  done';
    const result = formatRange(input, { reindent: false });
    const lines = result.split('\n');
    expect(lines[1]).toBe('  spaced   body');
    expect(lines[3]).toBe('echo done');
  });
});

describe('ShellRangeFormatter issue #39', () => {
  it('rebuilds the indentation around ${#var} and words that start with a keyword', () => {
    const expected = [
      'f() {',
      '  if (( n > ${#buffer} )); then',
      '    CURSOR=${#BUFFER}',
      '',
      '    if [[ -z $POSTDISPLAY ]]; then',
      '      end=5',
      '    fi',
      '  else',
      '    done=1',
      '  fi',
      '',
      '  for widget in \\',
      '    vi-forward-word \\',
      '    end-of-line \\',
      '    vi-end-of-line',
      '  do',
      '    echo $# "a   b"',
      '  done',
      '}',
    ].join('\n');

    const flattened = expected.split('\n').map((line) => line.trimStart()).join('\n');

    expect(formatRange(flattened, { reindent: true, baseIndent: 0 })).toBe(expected);
    expect(formatRange(expected, { reindent: true, baseIndent: 0 })).toBe(expected);
  });

  it('handles "do" on the line after "while", one-line loops and keywords in inline comments', () => {
    const expected = [
      'f() {',
      '  while read -r x',
      '  do',
      '    while true; do sleep 1; done',
      '    x=1 # nothing to do',
      '    y=2 # a | b |',
      '  done',
      '}',
    ].join('\n');

    const flattened = expected.split('\n').map((line) => line.trimStart()).join('\n');

    expect(formatRange(flattened, { reindent: true, baseIndent: 0 })).toBe(expected);
    expect(formatRange(expected, { reindent: true, baseIndent: 0 })).toBe(expected);
  });

  it('keeps the content of a string after $# when reindent is false', () => {
    const input = '  echo   $# "a   b"';
    expect(formatRange(input, { reindent: false })).toBe('  echo $# "a   b"');
  });
});

describe('ShellRangeFormatter: block opened on a continuation line', () => {
  it('rebuilds the indentation of a block that follows a pipe', () => {
    const expected = [
      'f() {',
      '  find . -print0 |',
      '    while IFS= read -r -d \'\' path; do',
      '      echo "$path"',
      '    done |',
      '    sort',
      '  cmd &&',
      '    for x in a b',
      '    do',
      '      echo "$x"',
      '    done',
      '  git askyesno \\',
      '    "Download?" || {',
      '    return 1',
      '  }',
      '}',
    ].join('\n');

    const flattened = expected.split('\n').map((line) => line.trimStart()).join('\n');

    expect(formatRange(flattened, { reindent: true, baseIndent: 0 })).toBe(expected);
    expect(formatRange(expected, { reindent: true, baseIndent: 0 })).toBe(expected);
  });

  it('closes a block opened before the selection (continuationBlocks from the document context)', () => {
    const input = 'echo "$path"\ndone\necho after';
    const result = formatRange(input, { reindent: true, baseIndent: 2, continuationBlocks: [1] });

    expect(result).toBe('    echo "$path"\n  done\necho after');
  });

  it('does not change the options received', () => {
    const continuationBlocks = [1];

    formatRange('done\necho after', { reindent: true, baseIndent: 2, continuationBlocks });
    expect(continuationBlocks).toEqual([1]);
  });
});

describe('ShellRangeFormatter: block opened by "(" at the end of the line', () => {
  it('indents a block that is entirely inside the selection', () => {
    expect(formatRange('x=(\na\n)\necho next', { baseIndent: 1 })).toBe('  x=(\n    a\n  )\n  echo next');
  });

  it('closes a block opened before the selection without changing the options', () => {
    const parenBlocks = [{
      indent: 1, continuation: false, bodyIndent: 0, startsCompound: false, array: true, openCases: [0], caseStack: [], continuationBlocks: []
    }];

    expect(formatRange('done\n)\necho next', { baseIndent: 2, parenBlocks })).toBe('    done\n  )\n  echo next');
    expect(parenBlocks).toHaveLength(1);
    expect(parenBlocks[0].openCases).toEqual([0]);
  });

  it('reads the code after a multi-line string', () => {
    const input = "(\nx=$(jq '.a\n.b' f)\necho ok\n)\necho 'a\nb' | while read -r l; do\necho $l\ndone";
    const expected = "(\n  x=$(jq '.a\n.b' f)\n  echo ok\n)\necho 'a\nb' | while read -r l; do\n  echo $l\ndone";

    expect(formatRange(input)).toBe(expected);
  });
});

describe('ShellRangeFormatter.formatRange', () => {
  it('returns edits when formatting changes the selection', () => {
    const formatter = new ShellRangeFormatter(defaultOpts);
    const selected = 'if[ true ];then\necho hi\nfi';
    const range = { start: { line: 0, character: 0 }, end: { line: 2, character: 2 } };
    const doc = {
      getText: (_range: any) => selected,
    } as any;

    const edits = formatter.formatRange(doc, range as any);
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('if [ true ]; then\n  echo hi\nfi');
  });

  it('formats lines after a quoted substitution with nested quotes (issue #34)', () => {
    const selected = ['x="$(echo \'"Hello"\' | tr -d \'"\')"', 'if true;then', 'echo   hi', 'fi'].join('\n');
    const expected = ['x="$(echo \'"Hello"\' | tr -d \'"\')"', 'if true; then', '  echo hi', 'fi'].join('\n');

    expect(formatRange(selected)).toBe(expected);
    expect(formatRange(selected, { reindent: false })).toBe(['x="$(echo \'"Hello"\' | tr -d \'"\')"', 'if true; then', 'echo hi', 'fi'].join('\n'));
  });

  it('returns empty array when selection is already formatted', () => {
    const formatter = new ShellRangeFormatter(defaultOpts);
    const selected = 'if [ true ]; then\n  echo hi\nfi';
    const range = { start: { line: 0, character: 0 }, end: { line: 2, character: 2 } };
    const doc = {
      getText: (_range: any) => selected,
    } as any;

    const edits = formatter.formatRange(doc, range as any);
    expect(edits).toEqual([]);
  });
});
