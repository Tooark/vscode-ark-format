import type * as vscode from 'vscode';
import { QuoteState, ShellFormatterOptions } from './types';
import { applyShellSpacing, toShellSpacingConfig } from './shellSpacing';
import { createInitialState, dedentBeforeLine, getControlText, indentAfterLine, trackParensInQuotedLine } from './shellIndent';
import { buildFullDocumentEdits } from '@tooark/ark-format-shared/edits';
import { isShebang } from '@tooark/ark-format-shared/lex';
import { reindentEmbeddedProgram } from './shellEmbedded';
import { detectHeredocInCode, getQuoteModeAfterLine, isLiteralQuoteState } from './shellLex';
import { formatTextGeneric } from './utils';

/**
 * Classe principal do formatador de shell script.
 * Recebe um documento do VSCode, formata seu conteúdo e retorna as edições necessárias para aplicar o formato.
 */
export class ShellFormatter {
  /**
   * Construtor do formatador de shell script.
   * @param opts - Opções de formatação que controlam o comportamento do formatador, como tamanho de indentação, regras de espaçamento, etc.
   */
  constructor (private readonly opts: ShellFormatterOptions) { }

  /**
   * Função para formatar um documento do VSCode, retornando as edições necessárias para aplicar o formato.
   * @param document - O documento do VSCode a ser formatado.
   * @returns Um array de edições de texto que representam as mudanças necessárias para aplicar o formato ao documento.
   */
  public formatDocument (document: vscode.TextDocument): vscode.TextEdit[] {
    return buildFullDocumentEdits(document, (original) => this.formatText(original));
  }

  /**
   * Função para formatar um texto de shell script, aplicando regras de espaçamento, indentação e outras formatações específicas.
   * @param originalText - O texto original do shell script a ser formatado.
   * @returns O texto formatado de acordo com as regras e opções configuradas.
   */
  public formatText (originalText: string): string {
    return formatTextGeneric<ReturnType<typeof createInitialState>, QuoteState, ShellFormatterOptions>({
      originalText,
      opts: this.opts,
      createInitialState,
      dedentBeforeLine,
      indentAfterLine,
      isShebang,
      detectHeredocInCode,
      getCodePartsOnly: getControlText,
      getQuoteModeAfterLine,
      trackQuotedLine: trackParensInQuotedLine,
      applySpacing: (line: string, opts: ShellFormatterOptions) => applyShellSpacing(line, toShellSpacingConfig(opts)),
      // O texto de strings multilinha e de heredocs é um dado: é preservado sem reindentação e com os
      // espaços no fim das linhas. O código dentro de "$(...)" e de crases ainda é reindentado.
      isVerbatimQuoteLine: (_line: string, quoteMode: QuoteState) => isLiteralQuoteState(quoteMode),
      preserveLiteralWhitespace: true,
      // Programas jq e awk são a exceção: neles o recuo não tem significado e acompanha o bloco.
      reindentQuotedBlock: (block) => reindentEmbeddedProgram(block, this.opts)
    });
  }
}
