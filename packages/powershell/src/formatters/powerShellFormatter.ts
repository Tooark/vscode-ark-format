import type * as vscode from 'vscode';
import { QuoteState, PowerShellFormatterOptions } from './types';
import { applyPowerShellSpacing, toPowerShellSpacingConfig } from './powerShellSpacing';
import { createInitialState, dedentBeforeLine, getControlText, indentAfterLine } from './powerShellIndent';
import { buildFullDocumentEdits } from '@tooark/ark-format-shared/edits';
import { isShebang } from '@tooark/ark-format-shared/lex';
import { alignPowerShellAssignments } from './powerShellAlign';
import { getQuoteModeAfterLine, isBlockCommentStart, isBlockCommentEnd, isCommentHelpKeyword, isHereStringLine, isLiteralQuoteState } from './powerShellLex';
import { formatTextGeneric } from './utils';

/**
 * Classe principal do formatador de PowerShell.
 * Recebe um documento do VSCode, formata seu conteúdo e retorna as edições necessárias para aplicar o formato.
 */
export class PowerShellFormatter {
  /**
   * Construtor do formatador de PowerShell.
   * @param opts - Opções de formatação que controlam o comportamento do formatador, como tamanho de indentação, regras de espaçamento, etc.
   */
  constructor (private readonly opts: PowerShellFormatterOptions) { }

  /**
   * Função para formatar um documento do VSCode, retornando as edições necessárias para aplicar o formato.
   * @param document - O documento do VSCode a ser formatado.
   * @returns Um array de edições de texto que representam as mudanças necessárias para aplicar o formato ao documento.
   */
  public formatDocument (document: vscode.TextDocument): vscode.TextEdit[] {
    return buildFullDocumentEdits(document, (original) => this.formatText(original));
  }

  /**
   * Função para formatar um texto de PowerShell, aplicando regras de espaçamento, indentação e outras formatações específicas.
   * @param originalText - O texto original do PowerShell a ser formatado.
   * @returns O texto formatado de acordo com as regras e opções configuradas.
   */
  public formatText (originalText: string): string {
    const formatted = formatTextGeneric<ReturnType<typeof createInitialState>, QuoteState, PowerShellFormatterOptions>({
      originalText,
      opts: this.opts,
      createInitialState,
      dedentBeforeLine,
      indentAfterLine,
      isShebang,
      // Here-strings são estados de aspas do lexer (`hereSq`/`hereDq`), como as demais strings
      detectHeredocInCode: () => null,
      getCodePartsOnly: getControlText,
      getQuoteModeAfterLine,
      trackQuotedLine: indentAfterLine,
      applySpacing: (line: string) => this.applySpacing(line),
      detectBlockCommentStart: isBlockCommentStart,
      isBlockCommentEnd,
      isBlockCommentKeyword: isCommentHelpKeyword,
      formatBlockComments: this.opts.formatBlockComments ?? false,
      // O texto de strings multilinha e de here-strings é um dado: é preservado sem reindentação e com os
      // espaços no fim das linhas. O código dentro de "$(...)" ainda é reindentado.
      isVerbatimQuoteLine: (_line: string, quoteMode: QuoteState) => isLiteralQuoteState(quoteMode),
      preserveLiteralWhitespace: true
    });

    // Alinhamento vertical dos operadores de atribuição em blocos contíguos, quando habilitado
    if (this.opts.alignAssignments === true) {
      return alignPowerShellAssignments(formatted);
    }

    return formatted;
  }

  /**
   * Função para aplicar as regras de espaçamento a uma linha de código. Os espaços no fim de uma linha
   * que abre uma string multilinha fazem parte do texto dela; os que vêm depois de `@'` ou `@"` não.
   * @param line - A linha sem os espaços iniciais.
   * @returns A linha com o espaçamento aplicado.
   */
  private applySpacing (line: string): string {
    const opensHereString = isHereStringLine(getQuoteModeAfterLine(line));

    return applyPowerShellSpacing(
      this.opts.trimTrailingWhitespace && opensHereString ? line.trimEnd() : line,
      toPowerShellSpacingConfig(this.opts)
    );
  }
}
