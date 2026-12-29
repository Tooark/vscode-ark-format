import { describe, it, expect } from 'vitest';

// Não pode importar o vscode nos testes, então utiliza formatText por meio de um wrapper simples
// que não depende das APIs do vscode.
// ShellFormatter.formatText é público e usa apenas operações de string.
// É simulado o módulo vscode para que a importação seja bem-sucedida.

import { vi } from 'vitest';
vi.mock('vscode', () => ({
  Range: class {
    constructor (public start: any, public end: any) { }
  },
  TextEdit: {
    replace: (range: any, newText: string) => ({ range, newText }),
  },
  Position: class {
    constructor (public line: number, public character: number) { }
  },
}));

import { ShellFormatter } from './shellFormatter';
import { ShellFormatterOptions } from './types';

const defaultOpts: ShellFormatterOptions = {
  indentSize: 2,
  indentStyle: 'space',
  trimTrailingWhitespace: true,
  maxConsecutiveBlankLines: 1,
  removeLeadingBlankLines: true,
  insertFinalNewline: true,
  lineEnding: 'LF',
  collapseSpaces: true,
  spacing: {
    spaceBeforeThenDo: true,
    spaceAfterKeywords: true,
    spaceBeforeFunctionBrace: true,
  },
};

function format (input: string, opts?: Partial<ShellFormatterOptions>): string {
  return new ShellFormatter({ ...defaultOpts, ...opts }).formatText(input);
}

