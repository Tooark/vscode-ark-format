# Release powershell1.2.8

## Notes in en-US

### Changes in this version

- Package version bumped from `1.2.7` to `1.2.8`.
- **Fix**: the text of a multi-line string was reindented in document formatting. The spaces inside the quotes are data, so the value of the string changed.

  Before (`1.2.7` indented the text of a script that had `-h` in column 2):

  ```powershell
  function Show-Usage {
    if ($Help) {
      "Usage: config [options]
      -h  help
        details"
    }
  }
  ```

  Now:

  ```powershell
  function Show-Usage {
    if ($Help) {
      "Usage: config [options]
    -h  help
      details"
    }
  }
  ```

- **Fix**: spaces at the end of lines and repeated blank lines were removed from the text of multi-line strings and here-strings. They are now kept, in document and selection formatting.
- **Fix**: a here-string only ends with `'@` or `"@` in column 0, as in PowerShell.
  - An indented `'@` was read as the end. The rest of the here-string was formatted as code, and the real terminator could be indented, which PowerShell rejects with `White space is not allowed before the string terminator`.
  - Code after the terminator (`'@ | Set-Content demo.yml`, `'@ -replace 'a', 'b'`) was not recognized. The following lines were left unformatted, up to the end of the next here-string or of the file.
- **Fix**: a here-string inside `$(...)` in another `@"..."@` closed the outer one, and from there on text and code were swapped. The outer here-string is now kept whole, including the code in its `$(...)`.
- **Fix**: a multi-line string that ends in `")` or `" }` left the following lines one level to the right.

  Before:

  ```powershell
  $jobs | ForEach-Object { Write-Host "job
    $_" }
    Get-Date
  ```

  Now:

  ```powershell
  $jobs | ForEach-Object { Write-Host "job
  $_" }
  Get-Date
  ```

- **Fix** (selection formatting): a selection that starts inside a string or here-string was formatted as code. The lines before the selection are now always read to find out whether it starts inside a string, even with `rangeFormatting.useDocumentContext` off. That option still controls only the base indentation.
- What does not change: code inside a multi-line `"$(...)"` still follows the block it is in, in document formatting.
- Known limits: multi-line strings in curly quotes (`“ ”`) are still formatted as code, and an unpaired `(` in a string nested in `"$(...)"` can still change the text around it.
- Example `samples/example.complex.ps1`: a function with a multi-line string, a string that ends in `")`, a here-string with an indented `'@` and code after the terminator, and nested here-strings. The block was run in PowerShell as written, with the indentation of the code removed, and after formatting that version: the output is the same in the three cases. Formatted with `1.2.7`, the same block has a syntax error.
- Validation with 370 real scripts (the modules shipped with Windows PowerShell and PowerShell 7, other installed modules and the project examples), read by the PowerShell parser before and after formatting:
  - `1.2.7` changed the text of strings in 26 scripts in document formatting and in 22 in selection formatting. `1.2.8` changes none.
  - The code is the same in all of them, there are no new syntax errors, and all outputs are fixed points.
  - 160 selections that start inside a string of these scripts: `1.2.7` changed the text in 94, or 150 with `rangeFormatting.reindent` and `alignAssignments` on. `1.2.8` changes none.
- No new configuration options.

## Notas em pt-BR

### Alterações desta versão

- Versão do pacote atualizada de `1.2.7` para `1.2.8`.
- **Correção**: o texto de uma string multilinha era reindentado na formatação de documento. Os espaços dentro das aspas são dados, então o valor da string mudava.

  Antes (a `1.2.7` recuava o texto de um script que tinha o `-h` na coluna 2):

  ```powershell
  function Show-Usage {
    if ($Help) {
      "Uso: config [opcoes]
      -h  ajuda
        detalhes"
    }
  }
  ```

  Agora:

  ```powershell
  function Show-Usage {
    if ($Help) {
      "Uso: config [opcoes]
    -h  ajuda
      detalhes"
    }
  }
  ```

- **Correção**: os espaços no fim das linhas e as linhas em branco repetidas eram removidos do texto de strings multilinha e de here-strings. Eles passam a ser mantidos, na formatação de documento e de seleção.
- **Correção**: uma here-string só termina com `'@` ou `"@` na coluna 0, como no PowerShell.
  - Um `'@` recuado era lido como o fim. O restante da here-string era formatado como código, e o terminador verdadeiro podia ser recuado, o que o PowerShell recusa com `White space is not allowed before the string terminator`.
  - O código depois do terminador (`'@ | Set-Content demo.yml`, `'@ -replace 'a', 'b'`) não era reconhecido. As linhas seguintes ficavam sem formatação, até o fim da próxima here-string ou do arquivo.
- **Correção**: uma here-string dentro de `$(...)` em outra `@"..."@` fechava a de fora, e dali em diante texto e código ficavam trocados. A here-string de fora passa a ser mantida inteira, inclusive o código do `$(...)` dela.
- **Correção**: uma string multilinha que termina em `")` ou `" }` deixava as linhas seguintes um nível à direita.

  Antes:

  ```powershell
  $jobs | ForEach-Object { Write-Host "job
    $_" }
    Get-Date
  ```

  Agora:

  ```powershell
  $jobs | ForEach-Object { Write-Host "job
  $_" }
  Get-Date
  ```

- **Correção** (formatação de seleção): uma seleção que começa dentro de uma string ou here-string era formatada como código. As linhas anteriores à seleção passam a ser sempre lidas para saber se ela começa dentro de uma string, mesmo com `rangeFormatting.useDocumentContext` desligado. Essa opção continua controlando só a indentação base.
- O que não muda: o código dentro de `"$(...)"` multilinha continua acompanhando o bloco em que está, na formatação de documento.
- Limites conhecidos: strings multilinha com aspas curvas (`“ ”`) ainda são formatadas como código, e um `(` sem par em uma string dentro de `"$(...)"` ainda pode alterar o texto em volta.
- Exemplo `samples/example.complex.ps1`: uma função com uma string multilinha, uma string que termina em `")`, uma here-string com um `'@` recuado e código depois do terminador, e here-strings aninhadas. O bloco foi executado no PowerShell como está escrito, sem a indentação do código e depois de formatar essa versão: a saída é a mesma nos três casos. Formatado com a `1.2.7`, o mesmo bloco fica com erro de sintaxe.
- Validação com 370 scripts reais (os módulos que acompanham o Windows PowerShell e o PowerShell 7, outros módulos instalados e os exemplos do projeto), lidos pelo analisador do PowerShell antes e depois de formatar:
  - A `1.2.7` alterava o texto de strings em 26 scripts na formatação de documento e em 22 na de seleção. A `1.2.8` não altera nenhum.
  - O código é o mesmo em todos, não há erros de sintaxe novos, e todas as saídas são ponto fixo.
  - 160 seleções que começam dentro de uma string desses scripts: a `1.2.7` alterava o texto em 94, ou em 150 com `rangeFormatting.reindent` e `alignAssignments` ligados. A `1.2.8` não altera nenhuma.
- Sem novas opções de configuração.

## Additional Information / Informações Adicionais

- Tag: `powershell1.2.8`
- Release date / Data de lançamento: **2026-12-29**
