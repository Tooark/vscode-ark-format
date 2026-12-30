import type * as vscode from 'vscode';
import { PowerShellRangeFormatterOptions, QuoteState } from './types';
import { buildRangeEdits } from '@tooark/ark-format-shared/edits';
import { normalizeToLf, trimTrailingWhitespace, reduceBlankLines } from './utils';
import { alignPowerShellAssignments } from './powerShellAlign';
import { applyPowerShellSpacing, toPowerShellSpacingConfig } from './powerShellSpacing';
import { createInitialState, dedentBeforeLine, getControlText, indentAfterLine, indentAfterQuotedLine } from './powerShellIndent';
import { getQuoteModeAfterLine, isBlockCommentEnd, isBlockCommentStart, isHereStringLine, isLiteralQuoteState, toLexerLine } from './powerShellLex';

/**
 * Classe para formatar um intervalo de texto em um documento do Visual Studio Code usando as opções fornecidas.
 */
export class PowerShellRangeFormatter {
  /**
   * Construtor da classe PowerShellRangeFormatter.
   * @param opts - As opções de formatação para PowerShell, incluindo reindentação, espaçamento e outras configurações.
   */
  constructor (private readonly opts: PowerShellRangeFormatterOptions) { }

  /**
   * Formata um intervalo de texto em um documento do Visual Studio Code.
   * @param document - O documento do Visual Studio Code que contém o texto a ser formatado.
   * @param range - O intervalo de texto a ser formatado.
   * @returns Um array de TextEdit contendo as edições necessárias para formatar o intervalo de texto.
   */
  public formatRange (document: vscode.TextDocument, range: vscode.Range): vscode.TextEdit[] {
    return buildRangeEdits(document, range, (selected) => this.formatSelectedText(selected));
  }

