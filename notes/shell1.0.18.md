# Release shell1.0.18

## Notes in en-US

### Changes in this version

- Package version bumped from `1.0.17` to `1.0.18`.
- **Fix**: a `(` at the end of a line did not open a level. The content of the parentheses stayed at the level of the line that opened them, while the `if` and `for` blocks inside were still indented.

  Before:

  ```bash
  items=(
  one
  two
  )
  (
  cd "$dir" || exit 1
  for f in *; do
    echo "$f"
  done
  ) > "$log"
  ```

  Now:

  ```bash
  items=(
    one
    two
  )
  (
    cd "$dir" || exit 1
    for f in *; do
      echo "$f"
    done
  ) > "$log"
  ```

  - It applies to arrays (`items=(`, `items+=(`), subshells, `x=$(`, `$((`, `done < <(`, functions with a subshell as their body and groups inside `[[ ... ]]`.
  - After the `)`, the indentation returns to the level of the line with the `(`, even if the blocks inside are unbalanced.
  - The `)` of a `case` pattern, escaped parentheses (`\(`) and those of a parameter expansion (`${v%)}`) do not close the block. In the list of an array, words such as `done` and `fi` are items.
  - `for d in */; do (` accepts both `); done` and `)` with `done` on another line.

- **Fix**: the text of a multi-line string was reindented. The spaces inside the quotes are data, and changing them could break the script:

  ```bash
  python -c 'for i in range(2):
      print(i)'
  ```

  The second line lost its indentation, and Python failed with `IndentationError`. In the same way, YAML in a variable lost its nesting, and text with lines in column 0 gained spaces inside a function. The text of `'...'`, `"..."` and `$'...'` is now kept as written, as selection formatting already did.

- **Fix**: spaces at the end of lines and repeated blank lines were removed from the text of multi-line strings and heredocs. They are now kept, in document and selection formatting.
- **Fix**: inside `"$(...)"`, the `)` of a `case` pattern (`a)`) or of a parameter expansion such as `${v%)}` was read as the end of the substitution. From there on the quotes were inverted, and the text of a string could be formatted as code.
- **Multi-line `jq` and `awk` programs**: indentation has no meaning in these languages, so the programs still follow the block they are in.
  - When the program starts on the line after the quote, the body goes one level deeper than the command, and a closing quote at the start of the last line is aligned with the command. Before, the body was placed at the level of the command.
  - When the program starts on the line of the quote, its lines move together with the command and do not stay to the left of it.
  - The indentation between the lines of the program is kept.
  - It only applies when the single-quoted string is the program of `jq`, `gojq`, `jaq`, `awk`, `gawk`, `mawk` or `nawk`. The value of an option (`--arg name '...'`, `-v`), a program with a line break inside one of its own strings, a filter stored in a variable and a command with an unknown option or a redirection before the program are kept as written.
- Code inside a multi-line `"$(...)"` or backticks is still reindented, and the strings in it are kept.
- Selection formatting: a `(` opened before the selection is taken into account, and so is the code after the end of a multi-line string (`' | while read -r l; do`), as in document formatting. Multi-line strings are kept as written, including `jq` and `awk` programs.
- What does not change: a `(` followed by content on the same line (`items=(a` followed by `b)`) keeps the previous indentation.
- Example `samples/example.bash`: a function with an array, a subshell, a process substitution, a multi-line text and an `awk` program.
- Additional validation: 6,600 generated scripts, with nested blocks, `case`, strings and heredocs, were formatted and read by Bash before and after. The code and the text were identical (`declare -f`), and all outputs are fixed points. `awk` programs were compared by running other generated scripts and the example before and after.
- The `shfmt` engine is not affected. No new configuration options.

## Notas em pt-BR

### Alterações desta versão

