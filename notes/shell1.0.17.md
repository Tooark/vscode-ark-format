# Release shell1.0.17

## Notes in en-US

### Changes in this version

- Package version bumped from `1.0.16` to `1.0.17`.
- **Fix**: a block that starts on a continuation line lost one level. In a command such as `find ... |` followed by `while ...; do`, the `while` line was indented as a continuation, but the level of the continuation was removed before the block was opened: the body stayed at the level of the `while` and `done` was placed one level to its left.

  Before:

  ```bash
  find "$DEST" -print0 |
    while IFS= read -r -d '' path; do
    mv "$path" "$path.bak"
  done
  ```

  Now:

  ```bash
  find "$DEST" -print0 |
    while IFS= read -r -d '' path; do
      mv "$path" "$path.bak"
    done
  ```

  - The level of the continuation is now kept until the block is closed: the body goes one level deeper than the line that opened the block, and `done`, `fi`, `esac` or `}` is aligned with that line. After the closing line the indentation returns to the level of the command.
  - It applies when the previous line ends in `|`, `&&` or `||` (with or without a `\` after the operator) and the first word of the line is `while`, `until`, `for`, `select`, `if`, `case` or a `{` on its own. It also applies when the previous line ends in `\` and the line starts with the operator, as in `cmd \` followed by `| while ...; do`.
  - When the closing line continues the command, as in `done |` followed by `sort`, the next line stays at the continuation level.
  - Nested blocks are supported, as well as `else`/`elif` and the branches of a `case` inside the block.

- **Fix**: the same case with the `do` or `then` on the next line. In `cmd &&` followed by `for x in a b` and `do` (or `if ...` and `then`), the `do`/`then` went back to the level of the first line. It now stays at the level of the header, as it already did for `while`, and the block is handled as above.
- What does not change: a block that only finishes its header on the continuation line belongs to the first line of the command and keeps the previous indentation.
  - `for w in a \` followed by `b; do`, `if [ -f a ] &&` followed by `[ -f b ]; then` and `while read -r line ||` followed by `[ -n "$line" ]; do`: body one level deep, closing at the level of the first line.
  - A loop or `if` closed on its own line (`while read -r l; do echo "$l"; done`) does not open a block.
  - A block that follows another command on the continuation line (`b | while read x; do`, `mkdir "$d" || {`) is closed at the level of the first line of the command, as before. This includes a line that starts with a string followed by an operator (`"$arg" || {`): strings are removed before the indentation decisions, and such a line is not confused with one that starts with the operator.
  - After a line that ends only in `\`, the first word of the next line is an argument: in `echo waiting \` followed by `for server`, the `for` is not a keyword.
  - A header that is itself continued on the continuation line (`cmd |` followed by `for w in a \` and `b; do`) keeps the previous indentation. No script of the validation set uses this form.
- Selection formatting: the same rules apply, and a block opened on a continuation line before the selection is taken into account, so its closing line inside the selection returns the following lines to the right level.
- Example `samples/example.bash`: a function with a `while` after `|` closed by `done |`, a `while` after `\` with the `|` at the start of the line, a `for` after `&&` with the `do` on the next line, and a `for` with a continued list, which keeps the previous indentation.
- Tests: the reported snippet; the level after the closing line; blocks inside a function and an `if`; `done |` and `done < file`; `if`/`elif`/`else`, `case`, `{`, `until`; the operator at the start of the line and the operator followed by `\`; a keyword after a plain `\`; a loop inside `$(...)`; nested blocks; comments and blank lines; `do`/`then` on the next line and a chain of `if` blocks joined by `&&`; the commands that must keep the previous indentation; the indentation state, the range formatter and the context computed for a selection. Each case is checked as a fixed point and rebuilt from unindented input.
- Additional validation with 155 real files (147 from Git for Windows, among shell scripts, hooks and completion scripts, and the project examples), formatted with `1.0.16` and with `1.0.17`: 16 of the Git for Windows files change, and only inside a block whose first word is on a continuation line (`git-filter-branch`, `git-subtree`, `git-request-pull`, `git-completion.bash`, `xzgrep`, `zgrep`, `ssh-copy-id`, among others). In the examples, `example.complex.sh` changes in its `grep ... |` / `while` block and `example.bash` in the new block. The differences are whitespace only and all outputs are fixed points. The new block in `example.bash` was run in Bash before and after formatting, with the same output.
- The `shfmt` engine is not affected. No new configuration options.

## Notas em pt-BR

### Alterações desta versão

- Versão do pacote atualizada de `1.0.16` para `1.0.17`.
- **Correção**: um bloco que começa em uma linha de continuação perdia um nível. Em um comando como `find ... |` seguido de `while ...; do`, a linha do `while` era indentada como continuação, mas o nível da continuação era removido antes de o bloco abrir: o corpo ficava no nível do `while` e o `done` ia um nível à esquerda dele.

  Antes:

  ```bash
  find "$DEST" -print0 |
    while IFS= read -r -d '' path; do
    mv "$path" "$path.bak"
  done
  ```

  Agora:

  ```bash
  find "$DEST" -print0 |
    while IFS= read -r -d '' path; do
      mv "$path" "$path.bak"
    done
  ```

  - O nível da continuação passa a valer até o fechamento do bloco: o corpo fica um nível à direita da linha que abriu o bloco, e o `done`, `fi`, `esac` ou `}` fica alinhado a ela. Depois da linha de fechamento, a indentação volta ao nível do comando.
  - Vale quando a linha anterior termina em `|`, `&&` ou `||` (com ou sem um `\` depois do operador) e a primeira palavra da linha é `while`, `until`, `for`, `select`, `if`, `case` ou um `{` sozinho. Vale também quando a linha anterior termina em `\` e a linha começa com o operador, como em `cmd \` seguido de `| while ...; do`.
  - Quando a linha de fechamento continua o comando, como em `done |` seguido de `sort`, a linha seguinte fica no nível da continuação.
  - Blocos aninhados são aceitos, assim como `else`/`elif` e os ramos de um `case` dentro do bloco.

- **Correção**: o mesmo caso com o `do` ou o `then` na linha seguinte. Em `cmd &&` seguido de `for x in a b` e `do` (ou `if ...` e `then`), o `do`/`then` voltava ao nível da primeira linha. Ele passa a ficar no nível do cabeçalho, como já acontecia com o `while`, e o bloco é tratado como acima.
- O que não muda: um bloco que só termina o cabeçalho na linha de continuação pertence à primeira linha do comando e mantém a indentação anterior.
  - `for w in a \` seguido de `b; do`, `if [ -f a ] &&` seguido de `[ -f b ]; then` e `while read -r line ||` seguido de `[ -n "$line" ]; do`: corpo com um nível, fechamento no nível da primeira linha.
  - Um laço ou `if` fechado na própria linha (`while read -r l; do echo "$l"; done`) não abre bloco.
  - Um bloco que vem depois de outro comando na linha de continuação (`b | while read x; do`, `mkdir "$d" || {`) é fechado no nível da primeira linha do comando, como antes. Isso inclui uma linha que começa com uma string seguida de operador (`"$arg" || {`): as strings são removidas antes das decisões de indentação, e essa linha não é confundida com uma que começa com o operador.
  - Depois de uma linha que termina só em `\`, a primeira palavra da linha seguinte é um argumento: em `echo waiting \` seguido de `for server`, o `for` não é palavra-chave.
  - Um cabeçalho que também continua na linha de continuação (`cmd |` seguido de `for w in a \` e `b; do`) mantém a indentação anterior. Nenhum script do conjunto de validação usa essa forma.
- Formatação de seleção: valem as mesmas regras, e um bloco aberto em linha de continuação antes da seleção é levado em conta, para que o fechamento dele dentro da seleção devolva as linhas seguintes ao nível correto.
- Exemplo `samples/example.bash`: uma função com um `while` depois de `|` fechado por `done |`, um `while` depois de `\` com o `|` no início da linha, um `for` depois de `&&` com o `do` na linha seguinte e um `for` com lista continuada, que mantém a indentação anterior.
- Testes: o trecho relatado; o nível depois da linha de fechamento; blocos dentro de uma função e de um `if`; `done |` e `done < file`; `if`/`elif`/`else`, `case`, `{`, `until`; o operador no início da linha e o operador seguido de `\`; uma palavra-chave depois de um `\` simples; um laço dentro de `$(...)`; blocos aninhados; comentários e linhas em branco; `do`/`then` na linha seguinte e uma cadeia de blocos `if` unidos por `&&`; os comandos que devem manter a indentação anterior; o estado de indentação, o formatador de seleção e o contexto calculado para uma seleção. Cada caso é verificado como ponto fixo e reconstruído a partir da entrada sem indentação.
- Validação adicional com 155 arquivos reais (147 do Git for Windows, entre scripts shell, hooks e scripts de completion, e os exemplos do projeto), formatados com a `1.0.16` e com a `1.0.17`: 16 dos arquivos do Git for Windows mudam, e somente dentro de um bloco cuja primeira palavra está em uma linha de continuação (`git-filter-branch`, `git-subtree`, `git-request-pull`, `git-completion.bash`, `xzgrep`, `zgrep`, `ssh-copy-id`, entre outros). Nos exemplos, o `example.complex.sh` muda no bloco `grep ... |` / `while` e o `example.bash` no bloco novo. As diferenças são apenas de espaços em branco e todas as saídas são ponto fixo. O bloco novo do `example.bash` foi executado no Bash antes e depois da formatação, com a mesma saída.
- O engine `shfmt` não é afetado. Sem novas opções de configuração.

## Additional Information / Informações Adicionais

- Tag: `shell1.0.17`
- Release date / Data de lançamento: **2026-12-19**
