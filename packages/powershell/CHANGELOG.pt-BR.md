# Changelog

Todas as mudanças relevantes do pacote `ark-format-powershell` estão documentadas aqui.

🌍 **Idiomas:** [![USA Flag](https://flagcdn.com/w20/us.png) English](https://github.com/Tooark/vscode-ark-format/blob/main/packages/powershell/CHANGELOG.md) · ![Brazil Flag](https://flagcdn.com/w20/br.png) **Português (este arquivo)**

## 1.2.8 - 2026-12-29

- Versão do pacote atualizada de `1.2.7` para `1.2.8`.
- Correção: o texto de uma string multilinha (`'...'` ou `"..."`) era reindentado na formatação de documento, o que alterava o valor: um texto de ajuda ou um YAML com linhas na coluna 0 ganhava espaços. O texto passa a ser mantido como foi escrito.
- Correção: os espaços no fim das linhas e as linhas em branco repetidas passam a ser mantidos no texto de strings multilinha e de here-strings, na formatação de documento e de seleção.
- Correção: uma here-string só termina com `'@` ou `"@` na coluna 0, como no PowerShell. Um `'@` recuado é texto. Antes, o restante da here-string era formatado como código, e o terminador verdadeiro podia ser recuado, o que é um erro de sintaxe.
- Correção: o código depois do terminador (`'@ | Set-Content demo.yml`) deixava sem formatação as linhas seguintes, até o fim da próxima here-string ou do arquivo.
- Correção: uma here-string dentro de `$(...)` em outra `@"..."@` fechava a de fora. A here-string de fora passa a ser mantida inteira, inclusive o código do `$(...)` dela.
- Correção: uma string multilinha que termina em `")` ou `" }` deixava as linhas seguintes um nível à direita.
- Correção (formatação de seleção): uma seleção que começa dentro de uma string ou here-string era formatada como código. O início da seleção passa a ser conferido com as linhas anteriores, mesmo com `rangeFormatting.useDocumentContext` desligado.
- O código dentro de `"$(...)"` multilinha continua acompanhando o bloco em que está, na formatação de documento.
- Exemplo `samples/example.complex.ps1` com esses casos.
- Novos testes de regressão para os formatadores de documento e de seleção, o lexer, o estado de indentação, o alinhamento de atribuições e o início de uma seleção.
- Detalhes: [notes/powershell1.2.8.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.8.md)

## 1.2.7 - 2026-12-09

- Versão do pacote atualizada de `1.2.6` para `1.2.7`.
- Correção: um parêntese fechado em uma linha terminada em `|` ou crase (`@(@{ ...` fechado em `}) } |`) não era contado, e todas as linhas seguintes do arquivo ficavam um nível à direita.
- Correção: o `)` de um parêntese aberto em linha de continuação (`(Get-Item a |` seguido de `Sort-Object)`) fechava um `@(` externo de várias linhas, e a linha seguinte perdia um nível. Parênteses abertos em linha de continuação continuam sem somar nível.
- Exemplo `samples/example.complex.ps1` com esses casos.
- Novos testes de regressão do formatador e do estado de indentação.
- Detalhes: [notes/powershell1.2.7.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.7.md)

## 1.2.6 - 2026-11-21

- Versão do pacote atualizada de `1.2.5` para `1.2.6`.
- Correção: `else`, `elseif`, `catch` e `finally` em linha própria depois de um bloco de uma linha (`try { ... }` seguido de `catch { ... }`) perdiam um nível e deixavam o restante da função deslocado. A indentação passa a seguir o saldo de `{` e `}` de cada linha, então blocos que abrem ou fecham no meio da linha (`function f { param($a)`, `Write-Host 1 }`) também são acompanhados.
- Correção: comandos e chaves de hashtable que começam com uma palavra-chave de cláusula (`Catch-Errors`, `Else = 2`, `Finally = 4`) não são mais lidos como cláusulas.
- Correção: `#Requires`, `#region` e `#endregion` não recebem mais espaço depois do `#`. `# Requires` é um comentário comum, então o requisito era descartado sem aviso, e `# region` não é um marcador de dobra.
- Correção: o `#` no meio de uma palavra (`C#`, `a#b`, `https://host/#/rota`, `--cor=#fff`) era tratado como comentário. Os espaços dentro de uma string seguinte eram colapsados, um `{` no fim da linha não era visto e uma here-string aberta naquela linha era reformatada.
- Correção: variáveis entre chaves, como `${#nome#}` ou `${a  b}`, são mantidas como escritas. Antes, um `#` ou espaços repetidos no nome eram alterados, o que renomeava a variável.
- Correção: comentários de bloco no meio da linha (`if ($a) <# motivo #> {`) não escondem mais o código depois deles.
- Correção: `})` e `}}` no início da linha ficam alinhados com a linha que abriu os blocos, e `) -join (` mantém as linhas seguintes indentadas.
- Correção (formatação de seleção): o texto de um bloco `<# ... #>` era lido como código. Um apóstrofo no texto de ajuda (`Don't`) congelava o restante da seleção, e chaves nele alteravam o contexto calculado. O bloco passa a ser preservado, como na formatação de documento.
- Exemplo `samples/example.complex.ps1` com esses casos.
- Novos testes de regressão para os formatadores de documento e de seleção, o lexer, a indentação, o espaçamento e o contexto da seleção.
- Detalhes: [notes/powershell1.2.6.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.6.md)

## 1.2.5 - 2026-11-18

- Versão do pacote atualizada de `1.2.4` para `1.2.5`.
- Changelog em inglês ([#24](https://github.com/Tooark/vscode-ark-format/discussions/24)): o `CHANGELOG.md`, arquivo exibido no Marketplace, passa a ser em inglês, e a versão em português foi movida para `CHANGELOG.pt-BR.md`, com seletor de idioma nos dois arquivos, como no README.
- Notas de release em `notes/` passam a ser bilíngues (inglês e português), incluindo as das versões anteriores.
- Sem alterações funcionais no motor de formatação.
- Detalhes: [notes/powershell1.2.5.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.5.md)

## 1.2.4 - 2026-11-16

- Versão do pacote atualizada de `1.2.3` para `1.2.4`.
- Correção (equivalente PowerShell da [#34](https://github.com/Tooark/vscode-ark-format/issues/34)): o formatador apagava ou deixava de formatar as linhas seguintes a uma string com aspas dentro de uma subexpressão, como `Write-Host "Nome: $($user.Name.Trim('"'))"`. O lexer passa a tratar `$(...)` dentro de aspas duplas como um novo contexto de aspas, incluindo parênteses balanceados, escapes com crase, comentários, here-strings aninhadas (preservadas sem reindentação) e subexpressões em várias linhas.
- Correção: aspas escapadas com crase fora de strings (`` `" `` e `` `' ``) não abrem mais uma string por engano.
- Proteção contra perda de dados: se uma string continuar aberta até o fim do arquivo, as linhas pendentes passam a ser preservadas sem alterações em vez de descartadas.
- Exemplo `samples/example.complex.ps1` com subexpressões com aspas aninhadas.
- Novos testes de regressão para aspas aninhadas em subexpressões, here-strings aninhadas, aspas escapadas e string aberta até o fim do arquivo.
- Detalhes: [notes/powershell1.2.4.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.4.md)

## 1.2.3 - 2026-09-13

- Versão do pacote atualizada de `1.2.2` para `1.2.3`.
- Correção: as regras de espaçamento eram aplicadas também ao texto dos comentários de linha (`#`). O `collapseSpaces` removia espaços de alinhamento em colunas (ex.: blocos `Uso:`/`Env:` em cabeçalhos de script) e a regra de chave de abertura alterava código citado em comentários (`function Test{` → `function Test {`, `if ($x){` → `if ($x) {`).
- O texto do comentário passa a ser preservado literalmente; as regras continuam valendo para o código que o precede, o espaço entre o código e o `#` de um comentário inline continua sendo colapsado, o espaço após o marcador (`#texto` → `# texto`) continua sendo normalizado e `#>` segue preservado. Comentários em bloco (`<# ... #>`) já não passavam por essas regras e permanecem regidos por `formatBlockComments`.
- Novos testes de regressão: alinhamento em comentários de linha inteira e inline, código citado em comentário, `#` escapado por crase, e cabeçalho de script como ponto fixo do formatador.
- Detalhes: [notes/powershell1.2.3.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.3.md)

## 1.2.2 - 2026-07-20

- Versão do pacote atualizada de `1.2.1` para `1.2.2`.
- Correção: here-strings (`@' ... '@` e `@" ... "@`) declaradas indentadas (dentro de `if`, `function`, `try` etc.) deixavam de ser preservadas — a indentação do bloco era aplicada ao corpo e ao terminador (`'@`/`"@`), que precisa ficar na coluna 0. O resultado quebrava o script e corrompia o conteúdo literal (ex.: C# em `Add-Type -TypeDefinition`).
- Here-strings passam a ser tratadas pelo mecanismo de heredoc e preservadas verbatim: corpo mantido byte a byte e terminador na coluna 0, qualquer que seja a indentação da linha de abertura.
- Detecção de here-string reescrita sobre `getQuoteModeAfterLine`, reconhecendo corretamente as aberturas `@'`/`@"`. Correção específica do PowerShell; o formatador de Shell permanece inalterado.
- Novos testes de regressão para here-string indentada (conteúdo verbatim, terminador na coluna 0 e idempotência).
- Detalhes: [notes/powershell1.2.2.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.2.md)

## 1.2.1 - 2026-07-06

- Versão do pacote atualizada de `1.2.0` para `1.2.1`.
- Campo `sponsor` adicionado ao manifesto da extensão, habilitando o botão de apoio (GitHub Sponsors) na página do Marketplace.
- GIFs de demonstração do README regenerados (`powershell-settings.gif` e `powershell-using.gif`) com capturas atualizadas e maior qualidade.
- Sem alterações funcionais no motor de formatação.
- Detalhes: [notes/powershell1.2.1.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.1.md)

## 1.2.0 - 2026-07-05

- Nova opção `arkFormatPowerShell.alignAssignments` (padrão `false`) para alinhamento vertical dos operadores de atribuição (`=`, `+=`, `-=`, `*=`, `/=`, `%=`, `??=`) em blocos contíguos de atribuições de variáveis (`$var = ...`) e entradas de hashtable (`Chave = valor`).
  - Alinhamento pelo caractere `=` final do operador, calculado por linha (a linha mais larga define a coluna do bloco).
  - Blocos encerram em linha em branco, comentário ou outra instrução; níveis de indentação diferentes alinham separadamente.
  - Conteúdo de here-strings (`@' '@`, `@" "@`) e blocos de comentário (`<# #>`) nunca é alterado; continuações com crase/pipe não quebram o bloco.
  - Compatível com todos os fins de linha (`LF`, `CRLF` e `Auto`), preservando o fim de linha configurado.
  - Desligado (padrão), o `collapseSpaces` normaliza alinhamentos existentes para 1 espaço.
- Correção de indentação: cláusulas `else`/`elseif`/`catch`/`finally` em linha própria (após um `}` isolado) não são mais dedentadas duas vezes; passam a alinhar no mesmo nível do bloco anterior, como no estilo `} catch {`.
- Correção de indentação: conteúdo de parênteses multilinha (`@(...)`, `$(...)`, `(...)` de chamadas com argumentos quebrados) passa a receber um nível de indentação, com o `)` de fechamento alinhado à linha que abriu; aninhamentos (array em hashtable, hashtable em array) acumulam níveis corretamente. Arrays em linha única e conteúdo de here-strings permanecem intocados.
- Limpeza de localização: remoção da chave não utilizada `ark.incompatible.flag` dos bundles l10n (EN e pt-BR); ela só é consumida pelo formatador de Shell (shfmt).
- Motor de alinhamento promovido ao pacote compartilhado (`@tooark/ark-format-shared/align`), reutilizado pelos formatadores de Makefile e PowerShell.
- Refatoração interna sem mudança de comportamento: helpers de edição e espaçamento promovidos ao pacote compartilhado (`@tooark/ark-format-shared/edits` e `/spacing`), remoção de código sem uso (coleção de diagnósticos inerte e re-exports órfãos) e guards do provider de intervalo alinhados ao padrão das demais extensões.
- Novos testes da camada de extensão: ativação, providers de documento/intervalo (padrão `CRLF`), reindentação de seleção com contexto e here-strings ignoradas no cálculo do contexto.
- Seção de apoio (Support) adicionada aos READMEs (EN/PT-BR).
- Versão do pacote atualizada de `1.1.0` para `1.2.0`.
- Detalhes: [notes/powershell1.2.0.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.2.0.md)

## 1.1.0 - 2026-06-27

- Nova opção `arkFormatPowerShell.formatBlockComments` (padrão `false`) para controlar a formatação de comentários de bloco (`<# ... #>`).
  - Desabilitada: o comentário de bloco é preservado sem alteração na indentação interna.
  - Habilitada: o conteúdo é reindentado com base no `indentSize` (delimitadores no nível do código, palavras-chave da comment-based help com um nível e o conteúdo abaixo com dois).
- Comentários de bloco passam a ser tratados como bloco opaco no motor de formatação, evitando que a indentação interna seja achatada.
- Inclusão de testes de regressão para os modos habilitado/desabilitado, indentação aninhada e comentário de bloco em linha única.
- Versão do pacote atualizada de `1.0.9` para `1.1.0`.
- Detalhes: [notes/powershell1.1.0.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.1.0.md)

## 1.0.9 - 2026-06-27

- Versão do pacote atualizada de `1.0.8` para `1.0.9`.
- Rodada de manutenção de segurança nas dependências (avisos do Dependabot) aplicada via `overrides` no workspace.
- Atualização dos GIFs de demonstração (`media/powershell-settings.gif` e `media/powershell-using.gif`).
- Sem alterações funcionais no motor de formatação.
- Detalhes: [notes/powershell1.0.9.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.9.md)

## 1.0.8 - 2026-05-31

- Versão do pacote atualizada de `1.0.7` para `1.0.8`.
- Auditoria dos cenários equivalentes às regressões corrigidas no Shell (`inline blocks` e blocos aninhados) sem identificação de impacto funcional no formatter de PowerShell.
- Inclusão de cobertura de regressão para `switch` aninhado e `if/else` em uma linha, evitando drift de indentação em futuras mudanças.
- Detalhes: [notes/powershell1.0.8.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.8.md)

## 1.0.7 - 2026-05-31

- Versão do pacote atualizada de `1.0.6` para `1.0.7`.
- Remoção de log de ativação no `activate`, reduzindo ruído no host da extensão.
- Ajuste no pipeline de publicação para remover passagem explícita de token nas chamadas de `vsce` e `ovsx`.
- Detalhes: [notes/powershell1.0.7.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.7.md)

## 1.0.6 - 2026-05-27

- Ajuste de documentação bilíngue: links de idioma do README migrados de `raw.githubusercontent.com` para `github.com/.../blob/...`.
- Versão do pacote atualizada de `1.0.5` para `1.0.6`.
- Endurecimento de segurança no workspace de build/publicação: override de `tmp` para `>=0.2.6` no lockfile do monorepo.
- Detalhes: [notes/powershell1.0.6.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.6.md)

## 1.0.5 - 2026-05-27

- Reestruturação completa do README para o novo padrão de documentação.
- Inclusão de `README.pt-BR.md` com navegação de idiomas EN/PT-BR.
- Correções de consistência na documentação (`lineEnding` alinhado com o default real).
- Versão do pacote atualizada de `1.0.4` para `1.0.5`.
- Detalhes: [notes/powershell1.0.5.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.5.md)

## 1.0.4 - 2026-05-23

- Limpeza de comandos não utilizados no manifesto e arquivos de localização.
- Atualização de dependência do workspace (`qs` para `6.15.2`).
- Versão do pacote atualizada de `1.0.3` para `1.0.4`.
- Detalhes: [notes/powershell1.0.4.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.4.md)

## 1.0.3 - 2026-05-22

- Correção de formatação para preservar fechamento de comentário em bloco `#>`.
- Inclusão de testes de regressão para o cenário corrigido.
- Revisão de defaults no README e remoção da seção Autor.
- Versão do pacote atualizada de `1.0.2` para `1.0.3`.
- Detalhes: [notes/powershell1.0.3.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.3.md)

## 1.0.2 - 2026-05-21

- Correção de integração com VS Code removendo `contributes.languages` (evita impacto em syntax highlighting).
- Versão do pacote atualizada de `1.0.1` para `1.0.2`.
- Detalhes: [notes/powershell1.0.2.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.2.md)

## 1.0.1 - 2026-05-21

- Ajustes visuais na seção de autor do README (avatar e espaçamento).
- Versão do pacote atualizada de `1.0.0` para `1.0.1`.
- Detalhes: [notes/powershell1.0.1.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.1.md)

## 1.0.0 - 2026-05-21

- Primeira versão estável do formatador PowerShell.
- Suporte a formatação completa e por seleção, indentação inteligente e `.editorconfig`.
- Detalhes: [notes/powershell1.0.0.md](https://raw.githubusercontent.com/Tooark/vscode-ark-format/main/notes/powershell1.0.0.md)