- Versão do pacote atualizada de `1.0.17` para `1.0.18`.
- **Correção**: um `(` no fim da linha não abria nível. O conteúdo dos parênteses ficava no nível da linha que os abriu, enquanto os blocos `if` e `for` dentro deles continuavam sendo indentados.

  Antes:

  ```bash
  itens=(
  um
  dois
  )
  (
  cd "$dir" || exit 1
  for f in *; do
    echo "$f"
  done
  ) > "$log"
  ```

  Agora:

  ```bash
  itens=(
    um
    dois
  )
  (
    cd "$dir" || exit 1
    for f in *; do
      echo "$f"
    done
  ) > "$log"
  ```

  - Vale para arrays (`itens=(`, `itens+=(`), subshells, `x=$(`, `$((`, `done < <(`, funções que têm um subshell como corpo e grupos dentro de `[[ ... ]]`.
  - Depois do `)`, a indentação volta ao nível da linha do `(`, mesmo que os blocos de dentro estejam desbalanceados.
  - O `)` de um padrão de `case`, os parênteses escapados (`\(`) e os de uma expansão de parâmetro (`${v%)}`) não fecham o bloco. Na lista de um array, palavras como `done` e `fi` são itens.
  - `for d in */; do (` aceita tanto `); done` quanto `)` com o `done` em outra linha.

- **Correção**: o texto de uma string multilinha era reindentado. Os espaços dentro das aspas são dados, e alterá-los podia quebrar o script:

  ```bash
  python -c 'for i in range(2):
      print(i)'
  ```

  A segunda linha perdia o recuo, e o Python falhava com `IndentationError`. Da mesma forma, um YAML em uma variável perdia o aninhamento, e um texto com linhas na coluna 0 ganhava espaços dentro de uma função. O texto de `'...'`, `"..."` e `$'...'` passa a ser mantido como foi escrito, como a formatação de seleção já fazia.

- **Correção**: os espaços no fim das linhas e as linhas em branco repetidas eram removidos do texto de strings multilinha e de heredocs. Eles passam a ser mantidos, na formatação de documento e de seleção.
- **Correção**: dentro de `"$(...)"`, o `)` de um padrão de `case` (`a)`) ou de uma expansão de parâmetro como `${v%)}` era lido como o fim da substituição. Dali em diante as aspas ficavam invertidas, e o texto de uma string podia ser formatado como código.
- **Programas `jq` e `awk` de várias linhas**: nessas linguagens o recuo não tem significado, então os programas continuam acompanhando o bloco em que estão.
  - Quando o programa começa na linha seguinte à da aspa, o corpo fica um nível à direita do comando, e a aspa de fechamento no início da última linha fica alinhada a ele. Antes, o corpo ficava no nível do comando.
  - Quando o programa começa na linha da aspa, as linhas dele se deslocam junto com o comando e não ficam à esquerda dele.
  - O recuo entre as linhas do programa é mantido.
  - Só vale quando a string de aspas simples é o programa de `jq`, `gojq`, `jaq`, `awk`, `gawk`, `mawk` ou `nawk`. O valor de uma opção (`--arg nome '...'`, `-v`), um programa com quebra de linha dentro de uma string dele, um filtro guardado em uma variável e um comando com opção desconhecida ou redirecionamento antes do programa ficam como foram escritos.
- O código dentro de `"$(...)"` multilinha ou de crases continua sendo reindentado, e as strings dentro dele são mantidas.
- Formatação de seleção: um `(` aberto antes da seleção é levado em conta, assim como o código depois do fim de uma string multilinha (`' | while read -r l; do`), como na formatação de documento. As strings multilinha são mantidas como foram escritas, inclusive os programas `jq` e `awk`.
- O que não muda: um `(` seguido de conteúdo na mesma linha (`itens=(a` seguido de `b)`) mantém a indentação anterior.
- Exemplo `samples/example.bash`: uma função com um array, um subshell, uma substituição de processo, um texto de várias linhas e um programa `awk`.
- Validação adicional: 6.600 scripts gerados, com blocos aninhados, `case`, strings e heredocs, foram formatados e lidos pelo Bash antes e depois. O código e o texto ficaram idênticos (`declare -f`), e todas as saídas são ponto fixo. Os programas `awk` foram comparados pela execução de outros scripts gerados e do exemplo, antes e depois.
- O engine `shfmt` não é afetado. Sem novas opções de configuração.

## Additional Information / Informações Adicionais

- Tag: `shell1.0.18`
- Release date / Data de lançamento: **2026-12-29**
