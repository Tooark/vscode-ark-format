# Release powershell1.2.7

## Notes in en-US

### Changes in this version

- Package version bumped from `1.2.6` to `1.2.7`.
- **Fix**: a parenthesis closed on a line that ends in a continuation left the rest of the file shifted. In `@{ Statement = @(@{ Effect = 'Allow'` followed by `Resource = '...' }) } |` and `ConvertTo-Json`, the `@(` opens on the first line and closes in `}) } |`, but the formatter skipped the parentheses of any line ending in `|` or a backtick. The level opened by `@(` was never closed: the line after the pipeline got one extra level and every following line of the file stayed one level to the right.
- **Fix**: a parenthesis opened on a continuation line could close an outer one. In `$r = @(` followed by `(Get-Item a |`, `Sort-Object)`, `'x'` and `)`, the inner `(` was not counted, so its `)` closed the `@(` and `'x'` lost one level.
  - Parentheses are now tracked on every line, in order, and each one remembers whether it added a level. A `)` closes the innermost pending parenthesis and only removes a level if that one added it; a `)` with nothing pending is ignored, as before.
  - Parentheses opened on a continuation line still add no level, because the continuation already indents: `if (($a)` followed by a backtick on the same line and then by `-and ($b)) {`, keeps a single continuation level, as before.
  - Each opener on a line still adds its own level, so the line after `@(@{` gets two levels and `})` aligns with the line that opened them. This is unchanged.
- Example `samples/example.complex.ps1`: a policy hashtable whose `@(` closes in `}) } |` before a pipeline, and an array with a parenthesized pipeline split over two lines.
- Tests: the reported case (`@(` closed on a line ending in `|`), a parenthesis opened on a continuation line inside a multi-line `@(`, a parenthesis closed in the middle of a line ending in a backtick, and the indentation state for each of them.
- Validation with 183 real scripts (the modules shipped with Windows PowerShell and PowerShell 7, other installed modules and the project examples), formatted with `1.2.6` and with `1.2.7`:
  - The only difference is the new block in `example.complex.ps1`, where `1.2.6` reproduces the defect (the pipeline line gets one extra level and the lines after it stay shifted). The other 182 scripts are formatted exactly as before, so the parenthesis rules only change where the count was wrong.
  - All outputs are fixed points.
  - The new block was run in PowerShell as written, with its indentation removed and after formatting that version: the output is the same in the three cases.
- No new configuration options.

## Notas em pt-BR

### Alterações desta versão

- Versão do pacote atualizada de `1.2.6` para `1.2.7`.
- **Correção**: um parêntese fechado em uma linha que termina em continuação deixava o restante do arquivo deslocado. Em `@{ Statement = @(@{ Effect = 'Allow'` seguido de `Resource = '...' }) } |` e `ConvertTo-Json`, o `@(` abre na primeira linha e fecha em `}) } |`, mas o formatador ignorava os parênteses de toda linha terminada em `|` ou crase. O nível aberto pelo `@(` nunca era fechado: a linha depois do pipeline ganhava um nível a mais e todas as linhas seguintes do arquivo ficavam um nível à direita.
- **Correção**: um parêntese aberto em uma linha de continuação podia fechar um parêntese externo. Em `$r = @(` seguido de `(Get-Item a |`, `Sort-Object)`, `'x'` e `)`, o `(` interno não era contado, então o `)` dele fechava o `@(` e `'x'` perdia um nível.
  - Os parênteses passam a ser acompanhados em todas as linhas, na ordem em que aparecem, e cada um guarda se somou um nível. Um `)` fecha o parêntese pendente mais interno e só remove um nível se aquele parêntese o tiver somado; um `)` sem parêntese pendente continua sendo ignorado.
  - Parênteses abertos em uma linha de continuação continuam sem somar nível, porque a continuação já indenta: `if (($a)` seguido de crase na mesma linha e depois de `-and ($b)) {`, mantém um único nível de continuação, como antes.
  - Cada abertura em uma linha continua somando o próprio nível, então a linha depois de `@(@{` ganha dois níveis e `})` fica alinhado com a linha que os abriu. Isso não mudou.
- Exemplo `samples/example.complex.ps1`: uma hashtable de política cujo `@(` fecha em `}) } |` antes de um pipeline, e um array com um pipeline entre parênteses quebrado em duas linhas.
- Testes: o caso relatado (`@(` fechado em uma linha terminada em `|`), um parêntese aberto em linha de continuação dentro de um `@(` de várias linhas, um parêntese fechado no meio de uma linha terminada em crase e o estado de indentação de cada um deles.
- Validação com 183 scripts reais (os módulos que acompanham o Windows PowerShell e o PowerShell 7, outros módulos instalados e os exemplos do projeto), formatados com a `1.2.6` e com a `1.2.7`:
  - A única diferença é o bloco novo do `example.complex.ps1`, em que a `1.2.6` reproduz o defeito (a linha do pipeline ganha um nível a mais e as linhas seguintes ficam deslocadas). Os outros 182 scripts são formatados exatamente como antes, então as regras de parênteses só mudam onde a conta estava errada.
  - Todas as saídas são ponto fixo.
  - O bloco novo foi executado no PowerShell como está escrito, sem a indentação e depois de formatar essa versão: a saída é a mesma nos três casos.
- Sem novas opções de configuração.

## Additional Information / Informações Adicionais

- Tag: `powershell1.2.7`
- Release date / Data de lançamento: **2026-12-09**