describe('ShellFormatter.formatText', () => {
  it('formats basic if/then/fi', () => {
    const input = 'if[ "$1" = "ok" ];then\necho "ok"\nfi\n';
    const result = format(input);
    expect(result).toBe('if [ "$1" = "ok" ]; then\n  echo "ok"\nfi\n');
  });

  it('preserves shebang line', () => {
    const result = format('#!/bin/bash\necho hi\n');
    expect(result).toBe('#!/bin/bash\necho hi\n');
  });

  it('preserves alignment spaces inside a comment header block', () => {
    const input = [
      '#!/usr/bin/env bash',
      '# ============================================================',
      '# Usage:',
      '#   scripts/check.sh                      fast profile: backend, frontend, cli',
      '#   scripts/check.sh --changed[=REF]      only the stacks touched since REF',
      "#                                         (default: the branch's upstream, else origin/main)",
      '#',
      '# Env:',
      '#   ARKUEST_SKIP_CHECKS=1   the hooks that call this script return at once',
      '# ============================================================',
      'set -uo pipefail',
      '',
    ].join('\n');

    expect(format(input)).toBe(input);
  });

  it('formats nested if/else', () => {
    const input = 'if [ 1 ]; then\nif [ 2 ]; then\necho "deep"\nelse\necho "alt"\nfi\nfi\n';
    const result = format(input);
    const lines = result.split('\n');
    expect(lines[0]).toBe('if [ 1 ]; then');
    expect(lines[1]).toBe('  if [ 2 ]; then');
    expect(lines[2]).toBe('    echo "deep"');
    expect(lines[3]).toBe('  else');
    expect(lines[4]).toBe('    echo "alt"');
    expect(lines[5]).toBe('  fi');
    expect(lines[6]).toBe('fi');
  });

  it('handles case/esac', () => {
    const input = 'case "$1" in\nstart)\necho "start"\n;;\nstop)\necho "stop"\n;;\nesac\n';
    const result = format(input);
    const lines = result.split('\n');
    expect(lines[0]).toBe('case "$1" in');
    expect(lines[1]).toBe('  start)');
    expect(lines[2]).toBe('    echo "start"');
    expect(lines[3]).toBe('  ;;');
    expect(lines[4]).toBe('  stop)');
    expect(lines[5]).toBe('    echo "stop"');
    expect(lines[6]).toBe('  ;;');
    expect(lines[7]).toBe('esac');
  });

  it('handles for loop', () => {
    const input = 'for i in 1 2 3; do\necho $i\ndone\n';
    const result = format(input);
    expect(result).toBe('for i in 1 2 3; do\n  echo $i\ndone\n');
  });

  it('handles while loop', () => {
    const input = 'while [ true ]; do\necho loop\ndone\n';
    const result = format(input);
    expect(result).toBe('while [ true ]; do\n  echo loop\ndone\n');
  });

  it('handles tcsh foreach loop', () => {
    const input = 'foreach svc ($services)\necho "Service: $svc"\nend\n';
    const result = format(input);
    expect(result).toBe('foreach svc ($services)\n  echo "Service: $svc"\nend\n');
  });

  it('handles function definition', () => {
    const input = 'myfunc(){\necho "hi"\n}\n';
    const result = format(input);
    expect(result).toBe('myfunc() {\n  echo "hi"\n}\n');
  });

  it('handles function keyword', () => {
    const input = 'function myfunc{\necho "hi"\n}\n';
    const result = format(input);
    expect(result).toBe('function myfunc {\n  echo "hi"\n}\n');
  });

  it('preserves heredoc content', () => {
    const input = 'cat <<EOF\n  hello world\n    indented\nEOF\n';
    const result = format(input);
    expect(result).toBe('cat <<EOF\n  hello world\n    indented\nEOF\n');
  });

  it('does not detect heredoc inside quotes', () => {
    const input = 'echo "cat <<EOF"\necho "normal"\n';
    const result = format(input);
    // Both lines should be formatted normally (no heredoc mode)
    expect(result).toBe('echo "cat <<EOF"\necho "normal"\n');
  });

  it('handles line continuation', () => {
    const input = 'echo hello \\\nworld\necho done\n';
    const result = format(input);
    const lines = result.split('\n');
    expect(lines[0]).toBe('echo hello \\');
    expect(lines[1]).toBe('  world');
    expect(lines[2]).toBe('echo done');
  });

  it('indents aws stepfunctions multiline command inside quoted command substitution', () => {
    const input = [
      'STATE_MACHINE_ARN="$(aws stepfunctions create-state-machine \\',
      '--name "$STATE_MACHINE_NAME" \\',
      '--role-arn "$STEP_FUNCTION_ROLE_ARN" \\',
      '--definition "file://$definition_path" \\',
      '--type STANDARD \\',
      '--region "$AWS_REGION" \\',
      "--query 'stateMachineArn' --output text)\"",
      '',
    ].join('\n');

    const expected = [
      'STATE_MACHINE_ARN="$(aws stepfunctions create-state-machine \\',
      '  --name "$STATE_MACHINE_NAME" \\',
      '  --role-arn "$STEP_FUNCTION_ROLE_ARN" \\',
      '  --definition "file://$definition_path" \\',
      '  --type STANDARD \\',
      '  --region "$AWS_REGION" \\',
      "  --query 'stateMachineArn' --output text)\"",
      '',
    ].join('\n');

    const result = format(input);
    expect(result).toBe(expected);
  });

  describe('issue #34: double quotes inside single quotes inside "$(...)"', () => {
    const issueLine = 'x="$(echo \'"Hello"\' | tr -d \'"\')"';

    it.each([1, 2, 3])('keeps the following lines with %i occurrence(s) of the line', (count) => {
      const input = [...Array<string>(count).fill(issueLine), 'echo "Test"', ''].join('\n');

      const result = format(input);
      expect(result).toBe(input);
      expect(format(result)).toBe(result);
    });

    it('keeps the octal workaround from the issue unchanged', () => {
      const input = ['x="$(echo \'"Hello"\' | tr -d \'\\042\')"', 'echo "Test"', ''].join('\n');
      expect(format(input)).toBe(input);
    });

    it('formats code after the line and inside blocks normally', () => {
      const input = [
        'if true;then',
        issueLine,
        'echo   Test',
        'fi',
        '',
      ].join('\n');

      const expected = [
        'if true; then',
        `  ${issueLine}`,
        '  echo Test',
        'fi',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });

    it('preserves a multiline quoted substitution with nested quotes', () => {
      const input = [
        'x="$(',
        '  echo \'"Hello"\' |',
        '    tr -d \'"\'',
        ')"',
        'echo "Test"',
        '',
      ].join('\n');

      expect(format(input)).toBe(input);
    });

    it('keeps formatting after a heredoc with an apostrophe inside "$(...)"', () => {
      const input = [
        "msg=\"$(cat <<'EOF'",
        "Don't do this",
        'EOF',
        ')"',
        'if true;then',
        'echo   ok',
        'fi',
        '',
      ].join('\n');

      const expected = [
        "msg=\"$(cat <<'EOF'",
        "Don't do this",
        'EOF',
        ')"',
        'if true; then',
        '  echo ok',
        'fi',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });

    it('preserves heredoc body and delimiter inside "$(...)" in an indented block', () => {
      // O delimitador de <<EOF precisa permanecer na coluna 0; o restante do bloco é reindentado.
      const input = [
        'f() {',
        "msg=\"$(cat <<'EOF'",
        "Don't do this",
        '  indented body',
        'EOF',
        ')"',
        'echo   ok',
        '}',
        '',
      ].join('\n');

      const expected = [
        'f() {',
        "  msg=\"$(cat <<'EOF'",
        "Don't do this",
        '  indented body',
        'EOF',
        '  )"',
        '  echo ok',
        '}',
        '',
      ].join('\n');

      const result = format(input);
      expect(result).toBe(expected);
      expect(format(result)).toBe(result);
    });

    it('preserves <<- heredoc body inside "$(...)" while reindenting the surrounding lines', () => {
      const input = [
        'if true;then',
        'z="$(cat <<-END',
        '\tit\'s tabbed',
        '\tEND',
        'echo done',
        ')"',
        'fi',
        '',
      ].join('\n');

      const expected = [
        'if true; then',
        '  z="$(cat <<-END',
        '\tit\'s tabbed',
        '\tEND',
        '  echo done',
        '  )"',
        'fi',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });

    it('uses the whole word as the delimiter of a heredoc inside "$(...)"', () => {
      const input = ['x="$(cat <<END-MSG', "it's fine", 'END-MSG', ')"', 'echo   ok', ''].join('\n');
      const expected = ['x="$(cat <<END-MSG', "it's fine", 'END-MSG', ')"', 'echo ok', ''].join('\n');

      expect(format(input)).toBe(expected);
    });

    it('keeps formatting after here-strings and arithmetic inside a multiline "$(...)"', () => {
      const input = [
        'x="$(',
        '  jq -r .a <<< "$json"',
        '  echo $(( 1 << n ))',
        ')"',
        'echo   ok',
        '',
      ].join('\n');

      const expected = [
        'x="$(',
        '  jq -r .a <<< "$json"',
        '  echo $(( 1 << n ))',
        ')"',
        'echo ok',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });
  });

  describe('issue #39: ${#var} at end of line and words that start with a keyword', () => {
    // Script da issue (zsh), já formatado: deve ser um ponto fixo do formatador.
    const issueScript = [
      'function user_sage_vi_forward_word() {',
      '  if [[ $KEYMAP != (main|viins) ||',
      '    -z ${_SAGE_CURRENT_SUGGESTION:-} ||',
      '    -z ${POSTDISPLAY:-} ]] ||',
      '    (( CURSOR != ${#BUFFER} )); then',
      '    zle user-sage-original-vi-forward-word -- "$@"',
      '    return $?',
      '  fi',
      '',
      '  local original_buffer="$BUFFER"',
      '  local -i original_cursor=$CURSOR',
      '',
      '  suggestion_style="${suggestion_style##* }"',
      '  BUFFER+="$POSTDISPLAY"',
      '',
      '  if (( accepted_length > ${#original_buffer} )); then',
      '',
      '    POSTDISPLAY="${BUFFER:$(( accepted_length ))}"',
      '    BUFFER="${BUFFER:0:$(( accepted_length ))}"',
      '    CURSOR=${#BUFFER}',
      '',
      '    if [[ -z $POSTDISPLAY ]]; then',
      '      _sage_clear_state',
      '    fi',
      '  else',
      '    BUFFER="$original_buffer"',
      '    CURSOR=$original_cursor',
      '  fi',
      '',
      '  _sage_highlight_apply "${suggestion_style:-fg=245}"',
      '  zle -R',
      '  return $movement_status',
      '}',
      '',
      'function user_sage_end_of_line() {',
      '  user_sage_accept_or_move \\',
      '    sage-accept user-sage-original-end-of-line "$@"',
      '}',
      '',
      'function user_sage_install_vi_wrapper() {',
      '  local movement_widget saved_widget wrapper_function',
      '',
      '  for movement_widget in \\',
      '    vi-forward-char \\',
      '    vi-forward-word \\',
      '    end-of-line \\',
      '    vi-end-of-line',
      '  do',
      '    saved_widget="user-sage-original-${movement_widget}"',
      '    wrapper_function="user_sage_${movement_widget//-/_}"',
      '',
      '    if (( ! ${+widgets[$saved_widget]} )); then',
      '      zle -A "$movement_widget" "$saved_widget"',
      '      zle -N "$movement_widget" "$wrapper_function"',
      '    fi',
      '  done',
      '}',
      '',
    ].join('\n');

    it('keeps the script from the issue unchanged', () => {
      const result = format(issueScript);
      expect(result).toBe(issueScript);
      expect(format(result)).toBe(result);
    });

    it('rebuilds the indentation of the script from the issue', () => {
      const flattened = issueScript.split('\n').map((line) => line.trimStart()).join('\n');
      expect(format(flattened)).toBe(issueScript);
    });

    it.each([
      'CURSOR=${#BUFFER}',
      'echo ${#}',
      'n=${#items[@]}',
    ])('does not open a block after "%s" at the end of a line', (line) => {
      const input = ['f() {', `  ${line}`, '  echo ok', '}', 'echo end', ''].join('\n');
      expect(format(input)).toBe(input);
    });

    it('still opens a block after "{" followed by an inline comment', () => {
      const input = ['f() { # ${#x}', 'echo ok', '}', ''].join('\n');
      const expected = ['f() { # ${#x}', '  echo ok', '}', ''].join('\n');
      expect(format(input)).toBe(expected);
    });

    it.each([
      'end-of-line',
      'end=5',
      'end="$(date +%s)"',
      'end.sh',
      'done=1',
      'done-task --all',
      'fi-tool',
      'endif=1',
      'esac-x',
      'endsw=1',
      'else-x',
      'elif=1',
    ])('does not close a block on the word "%s"', (line) => {
      const input = ['f() {', `  ${line}`, '  echo ok', '}', 'echo end', ''].join('\n');
      expect(format(input)).toBe(input);
    });

    it.each([
      'while-x',
      'foreach-x',
      'switch-user root',
      'case-x in',
      'echo foo-then',
      'echo foo-do',
      'to-do',
    ])('does not open a block on the word in "%s"', (line) => {
      const input = ['f() {', `  ${line}`, '  echo ok', '}', 'echo end', ''].join('\n');
      expect(format(input)).toBe(input);
    });

    it('treats keywords as plain words in a line-continuation list', () => {
      const input = [
        'for w in \\',
        'end \\',
        'done \\',
        'esac \\',
        'fi \\',
        'last',
        'do',
        'echo "$w"',
        'done',
        'echo end',
        '',
      ].join('\n');

      const expected = [
        'for w in \\',
        '  end \\',
        '  done \\',
        '  esac \\',
        '  fi \\',
        '  last',
        'do',
        '  echo "$w"',
        'done',
        'echo end',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });

    it.each(['# --three', ''])('closes the block after a continued command that ends in "%s"', (lastLine) => {
      const input = [
        'for x in a b; do',
        '  cmd --one \\',
        '    --two \\',
        lastLine,
        'done',
        'echo after',
        'if true; then',
        '  echo ok',
        'fi',
        '',
      ].join('\n');

      // O restante do arquivo não pode ficar deslocado
      expect(format(input).split('\n').slice(-5)).toEqual(['echo after', 'if true; then', '  echo ok', 'fi', '']);
    });

    it('still closes blocks on keywords followed by a shell metacharacter', () => {
      const input = [
        'f() {',
        'if[ -f a ];then',
        'echo a',
        'fi;',
        'for x in a b;do',
        'echo "$x"',
        'done|sort',
        'while read -r l; do',
        'echo "$l"',
        'done<f',
        'y=$(for x in a b; do',
        'echo "$x"',
        'done)',
        'for x in a b; do',
        'echo "$x"',
        'done &',
        '} ;',
        'echo end',
        '',
      ].join('\n');

      const expected = [
        'f() {',
        '  if [ -f a ]; then',
        '    echo a',
        '  fi;',
        '  for x in a b; do',
        '    echo "$x"',
        '  done|sort',
        '  while read -r l; do',
        '    echo "$l"',
        '  done<f',
        '  y=$(for x in a b; do',
        '    echo "$x"',
        '  done)',
        '  for x in a b; do',
        '    echo "$x"',
        '  done &',
        '} ;',
        'echo end',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });

    it.each(['$#', '${#x}'])('keeps the content of a string after %s on the same line', (expansion) => {
      const input = `echo ${expansion} "a   b" 'c   d'\n`;
      expect(format(input)).toBe(input);
    });

    it('tracks a multi-line string opened after $# on the same line', () => {
      const input = [
        'f() {',
        '  [ $# -eq 0 ] && echo "Usage:',
        '  if   then   do"',
        '  echo   ok',
        '}',
        '',
      ].join('\n');

      const expected = [
        'f() {',
        '  [ $# -eq 0 ] && echo "Usage:',
        '  if   then   do"',
        '  echo ok',
        '}',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });
  });

  describe('while loops without "do" at the end of the line', () => {
    it('keeps "do" on the line after "while" at the level of the loop', () => {
      const input = [
        'f() {',
        'while read -r x',
        'do',
        'while (( i < 3 ))',
        '',
        'do',
        'echo "$x"',
        'done',
        'done < file',
        '}',
        'echo end',
        '',
      ].join('\n');

      const expected = [
        'f() {',
        '  while read -r x',
        '  do',
        '    while (( i < 3 ))',
        '',
        '    do',
        '      echo "$x"',
        '    done',
        '  done < file',
        '}',
        'echo end',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
      expect(format(expected)).toBe(expected);
    });

    it.each([
      'while true; do sleep 1; done',
      'while read -r l; do echo "$l"; done < file',
      'while read -r l; do echo "$l"; done | sort # do',
    ])('does not open a block after the one-line loop "%s"', (line) => {
      const input = ['f() {', `  ${line}`, '  echo ok', '}', 'echo end', ''].join('\n');
      expect(format(input)).toBe(input);
    });

    it('opens a block when the loop body starts on the "while ...; do" line', () => {
      const input = ['while true; do sleep 1', 'echo ok', 'done', 'echo end', ''].join('\n');
      const expected = ['while true; do sleep 1', '  echo ok', 'done', 'echo end', ''].join('\n');
      expect(format(input)).toBe(expected);
    });

    it('still indents the body of a tcsh while loop', () => {
      const input = ['while ($i < 5)', 'echo $i', '@ i++', 'end', 'echo end', ''].join('\n');
      const expected = ['while ($i < 5)', '  echo $i', '  @ i++', 'end', 'echo end', ''].join('\n');
      expect(format(input)).toBe(expected);
    });
  });

  describe('text of an inline comment does not affect indentation', () => {
    it.each([
      'exit 0 # nothing to do',
      'x=1 # and then',
      'x=1 # {',
      'x=1 # }',
      'x=1 # see case x in',
      'x=1 # | a | b |',
      'x=1 # a && b &&',
      'x=1 # path C:\\',
      'x=1 # it\'s done; fi',
      'echo "a # b" # nothing to do',
    ])('keeps the level after "%s"', (line) => {
      const input = ['f() {', `  ${line}`, '  echo ok', '}', 'echo end', ''].join('\n');
      expect(format(input)).toBe(input);
    });

    it('does not close a case branch on ";;" inside a comment', () => {
      const input = [
        'case $x in',
        '  a)',
        '    echo a # see ;;',
        '    echo b',
        '  ;;',
        'esac',
        'echo end',
        '',
      ].join('\n');

      expect(format(input)).toBe(input);
    });

    it('still reads the code before the comment', () => {
      const input = ['if true;then # then', 'for x in a b;do # do', 'f(){ # {', 'echo ok # }', '}', 'done', 'fi', ''].join('\n');

      const expected = [
        'if true; then # then',
        '  for x in a b; do # do',
        '    f() { # {',
        '      echo ok # }',
        '    }',
        '  done',
        'fi',
        '',
      ].join('\n');

      expect(format(input)).toBe(expected);
    });

    it('does not read zsh glob flags and operators with "#" as comments', () => {
      const input = [
        'f() {',
        '  if [[ $x == (#b)(*)=(*) ]]; then',
        '    echo a',
        '  fi',
        '  for f in *(#qN); do',
        '    echo $f',
        '  done',
        '  [[ $x == (*/)#foo ]] &&',
        '    echo b',
        '  files=(*(#i)readme*) # then',
        '  echo c',
        '}',
        'echo end',
        '',
      ].join('\n');

      expect(format(input)).toBe(input);
    });

    it('keeps a full-line comment inside a continued command from ending the continuation', () => {
      const input = ['cmd --one \\', '  # note', '  --two', 'echo end', ''].join('\n');
      expect(format(input)).toBe(input);
    });
  });

  describe('top-level heredoc detection', () => {
    it('keeps formatting after a heredoc whose delimiter has other characters', () => {
      const input = ['cat <<END-MSG', "  it's literal", 'END-MSG', 'if true;then', 'echo ok', 'fi', ''].join('\n');
      const expected = ['cat <<END-MSG', "  it's literal", 'END-MSG', 'if true; then', '  echo ok', 'fi', ''].join('\n');

      expect(format(input)).toBe(expected);
    });

    it('preserves the body of heredocs with quoted or escaped delimiters', () => {
      // O corpo é literal: não pode receber espaçamento nem reindentação.
      const input = ["cat <<'END MSG'", 'if[ x ];then', '    keep   spacing', 'END MSG', 'cat <<\\EOF', 'for(( ;; ))', 'EOF', ''].join('\n');

      expect(format(input)).toBe(input);
    });

    it('keeps formatting after here-strings and arithmetic shifts', () => {
      const input = ['tr a b <<< word', 'x=$(( 1 << 2 ))', '(( y = 1 << n ))', 'if true;then', 'echo ok', 'fi', ''].join('\n');
      const expected = ['tr a b <<< word', 'x=$(( 1 << 2 ))', '(( y = 1 << n ))', 'if true; then', '  echo ok', 'fi', ''].join('\n');

      expect(format(input)).toBe(expected);
    });
  });

  it('keeps lines after an escaped quote outside of quotes', () => {
    const input = ['echo it\\\'s', 'case $x in', '(*\\\'*) echo quote;;', 'esac', 'echo "Test"', ''].join('\n');
    const expected = ['echo it\\\'s', 'case $x in', '  (*\\\'*) echo quote;;', 'esac', 'echo "Test"', ''].join('\n');

    expect(format(input)).toBe(expected);
  });

  it('never drops lines when a string is left open until the end of the file', () => {
    const input = ['echo "unterminated', 'line2', '  line3', ''].join('\n');
    expect(format(input)).toBe(input);
  });

  it('removes leading blank lines', () => {
    const result = format('\n\n#!/bin/bash\necho hi\n');
    expect(result).toBe('#!/bin/bash\necho hi\n');
  });

  it('reduces consecutive blank lines', () => {
    const result = format('echo a\n\n\n\necho b\n');
    expect(result).toBe('echo a\n\necho b\n');
  });

  it('trims trailing whitespace', () => {
    const result = format('echo hi   \necho bye  \n');
    expect(result).toBe('echo hi\necho bye\n');
  });

  it('ensures final newline', () => {
    const result = format('echo hi');
    expect(result).toBe('echo hi\n');
  });

  it('handles CRLF line ending option', () => {
    const result = format('echo hi\n', { lineEnding: 'CRLF' });
    expect(result).toBe('echo hi\r\n');
  });

  it('uses tabs when indentStyle is tab', () => {
    const input = 'if [ true ]; then\necho hi\nfi\n';
    const result = format(input, { indentStyle: 'tab' });
    expect(result).toBe('if [ true ]; then\n\techo hi\nfi\n');
  });

  it('does not match "final" as "fi"', () => {
    const input = 'final_var=1\n';
    const result = format(input);
    expect(result).toBe('final_var=1\n');
  });

  it('preserves double-quoted escaped content', () => {
    const input = 'echo "hello \\"world\\""\n';
    const result = format(input);
    expect(result).toBe('echo "hello \\"world\\""\n');
  });

  it('handles case with ;& fallthrough', () => {
    const input = 'case "$1" in\na)\necho "a"\n;&\nb)\necho "b"\n;;\nesac\n';
    const result = format(input);
    const lines = result.split('\n');
    expect(lines[3]).toBe('  ;&');
    expect(lines[4]).toBe('  b)');
  });

  it('does not treat ) in commands as case pattern (break in case inside while)', () => {
    const input = [
      'while [[ $# -gt 0 ]]; do',
      'case "${1}" in',
      '--path)',
      'scan_path="${2}"',
      'shift 2',
      ';;',
      '--)',
      'shift',
      'trivy_extras=("$@")',
      'break',
      ';;',
      '*)',
      'echo "unknown"',
      ';;',
      'esac',
      'done',
      '',
    ].join('\n');
    const result = format(input);
    const lines = result.split('\n');
    expect(lines[0]).toBe('while [[ $# -gt 0 ]]; do');
    expect(lines[1]).toBe('  case "${1}" in');
    expect(lines[2]).toBe('    --path)');
    expect(lines[3]).toBe('      scan_path="${2}"');
    expect(lines[4]).toBe('      shift 2');
    expect(lines[5]).toBe('    ;;');
    expect(lines[6]).toBe('    --)');
    expect(lines[7]).toBe('      shift');
    expect(lines[8]).toBe('      trivy_extras=("$@")');
    expect(lines[9]).toBe('      break');
    expect(lines[10]).toBe('    ;;');
    expect(lines[11]).toBe('    *)');
    expect(lines[12]).toBe('      echo "unknown"');
    expect(lines[13]).toBe('    ;;');
    expect(lines[14]).toBe('  esac');
    expect(lines[15]).toBe('done');
  });

  it('dedents next case label after inline branch terminator', () => {
    const input = [
      'parse_metadata_flags() {',
      'local remaining=()',
      'while [[ $# -gt 0 ]]; do',
      'case "${1}" in',
      '--branch)',
      '[[ -z "${2:-}" ]] && { log_err "Missing value for --branch"; return 2; }',
      'CLI_BRANCH="${2}"; shift 2 ;;',
      '--branch=*)',
      'CLI_BRANCH="${1#--branch=}"; shift ;;',
      '*)',
      'remaining+=("$1"); shift ;;',
      'esac',
      'done',
      '}',
      '',
    ].join('\n');

    const expected = [
      'parse_metadata_flags() {',
      '  local remaining=()',
      '  while [[ $# -gt 0 ]]; do',
      '    case "${1}" in',
      '      --branch)',
      '        [[ -z "${2:-}" ]] && { log_err "Missing value for --branch"; return 2; }',
      '        CLI_BRANCH="${2}"; shift 2 ;;',
      '      --branch=*)',
      '        CLI_BRANCH="${1#--branch=}"; shift ;;',
      '      *)',
      '        remaining+=("$1"); shift ;;',
      '    esac',
      '  done',
      '}',
      '',
    ].join('\n');

    expect(format(input)).toBe(expected);
  });

  it('preserves nested if indentation before inline case terminator', () => {
    const input = [
      'do_config_scan() {',
      'local args=()',
      'while [[ $# -gt 0 ]]; do',
      'case "${1}" in',
      '*)',
      'if [[ "$target_set" == "false" ]]; then target="$1"; target_set="true"; shift',
      'else break; fi ;;',
      'esac',
      'done',
      '}',
      '',
    ].join('\n');

    const expected = [
      'do_config_scan() {',
      '  local args=()',
      '  while [[ $# -gt 0 ]]; do',
      '    case "${1}" in',
      '      *)',
      '        if [[ "$target_set" == "false" ]]; then target="$1"; target_set="true"; shift',
      '        else break; fi ;;',
      '    esac',
      '  done',
      '}',
      '',
    ].join('\n');

    expect(format(input)).toBe(expected);
  });

  it('dedents following sibling if after inline fi terminator', () => {
    const input = [
      'auto_detect_path() {',
      'if [[ -n "${CI_PROJECT_DIR:-}" ]]; then',
      'echo "$CI_PROJECT_DIR";',
      'return; fi',
      'if [[ -n "${GITHUB_WORKSPACE:-}" ]]; then',
      'echo "$GITHUB_WORKSPACE";',
      'return; fi',
      'echo "$PWD"',
      '}',
      '',
    ].join('\n');

    const expected = [
      'auto_detect_path() {',
      '  if [[ -n "${CI_PROJECT_DIR:-}" ]]; then',
      '    echo "$CI_PROJECT_DIR";',
      '    return; fi',
      '  if [[ -n "${GITHUB_WORKSPACE:-}" ]]; then',
      '    echo "$GITHUB_WORKSPACE";',
      '    return; fi',
      '  echo "$PWD"',
      '}',
      '',
    ].join('\n');

    expect(format(input)).toBe(expected);
  });

  it('keeps outer case structure after nested case closes', () => {
    const input = [
      'parse_args() {',
      'while [ "$#" -gt 0 ]; do',
      'case "$1" in',
      '-e|--env)',
      'case "$2" in',
      '-e|--env)',
      'ENVIRONMENT="${2:-}"',
      'shift 2',
      ';;',
      '*)',
      'echo "invalid"',
      ';;',
      'esac',
      ';;',
      '-t|--timeout)',
      'TIMEOUT="${2:-}"',
      'shift 2',
      ';;',
      'esac',
      'done',
      '}',
      '',
    ].join('\n');

    const expected = [
      'parse_args() {',
      '  while [ "$#" -gt 0 ]; do',
      '    case "$1" in',
      '      -e|--env)',
      '        case "$2" in',
      '          -e|--env)',
      '            ENVIRONMENT="${2:-}"',
      '            shift 2',
      '          ;;',
      '          *)',
      '            echo "invalid"',
      '          ;;',
      '        esac',
      '      ;;',
      '      -t|--timeout)',
      '        TIMEOUT="${2:-}"',
      '        shift 2',
      '      ;;',
      '    esac',
      '  done',
      '}',
      '',
    ].join('\n');

    expect(format(input)).toBe(expected);
  });

  it('preserves indentation inside multiline jq filter string', () => {
    const input = [
      'for sev in "${fail_sev_array[@]}"; do',
      'local sev_upper="${sev^^}"',
      'local sev_count',
      'sev_count=$(jq -r ' + '\\',
      '--arg sev "$sev_upper" ' + '\\',
      "'[",
      '  .Results[]? |',
      '  (',
      '    (.Vulnerabilities[]? // empty),',
      '    (.Misconfigurations[]? // empty),',
      '    (.Secrets[]? // empty)',
      '  ) | select(.Severity == $sev)',
      "] | length' " + '\\',
      '"$output" 2>/dev/null || echo "0")',
      'vuln_found_count=$((vuln_found_count + sev_count))',
      'done',
      '',
    ].join('\n');

    const expected = [
      'for sev in "${fail_sev_array[@]}"; do',
      '  local sev_upper="${sev^^}"',
      '  local sev_count',
      '  sev_count=$(jq -r ' + '\\',
      '    --arg sev "$sev_upper" ' + '\\',
      "    '[",
      '      .Results[]? |',
      '      (',
      '        (.Vulnerabilities[]? // empty),',
      '        (.Misconfigurations[]? // empty),',
      '        (.Secrets[]? // empty)',
      '      ) | select(.Severity == $sev)',
      "    ] | length' " + '\\',
      '    "$output" 2>/dev/null || echo "0")',
      '  vuln_found_count=$((vuln_found_count + sev_count))',
      'done',
      '',
    ].join('\n');

    const result = format(input);
    expect(result).toBe(expected);
  });

  it('preserves jq json object indentation inside multiline single quote', () => {
    const input = [
      'jq -n ' + '\\',
      '--arg schema "ci-tools-report" ' + '\\',
      '--arg version "1.0" ' + '\\',
      "'{",
      '  schema: $schema,',
      '  version: $version',
      "}' > \"$output_file\"",
      '',
    ].join('\n');

    const expected = [
      'jq -n ' + '\\',
      '  --arg schema "ci-tools-report" ' + '\\',
      '  --arg version "1.0" ' + '\\',
      "  '{",
      '    schema: $schema,',
      '    version: $version',
      "  }' > \"$output_file\"",
      '',
    ].join('\n');

    const result = format(input);
    expect(result).toBe(expected);
  });

  it('does not keep extra block indentation after multiline quoted object closes', () => {
    const input = [
      'wrap_ci_report() {',
      'local output_file="$1"',
      'jq -n ' + '\\',
      '--arg schema "ci-tools-report" ' + '\\',
      "'{",
      '  schema: $schema',
      "}' > \"$output_file\"",
      'log "Wrapped report saved"',
      '}',
      '',
    ].join('\n');

    const expected = [
      'wrap_ci_report() {',
      '  local output_file="$1"',
      '  jq -n ' + '\\',
      '    --arg schema "ci-tools-report" ' + '\\',
      "    '{",
      '      schema: $schema',
      "    }' > \"$output_file\"",
      '  log "Wrapped report saved"',
      '}',
      '',
    ].join('\n');

    const result = format(input);
    expect(result).toBe(expected);
  });

  it('normalizes excessive indentation in multiline jq summary string', () => {
    const input = [
      'severity_summary=$(jq -r ' + '\\',
      '  --arg sevs "$fail_severity" \'' ,
      '        ($sevs | split(",") | map(gsub("^\\\\s+|\\\\s+$"; "") | ascii_upcase)) as $slist',
      '        | [ .Results[]? | ((.Vulnerabilities[]? // empty), (.Misconfigurations[]? // empty), (.Secrets[]? // empty)) ] as $v',
      '        | $slist',
      '        | map(. as $sev | "\\($sev): \\($v | map(select(.Severity == $sev)) | length)")',
      '        | .[]',
      '        \'' + ' "$output" 2>/dev/null || true)',
      '',
    ].join('\n');

    const expected = [
      'severity_summary=$(jq -r ' + '\\',
      '  --arg sevs "$fail_severity" \'' ,
      '    ($sevs | split(",") | map(gsub("^\\\\s+|\\\\s+$"; "") | ascii_upcase)) as $slist',
      '    | [ .Results[]? | ((.Vulnerabilities[]? // empty), (.Misconfigurations[]? // empty), (.Secrets[]? // empty)) ] as $v',
      '    | $slist',
      '    | map(. as $sev | "\\($sev): \\($v | map(select(.Severity == $sev)) | length)")',
      '    | .[]',
      '  \'' + ' "$output" 2>/dev/null || true)',
      '',
    ].join('\n');

    const result = format(input);
    expect(result).toBe(expected);
  });

  it('formats tcsh switch/case blocks with proper nesting', () => {
    const input = [
      'switch ($1)',
      'case "start":',
      'echo "Starting $application..."',
      'breaksw',
      'case "stop":',
      'echo "Stopping $application..."',
      'breaksw',
      'case "restart":',
      'echo "Restarting $application..."',
      'breaksw',
      'default:',
      'echo "Unknown command"',
      'breaksw',
      'endsw',
      '',
    ].join('\n');

    const expected = [
      'switch ($1)',
      '  case "start":',
      '    echo "Starting $application..."',
      '    breaksw',
      '  case "stop":',
      '    echo "Stopping $application..."',
      '    breaksw',
      '  case "restart":',
      '    echo "Restarting $application..."',
      '    breaksw',
      '  default:',
      '    echo "Unknown command"',
      '    breaksw',
      'endsw',
      '',
    ].join('\n');

    const result = format(input);
    expect(result).toBe(expected);
  });

  it('formats tcsh if/else/endif blocks without trailing indentation drift', () => {
    const input = [
      '# Conditional expression',
      'if (-d $configdir) then',
      'echo "Config directory exists"',
      'else',
      'echo "Creating config directory"',
      'mkdir -p $configdir',
      'endif',
      '',
      '# Test file permissions',
      'if (-r $configdir && -w $configdir) then',
      'echo "Config directory is readable and writable"',
      'endif',
      '',
      '# Function definition',
      'set cleanupfiles = 0',
      'alias cleanup "rm -f /tmp/myapp_*; @ cleanupfiles++"',
      '',
      '# Use alias',
      'cleanup',
      '',
      'echo "Cleaned up $cleanupfiles operations"',
      '',
    ].join('\n');

    const expected = [
      '# Conditional expression',
      'if (-d $configdir) then',
      '  echo "Config directory exists"',
      'else',
      '  echo "Creating config directory"',
      '  mkdir -p $configdir',
      'endif',
      '',
      '# Test file permissions',
      'if (-r $configdir && -w $configdir) then',
      '  echo "Config directory is readable and writable"',
      'endif',
      '',
      '# Function definition',
      'set cleanupfiles = 0',
      'alias cleanup "rm -f /tmp/myapp_*; @ cleanupfiles++"',
      '',
      '# Use alias',
      'cleanup',
      '',
      'echo "Cleaned up $cleanupfiles operations"',
      '',
    ].join('\n');

    const result = format(input);
    expect(result).toBe(expected);
  });
});

describe('ShellFormatter: block opened on a continuation line', () => {
  // Cada caso é verificado como ponto fixo e reconstruído a partir da entrada sem indentação.
  const expectRebuilt = (expected: string[]): void => {
    const text = [...expected, ''].join('\n');
    const flattened = [...expected.map((line) => line.trimStart()), ''].join('\n');

    expect(format(text)).toBe(text);
    expect(format(flattened)).toBe(text);
  };

  it('indents the body of a "while" that follows a pipe and aligns "done" with it', () => {
    const input = [
      '# Deepest first, so a renamed folder never hides what is inside it.',
      'find "$DEST" -depth -name \'*Arkmodelo*\' -not -path \'*/.git/*\' -print0 |',
      '  while IFS= read -r -d \'\' path; do',
      '    base="$(basename "$path")"',
      '    mv "$path" "$(dirname "$path")/${base//Arkmodelo/$NAME}"',
      '  done',
      '',
    ].join('\n');

    expect(format(input)).toBe(input);
  });

  it('returns to the base level after the block is closed', () => {
    expectRebuilt([
      'find . -print0 |',
      '  while IFS= read -r -d \'\' path; do',
      '    echo "$path"',
      '  done',
      'echo after',
    ]);
  });

  it('keeps the levels inside a function and an "if"', () => {
    expectRebuilt([
      'f() {',
      '  if [ -d "$1" ]; then',
      '    find "$1" |',
      '      while read -r p; do',
      '        echo "$p"',
      '      done',
      '    echo in-if',
      '  fi',
      '  echo in-f',
      '}',
      'echo after',
    ]);
  });

  it('resumes the continuation when the closing line continues the command', () => {
    expectRebuilt([
      'cmd |',
      '  while read -r l; do',
      '    echo "$l"',
      '  done |',
      '  sort',
      'echo after',
    ]);
  });

  it('keeps the redirection of the closing line', () => {
    expectRebuilt([
      'cmd &&',
      '  while read -r l; do',
      '    echo "$l"',
      '  done < file',
      'echo after',
    ]);
  });

  it('handles if/elif/else after "&&"', () => {
    expectRebuilt([
      'cmd &&',
      '  if [ -f a ]; then',
      '    echo a',
      '  elif [ -f b ]; then',
      '    echo b',
      '  else',
      '    echo c',
      '  fi',
      'echo after',
    ]);
  });

  it('handles an "if" closed by "fi" at the end of a line', () => {
    expectRebuilt([
      'cmd &&',
      '  if a; then',
      '    b; fi',
      'echo after',
    ]);
  });

  it('handles "case" after a pipe', () => {
    expectRebuilt([
      'cmd |',
      '  case "$x" in',
      '    a)',
      '      echo a',
      '    ;;',
      '    b) echo b ;;',
      '  esac',
      'echo after',
    ]);
  });

  it('handles a group that starts on the continuation line', () => {
    expectRebuilt([
      'cmd |',
      '  {',
      '    read -r x',
      '    echo "$x"',
      '  }',
      'echo after',
    ]);
  });

  it.each(['until', 'while'])('handles "%s" after "&&"', (keyword) => {
    expectRebuilt([
      'a &&',
      `  ${keyword} b; do`,
      '    c',
      '  done',
      'echo after',
    ]);
  });

  it('handles a line that starts with the operator after a backslash', () => {
    expectRebuilt([
      'cmd \\',
      '  | while read -r l; do',
      '    echo "$l"',
      '  done',
      'echo after',
    ]);
  });

  it('handles a loop inside a command substitution', () => {
    expectRebuilt([
      'x=$(a |',
      '  while read -r l; do',
      '    echo "$l"',
      '  done)',
      'echo after',
    ]);
  });

  it('handles an operator followed by a backslash at the end of the line', () => {
    expectRebuilt([
      'git ls-remote "$remote" "$match*" | \\',
      '  while read -r hash i; do',
      '    echo "$i"',
      '  done',
      'printf \'%s\\n\' "$ids" && \\',
      '  if [ "$sftp" ]; then',
      '    echo sftp',
      '  fi || exit 1',
      'echo after',
    ]);
  });

  it('handles nested blocks opened on continuation lines', () => {
    expectRebuilt([
      'a |',
      '  while read -r x; do',
      '    b |',
      '      while read -r y; do',
      '        echo "$x $y"',
      '      done',
      '    echo mid',
      '  done',
      'echo after',
    ]);
  });

  it('keeps comments and blank lines at the level of the code around them', () => {
    expectRebuilt([
      'a |',
      '  # reads each line',
      '  while read -r x; do',
      '',
      '    # body',
      '    echo "$x"',
      '  done',
      'echo after',
    ]);
  });

  it('closes the block after a continued command that ends in a string or a comment', () => {
    expectRebuilt([
      'cmd |',
      '  while read -r x; do',
      '    docker run \\',
      '      "$x"',
      '  done',
      'cmd |',
      '  while read -r x; do',
      '    docker run "$x" \\',
      '      # no more arguments',
      '  done',
      'echo after',
    ]);
  });

  it('uses the configured indentation unit', () => {
    const input = ['cmd |', 'while read -r l; do', 'echo "$l"', 'done', 'echo after', ''].join('\n');
    const expected = ['cmd |', '\twhile read -r l; do', '\t\techo "$l"', '\tdone', 'echo after', ''].join('\n');

    expect(format(input, { indentStyle: 'tab' })).toBe(expected);
  });

  describe('"do" or "then" on the line after the header', () => {
    it('handles "while" with "do" on the next line', () => {
      expectRebuilt([
        'cmd |',
        '  while read -r l',
        '  do',
        '    echo "$l"',
        '  done',
        'echo after',
      ]);
    });

    it('handles "for" with "do" on the next line', () => {
      expectRebuilt([
        'cmd &&',
        '  for x in a b',
        '  do',
        '    echo "$x"',
        '  done',
        'echo after',
      ]);
    });

    it('handles "if" with "then" on the next line', () => {
      expectRebuilt([
        'cmd ||',
        '  if [ -f a ]',
        '  then',
        '    echo a',
        '  else',
        '    echo b',
        '  fi',
        'echo after',
      ]);
    });

    it('handles a chain of "if" blocks joined by "&&"', () => {
      expectRebuilt([
        'first &&',
        '',
        '  if test -n "$a"',
        '  then',
        '    echo a',
        '  fi &&',
        '',
        '  if test -n "$b"',
        '  then',
        '    echo b',
        '  fi &&',
        '',
        '  last',
        'echo after',
      ]);
    });
  });

  describe('commands that do not start on the continuation line stay as they were', () => {
    it('keeps "do" of a "for" whose list is continued', () => {
      expectRebuilt([
        'for w in a \\',
        '  b \\',
        '  c; do',
        '  echo "$w"',
        'done',
        'echo after',
      ]);
    });

    it('keeps "then" of an "if" whose condition is continued', () => {
      expectRebuilt([
        'if [ -f a ] &&',
        '  [ -f b ]; then',
        '  echo x',
        'elif [ -f c ] ||',
        '  [ -f d ]; then',
        '  echo y',
        'fi',
        'echo after',
      ]);
    });

    it('keeps "do" of a "while" whose condition is continued', () => {
      expectRebuilt([
        'while read -r line ||',
        '  [ -n "$line" ]; do',
        '  echo "$line"',
        'done',
        'echo after',
      ]);
    });

    it('does not open a block for a loop closed on its own line', () => {
      expectRebuilt([
        'cmd |',
        '  while read -r l; do echo "$l"; done',
        'echo after',
      ]);
    });

    it('does not open a block for an "if" closed on its own line', () => {
      expectRebuilt([
        'cmd &&',
        '  if a; then b; fi',
        'echo after',
      ]);
    });

    it('keeps a block that follows another command on the continuation line', () => {
      expectRebuilt([
        'a |',
        '  b | while read -r x; do',
        '  echo "$x"',
        'done',
        'echo after',
      ]);
    });

    it('keeps a group at the end of a continued command', () => {
      expectRebuilt([
        'test -d "$d" ||',
        '  mkdir "$d" || {',
        '  echo fail',
        '  exit 1',
        '}',
        'echo after',
      ]);
    });

    it('does not read a string followed by an operator as a line that starts with the operator', () => {
      expectRebuilt([
        'git askyesno \\',
        '  --title "Git Update Available" \\',
        '  "Download and install $name?" || {',
        '  echo no',
        '  return 1',
        '}',
        'printf \'%s\\n\' \\',
        '  "$a" | while read -r x; do',
        '  echo "$x"',
        'done',
        'echo after',
      ]);
    });

    it('does not read the end of a multi-line string followed by an operator as the start of the line', () => {
      const input = [
        'test "" = "$(grep x "$1" |',
        '  sort)" || {',
        '  echo dup',
        '  ret=1',
        '}',
        'echo after',
        '',
      ].join('\n');

      expect(format(input)).toBe(input);
    });

    it('reads a keyword after a backslash as an argument of the command', () => {
      expectRebuilt([
        'echo waiting \\',
        '  for server',
        'echo next',
        'echo ready \\',
        '  if needed',
        'echo after',
      ]);
    });

    it('keeps a header that is itself continued on the continuation line', () => {
      expectRebuilt([
        'cmd |',
        '  for w in a \\',
        '  b; do',
        '  echo "$w"',
        'done',
        'echo after',
      ]);
    });

    it('keeps a function defined after a continued command', () => {
      expectRebuilt([
        'a &&',
        '  b',
        'g() {',
        '  echo g',
        '}',
        'echo after',
      ]);
    });
  });
});

describe('ShellFormatter: block opened by "(" at the end of the line', () => {
  /** Confere que o texto é um ponto fixo e que é reconstruído a partir da entrada sem indentação. */
  function expectIndented (expected: string[]): void {
    const text = [...expected, ''].join('\n');
    const flattened = [...expected.map((line) => line.trimStart()), ''].join('\n');

    expect(format(text)).toBe(text);
    expect(format(flattened)).toBe(text);
  }

  it('indents the items of an array (reported snippet)', () => {
    expectIndented([
      'declare -A COLORS=(',
      '  [red]=ff0000 [green]=00ff00 [blue]=0000ff',
      ')',
      'items+=( # note',
      '  # comment',
      '  "a b"',
      '  c',
      ')',
      'echo end',
    ]);
  });

  it('indents a process substitution after "done" (reported snippet)', () => {
    expectIndented([
      'check() {',
      '  while IFS= read -r file; do',
      '    while IFS= read -r line; do',
      '      echo "$line"',
      '    done < <(',
      '      if [[ "$file" == *.json ]]; then',
      '        jq -r .name "$file"',
      '      else',
      '        cat "$file"',
      '      fi | sort -u',
      '    )',
      '  done < <(cd "$SRC" && find . -type f \\( -name a -o -name b \\))',
      '}',
      'echo end',
    ]);
  });

  it('indents a subshell with a redirection after it (reported snippet)', () => {
    expectIndented([
      'rc=0',
      '(',
      '  cd "$ROOT" || exit 1',
      '  # comment with ) and (',
      '  for name in "${!APP_@}"; do',
      '    [[ -n "${!name}" ]] || unset "$name"',
      '  done',
      '  run "$@"',
      ') > "$raw" 2> "$log" || rc=$?',
      'echo end',
    ]);
  });

  it.each([
    ['command substitution', ['x=$(', '  a |', '    b', ')']],
    ['arithmetic expansion', ['n=$((', '  1 + (2 * 3)', '))']],
    ['nested substitutions closed together', ['x=$(foo $(', '  bar', '))']],
    ['function with a subshell as its body', ['foo() (', '  cd /tmp', ')']],
    ['group inside a test', ['if [[ -n $a && (', '  $b == 1 || $c == 2', ') ]]; then', '  echo ok', 'fi']],
    ['subshell as the condition of an if', ['if (', '  a', '); then', '  b', 'elif (', '  c', '); then', '  d', 'fi']],
    ['if closed on the line of the ")"', ['if (', '  a', '); then b; fi']],
    ['subshell as the condition of a while', ['while (', '  a', '); do', '  b', 'done']],
    ['list of a for', ['for x in $(', '  ls', '); do', '  echo "$x"', 'done']],
    ['block opened after the ")"', ['(', '  a', ') || {', '  b', '}']],
    ['loop opened after the ")"', ['(', '  a', ') | while read -r l; do', '  echo "$l"', 'done']],
    ['")" at the end of the last line', ['x=(', '  a', '  b)']],
    ['")" after the word that closes a block', ['x=$(', '  if a; then', '    b', '  fi)']],
    ['parentheses opened and closed in the middle of the body', ['(', '  x=$(a', '  )', '  y=(b c)', ')']],
    ['nested blocks', ['x=(', '  $(', '    (', '      a', '    )', '  )', '  b', ')']],
  ])('indents the body and returns to the previous level: %s', (_name, lines) => {
    expectIndented(['f() {', ...lines.map((line) => `  ${line}`), '  echo next', '}', 'echo end']);
  });

  it.each([
    ['for d in */; do (', '); done'],
    ['for d in */; do (', ') & done'],
    ['while read -r d; do (', ') || exit 1; done < file'],
    ['{ (', ') }'],
  ])('closes the block of "%s" on the line "%s"', (open, close) => {
    expectIndented([open, '  cd "$d"', '  make', close, 'echo end']);
  });

  it.each([
    [['for d in */; do ('], 'done'],
    [['if a; then ('], 'fi'],
    [['while a', 'do ('], 'done'],
    [['for d in */; do x=$('], 'done'],
  ])('keeps the block of "%s" open after the ")"', (open, close) => {
    expectIndented([...open, '  a', ')', '  b', close, 'echo end']);
  });

  it('keeps the continuation level around the block', () => {
    expectIndented([
      'docker run \\',
      '  --name $(',
      '    echo a',
      '  ) \\',
      '  --rm',
      'cmd |',
      '  (',
      '    a',
      '  ) |',
      '  sort',
      'a &&',
      '  for x in $(',
      '    ls',
      '  ); do',
      '    echo "$x"',
      '  done',
      'echo end',
    ]);
  });

  it('does not read the ")" of a case pattern as the end of the block', () => {
    expectIndented([
      'x=$(',
      '  case "$1" in',
      '    a) echo 1 ;;',
      '    "b" | c)',
      '      echo $(two)',
      '    ;;',
      '    "d")',
      '      echo 3',
      '    ;;',
      '    (e) echo 4 ;;',
      '  esac',
      '  case $2 in a) echo 1 ;; b) echo 2 ;; esac',
      '  y=$(case $3 in a) echo 1 ;; esac)',
      '  echo in case of',
      ')',
      'echo end',
    ]);
  });

  it('does not read the parentheses of a parameter expansion as code', () => {
    expectIndented(['(', '  a=${v%)}', '  b=${v//(/x}', '  c=${v:-$(date)} d=${v%%[()]*}', '  echo ok', ')', 'echo end']);
  });

  it('finds the end of the block after a case with "in" on the next line', () => {
    const lines = format(['x=$(', '  case $1', '  in', '  a) echo 1 ;;', '  esac', ')', 'echo end', ''].join('\n')).split('\n');

    expect(lines.slice(1, 4)).toEqual(['  case $1', '  in', '  a) echo 1 ;;']);
    expect(lines.slice(5)).toEqual([')', 'echo end', '']);
  });

  it('does not read the ")" of the block as a case pattern', () => {
    expectIndented([
      'case $x in',
      '  a) y=$(',
      '    foo $(bar)',
      '  )',
      '  ;;',
      '  b)',
      '    z=(',
      '      1',
      '    )',
      '  ;;',
      'esac',
      'echo end',
    ]);
  });

  it('treats keywords in an array as plain items', () => {
    expectIndented(['words=(', '  if', '  then', '  done', '  fi', '  case', '  esac', '  }', '  else', ')', 'echo end']);
  });

  it('goes back to the level of the opening line when the body is unbalanced', () => {
    const input = ['f() {', '  (', '    fi', '    done', '  )', '  echo ok', '}', ''].join('\n');
    const lines = format(input).split('\n');

    expect(lines.slice(4)).toEqual(['  )', '  echo ok', '}', '']);
  });

  it('pairs the ")" with a "(" opened before a multi-line string', () => {
    const input = [
      '(',
      '  x=$(jq \'.a',
      '  .b\' "$1")',
      '  y=$(cmd \'a',
      '  b\' $(c \'d',
      '  e\'))',
      '  echo ok',
      ')',
      'echo end',
      '',
    ].join('\n');

    expect(format(input)).toBe(input);
  });

  it('keeps the previous indentation when the "(" is not at the end of the line', () => {
    const input = ['x=(a', 'b)', 'y=("a"', '"b")', 'z=$(cat <<EOF', '  body', 'EOF', ')', 'find . \\(', 'echo end', ''].join('\n');

    expect(format(input)).toBe(input);
  });

  it('uses the configured indentation', () => {
    expect(format('x=(\na\n)\n', { indentStyle: 'tab' })).toBe('x=(\n\ta\n)\n');
    expect(format('x=(\na\n)\n', { indentSize: 4 })).toBe('x=(\n    a\n)\n');
  });
});

describe('ShellFormatter: text of multi-line strings and heredocs', () => {
  it.each([
    ['Python code', ["python -c 'for i in range(2):", "    print(i)'"]],
    ['YAML in a variable', ["cfg='server:", '  port: 80', "  name: api'"]],
    ['text in double quotes', ['echo "Usage: app [options]', '      -h  help', ' -v  version"']],
    ['ANSI-C quoting', ["printf $'a", "      b\\'", "   c'"]],
    ['lines in column 0 that look like code', ["echo 'if a; then", 'done', '}', "fi'"]],
    ['jq filter in a variable (reported snippet)', ["filter='.items[] | {", '        name: .user.name,', "        url: .user.link }'"]],
    ['text between two strings of the same word', ["filter='.a", '      | [ \'"$other"\' ]', "   | .b'"]],
  ])('keeps the text as written at any level: %s', (_name, lines) => {
    const [first, ...rest] = lines;
    const wrap = (indent: string) => ['f() {', `${indent}${first}`, ...rest, `${indent}echo ok`, '}', ''].join('\n');

    expect(format([...lines, ''].join('\n'))).toBe([...lines, ''].join('\n'));
    expect(format(wrap('  '))).toBe(wrap('  '));
    expect(format(wrap('      '))).toBe(wrap('  '));
  });

  it('keeps spaces at the end of lines and repeated blank lines in the text', () => {
    const input = ["x='a  ", '', ' \t', '', "b  '  ", '', '', '', 'cat <<EOF  ', 'a  ', '', '  ', '', 'EOF  ', 'echo ok  ', ''].join('\n');
    const expected = ["x='a  ", '', ' \t', '', "b  '", '', 'cat <<EOF', 'a  ', '', '  ', '', 'EOF', 'echo ok', ''].join('\n');

    expect(format(input)).toBe(expected);
    expect(format(expected)).toBe(expected);
  });

  it('keeps the text of a string that is never closed', () => {
    const input = ["x='a  ", '', '', '', '  b  ', ''].join('\n');

    expect(format(input)).toBe(input);
  });

  it('still indents the code inside "$(...)" and keeps the strings in it', () => {
    const input = [
      'f() {',
      'x="$(',
      'python -c \'if a:  ',
      '    b\' |',
      'sort   ',
      '',
      '',
      '',
      'uniq',
      ')"',
      '}',
      '',
    ].join('\n');

    const expected = [
      'f() {',
      '  x="$(',
      '  python -c \'if a:  ',
      '    b\' |',
      '  sort',
      '',
      '  uniq',
      '  )"',
      '}',
      '',
    ].join('\n');

    expect(format(input)).toBe(expected);
    expect(format(expected)).toBe(expected);
  });

  it.each([
    ['case pattern', ['case $1 in', '"a" | b) echo 1 ;;', 'c) echo $(d) ;;', 'esac']],
    ['parameter expansion', ['echo ${v%)} ${v%)}']],
  ])('keeps the strings after a "%s" inside "$(...)"', (_name, lines) => {
    const input = ['x="$(', ...lines, "echo 'a   b  ", "      done )'", ')"', 'if a;then', 'b', 'fi', ''].join('\n');
    const expected = ['x="$(', ...lines, "echo 'a   b  ", "      done )'", ')"', 'if a; then', '  b', 'fi', ''].join('\n');

    expect(format(input)).toBe(expected);
  });

  it('still indents the code inside backticks and keeps the strings in it', () => {
    const input = ['f() {', 'x=`a |', 'b "it\'s', '    c" |', "d 'e", " f' `", 'echo ok', '}', ''].join('\n');
    const expected = ['f() {', '  x=`a |', '    b "it\'s', '    c" |', "    d 'e", " f' `", '  echo ok', '}', ''].join('\n');

    expect(format(input)).toBe(expected);
    expect(format(expected)).toBe(expected);
  });
});

describe('ShellFormatter: multi-line jq and awk programs', () => {
  it('puts the body one level deeper than the line that opens the quote', () => {
    const input = [
      'f() {',
      'printf "%s" "$x" | jq -s --argjson e "$E" \'',
      'if length == 0 then $e',
      '  else map(.code) end\'',
      'x="$(LC_ALL=C awk -F: -v a=1 \'',
      '            /a/ { print }',
      '              # it is a comment',
      '',
      '',
      '            END { print a }',
      '        \' "$f")"',
      '}',
      '',
    ].join('\n');

    const expected = [
      'f() {',
      '  printf "%s" "$x" | jq -s --argjson e "$E" \'',
      '    if length == 0 then $e',
      '      else map(.code) end\'',
      '  x="$(LC_ALL=C awk -F: -v a=1 \'',
      '    /a/ { print }',
      '      # it is a comment',
      '',
      '',
      '    END { print a }',
      '  \' "$f")"',
      '}',
      '',
    ].join('\n');

    expect(format(input)).toBe(expected);
    expect(format(expected)).toBe(expected);
  });

  it('moves a program that starts on the line of the quote together with the command', () => {
    const input = ['if a; then', "awk '/a/ { next }", '  /b/ { x = 1 }', "/c/ { y }' f", 'fi', ''].join('\n');
    const expected = ['if a; then', "  awk '/a/ { next }", '    /b/ { x = 1 }', "  /c/ { y }' f", 'fi', ''].join('\n');

    expect(format(input)).toBe(expected);
    expect(format(expected)).toBe(expected);
  });

  it('does not leave the program to the left of the command', () => {
    const input = ['if a; then', "  jq '.a", '| .b', "  | .c' f", 'fi', ''].join('\n');
    const expected = ['if a; then', "  jq '.a", '  | .b', "    | .c' f", 'fi', ''].join('\n');

    expect(format(input)).toBe(expected);
    expect(format(expected)).toBe(expected);
  });

  it('uses the configured indentation', () => {
    const input = "f() {\n    jq '\n        .a\n          | .b\n    ' f\n}\n";

    expect(format(input, { indentStyle: 'tab', indentSize: 4 })).toBe("f() {\n\tjq '\n\t\t.a\n\t\t  | .b\n\t' f\n}\n");
    expect(format("f() {\n\tjq '\n\t\t.a\n\t' f\n}\n", { indentSize: 4 })).toBe("f() {\n    jq '\n        .a\n    ' f\n}\n");
  });

  it.each([
    ['value of a jq option', ["jq -n --arg t 'a", "      b' '$t'"]],
    ['value of an awk option', ["awk -v 'a", "      b' '{ print }'"]],
    ['argument after the program', ["jq '.a' 'x", "      y'"]],
    ['program read from a file', ["jq -f prog.jq 'x", "      y'"]],
    ['unknown option', ["jq --unknown 'x", "      y'"]],
    ['line break inside a jq string', ['jq \'.a = "x', '      y" | .b', "      | .c' f"]],
    ['line break inside a jq string after an interpolation', ['jq \'"\\(.a | "b" + (1 | c)) x', '      y"\' f']],
    ['awk string continued with a backslash', ['awk \'{ print "a\\', '      b" }\' f']],
    ['redirection before the program', ["jq < f '.a", "      | .b'"]],
    ['program in double quotes', ['jq ".a', '      | .b" f']],
    ['program after another string of the same word', ["jq '.a'\"$b\"'", "      | .c' f"]],
    ['two multi-line strings', ['jq --arg a "x', "      y\" '.a", "      | .b' f"]],
    ['name that only contains jq', ["my-jq '.a", "      | .b' f"]],
    ['another command after jq', ["jq . f; echo 'a", "      b'"]],
    ['another command that receives jq as a word', ["echo jq 'a", "      b'"]],
    ['name of an object property', ["constructor 'a", "      b'"]],
  ])('keeps the text as written: %s', (_name, lines) => {
    const input = ['f() {', ...lines, '}', ''].join('\n');
    const expected = ['f() {', `  ${lines[0]}`, ...lines.slice(1), '}', ''].join('\n');

    expect(format(input)).toBe(expected);
  });

  it.each([
    "jq '\"\\(.a | \"b\" + (1 | c)",
    "jq '.a # \"comment",
    "jq '.a | \"x \\\" y\"",
    "if ! jq -e '.a",
    'x=$(echo $(date) | gojq -rn --indent 2 \'.a',
    "/usr/bin/gawk -F'\\t' -- '/a/",
    'case $x in a) jq \'.a',
  ])('recognizes the program in "%s"', (opening) => {
    const lines = format(`f() {\n${opening}\n  z' f\n`).split('\n');

    expect(lines[2]).toBe("    z' f");
  });
});

describe('ShellFormatter.formatDocument', () => {
  it('returns edits when formatting changes the document', () => {
    const formatter = new ShellFormatter(defaultOpts);
    const original = 'if[ true ];then\necho hi\nfi\n';
    const doc = {
      getText: () => original,
      positionAt: (offset: number) => ({ line: 0, character: offset }),
    } as any;

    const edits = formatter.formatDocument(doc);
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('if [ true ]; then\n  echo hi\nfi\n');
  });

  it('returns empty array when document is already formatted', () => {
    const formatter = new ShellFormatter(defaultOpts);
    const original = 'if [ true ]; then\n  echo hi\nfi\n';
    const doc = {
      getText: () => original,
      positionAt: (offset: number) => ({ line: 0, character: offset }),
    } as any;

    const edits = formatter.formatDocument(doc);
    expect(edits).toEqual([]);
  });
});