  /**
   * Formata o texto selecionado de acordo com as opções fornecidas.
   * @param originalSelection O texto original selecionado a ser formatado.
   * @returns O texto formatado de acordo com as opções de formatação.
   */
  public formatSelectedText (originalSelection: string): string {
    // Normaliza as quebras de linha para LF e divide o texto em linhas individuais
    const textLf = normalizeToLf(originalSelection);
    const rawLines = textLf.split('\n');
    const indentUnit = this.opts.indentStyle === 'tab' ? '\t' : ' '.repeat(Math.max(0, this.opts.indentSize));
    const out: string[] = [];
    // Índices (em out) das linhas que terminam dentro de texto literal: os espaços no fim delas e as
    // linhas em branco fazem parte do texto.
    const literalLines = new Set<number>();
    let quoteMode: QuoteState = this.opts.start?.quoteMode ?? 'code';
    let inBlockComment = false;

    // Verifica se a opção de reindentação está desativada.
    if (!this.opts.reindent) {
      // Itera sobre cada linha do texto selecionado
      for (const [index, raw] of rawLines.entries()) {
        // Bloco de comentário multilinha (<# ... #>): preservado como está. O texto do comentário
        // não é código, então apóstrofos e chaves dentro dele não alteram o estado de aspas.
        if (inBlockComment || (quoteMode === 'code' && isBlockCommentStart(raw.trim()))) {
          out.push(raw);
          inBlockComment = !(inBlockComment && isBlockCommentEnd(raw.trim()));

          continue;
        }

        const nextQuoteMode = getQuoteModeAfterLine(toLexerLine(raw, index, this.opts.start), quoteMode);
        const endsInLiteral = isLiteralQuoteState(nextQuoteMode);

        if (endsInLiteral) {
          literalLines.add(out.length);
        }

        // Preserva conteúdo literal de strings multilinha sem reprocessamento.
        if (quoteMode !== 'code') {
          out.push(raw);
          quoteMode = nextQuoteMode;

          continue;
        }

        // Carrega a linha sem espaços à direita para formatação
        const m = raw.match(/^(\s*)(.*)$/);
        const leading = m ? m[1] : '';
        const rest = m ? m[2] : raw;
        const trimmedRest = rest.trim();

        // Verifica se a parte restante da linha é vazia
        if (trimmedRest === '') {
          out.push('');
          quoteMode = nextQuoteMode;

          continue;
        }

        // Aplica o espaçamento de acordo com as opções fornecidas. Os espaços no fim de uma linha que
        // abre uma string fazem parte do texto dela; os que vêm depois de `@'` ou `@"` não.
        const keepTrailing = endsInLiteral && !isHereStringLine(nextQuoteMode);
        const spaced = applyPowerShellSpacing(keepTrailing ? rest : trimmedRest, toPowerShellSpacingConfig(this.opts));

        out.push(leading + spaced);
        quoteMode = nextQuoteMode;
      }

      // Aplica o trim de espaços em branco e a redução de linhas em branco consecutivas, se necessário.
      let lines = out;
      lines = trimTrailingWhitespace(lines, this.opts.trimTrailingWhitespace, literalLines);
      lines = reduceBlankLines(lines, this.opts.maxConsecutiveBlankLines, literalLines);

      return this.maybeAlignAssignments(lines.join('\n'));
    }

    // Cria um estado inicial para o processo de formatação, incorporando o baseIndent calculado do contexto do documento
    const st = createInitialState();
    st.indent = this.opts.baseIndent;

    // Itera sobre cada linha do texto selecionado
    for (const [index, raw] of rawLines.entries()) {
      // Carrega a linha sem espaços à direita para formatação
      const rawTrimmed = raw.trim();

      // Bloco de comentário multilinha (<# ... #>): preservado como está, como no formatador de
      // documento. O texto do comentário não é código, então apóstrofos, chaves e parênteses
      // dentro dele não alteram o estado de aspas nem a indentação.
      if (inBlockComment || (quoteMode === 'code' && isBlockCommentStart(rawTrimmed))) {
        out.push(raw);
        inBlockComment = !(inBlockComment && isBlockCommentEnd(rawTrimmed));

        continue;
      }

      const lineForFormatting = this.opts.trimTrailingWhitespace ? rawTrimmed : raw.trimStart();
      const lexerLine = toLexerLine(raw, index, this.opts.start);
      const nextQuoteMode = getQuoteModeAfterLine(lexerLine, quoteMode);
      const endsInLiteral = isLiteralQuoteState(nextQuoteMode);

      if (endsInLiteral) {
        literalLines.add(out.length);
      }

      // Preserva conteúdo literal de strings multilinha sem reprocessamento. O código que houver na
      // linha, depois da string, ainda conta para a indentação das linhas seguintes.
      if (quoteMode !== 'code') {
        out.push(raw);
        indentAfterQuotedLine(lexerLine, quoteMode, nextQuoteMode, st);
        quoteMode = nextQuoteMode;

        continue;
      }

      // Verifica se a parte restante da linha é vazia
      if (rawTrimmed === '') {
        out.push('');
        quoteMode = nextQuoteMode;

        continue;
      }

      const controlText = getControlText(raw, quoteMode);

      // Aplica a dedentação antes de processar a linha
      dedentBeforeLine(controlText, st);

      // Os espaços no fim de uma linha que abre uma string fazem parte do texto dela; os que vêm
      // depois de `@'` ou `@"` não.
      const keepTrailing = endsInLiteral && !isHereStringLine(nextQuoteMode);
      const spaced = applyPowerShellSpacing(keepTrailing ? raw.trimStart() : lineForFormatting, toPowerShellSpacingConfig(this.opts));

      // Aplica a indentação de acordo com o estado atual
      const indentStr = indentUnit.repeat(Math.max(0, st.indent));
      out.push(indentStr + spaced);

      // Aplica a indentação após processar a linha
      indentAfterLine(controlText, st);
      quoteMode = nextQuoteMode;
    }

    // Aplica o trim de espaços em branco e a redução de linhas em branco consecutivas, se necessário.
    let lines = out;
    lines = trimTrailingWhitespace(lines, this.opts.trimTrailingWhitespace, literalLines);
    lines = reduceBlankLines(lines, this.opts.maxConsecutiveBlankLines, literalLines);

    return this.maybeAlignAssignments(lines.join('\n'));
  }

  /**
   * Função para aplicar o alinhamento vertical de atribuições ao texto formatado, se a opção estiver habilitada.
   * @param formatted O texto já formatado do intervalo.
   * @returns O texto com as atribuições alinhadas, se a opção estiver habilitada; caso contrário, o texto original.
   */
  private maybeAlignAssignments (formatted: string): string {
    return this.opts.alignAssignments === true ? alignPowerShellAssignments(formatted, this.opts.start) : formatted;
  }
}
