import * as vscode from 'vscode';
import { applyEditorConfigOverrides, formatterConfigKeys, getConfig, parseEditorConfig, powerShellConfigKeys } from './formatters/editorConfigReader';
import { PowerShellFormatter } from './formatters/powerShellFormatter';
import { createInitialState, dedentBeforeLine, getControlText, indentAfterLine, indentAfterQuotedLine } from './formatters/powerShellIndent';
import { getQuoteModeAfterLine, isBlockCommentEnd, isBlockCommentStart, isShebang, isFullLineComment } from './formatters/powerShellLex';
import { PowerShellRangeFormatter } from './formatters/powerShellRangeFormatter';
import { POWERSHELL_LANGUAGE_IDS, SUPPORTED_DOCUMENT_SCHEMES } from './formatters/types';
import type { IndentStyle, LineEnding, PowerShellFormatterOptions, PowerShellLanguageId, QuoteState, SelectionStart } from './formatters/types';

/**
 * Função de ativação da extensão. Registra os provedores de formatação para documentos e intervalos.
 * @param context O contexto de extensão fornecido pelo VS Code, usado para registrar os provedores e gerenciar suas assinaturas.
 */
export function activate (context: vscode.ExtensionContext) {
  // Escopo de linguagens configurável
  const config = getConfig('arkFormatPowerShell');
  const effectLanguages = config.get<PowerShellLanguageId[]>(formatterConfigKeys.effectLanguages) ?? [...POWERSHELL_LANGUAGE_IDS];

  // Cria um seletor de documentos combinando os idiomas e esquemas configurados
  const selector: vscode.DocumentSelector = effectLanguages.flatMap(lang =>
    SUPPORTED_DOCUMENT_SCHEMES.map(scheme => ({ scheme, language: lang }))
  );

  // Registra o provedor de formatação de documento
  const docProvider = vscode.languages.registerDocumentFormattingEditProvider(selector, {
    provideDocumentFormattingEdits (
      document: vscode.TextDocument,
      options: vscode.FormattingOptions,
      token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.TextEdit[]> {
      // Carrega a configuração para a extensão
      const cfg = getConfig('arkFormatPowerShell');

      // Verifica se a formatação está habilitada globalmente
      if (cfg.get<boolean>(formatterConfigKeys.enabled) === false) {
        return [];
      }

      // Verifica se a operação de formatação foi cancelada
      if (token.isCancellationRequested) {
        return [];
      }

      // Constrói as opções do formatador interno a partir da configuração do VS Code e do EditorConfig
      let formatterOptions = buildFormatterOptions(cfg, options);

      // Suporte EditorConfig
      if (cfg.get<boolean>(formatterConfigKeys.useEditorConfig) === true && document.uri.scheme === 'file') {
        const ecProps = parseEditorConfig(document.uri.fsPath);
        formatterOptions = applyEditorConfigOverrides(formatterOptions, ecProps);
      }

      // Cria o formatador interno com as opções construídas
      const formatter = new PowerShellFormatter(formatterOptions);

      // Formata o documento usando o formatador interno e retorna as edições necessárias
      return formatter.formatDocument(document);
    }
  });

  // Registra o provedor de formatação de intervalo
  const rangeProvider = vscode.languages.registerDocumentRangeFormattingEditProvider(selector, {
    provideDocumentRangeFormattingEdits (
      document: vscode.TextDocument,
      range: vscode.Range,
      options: vscode.FormattingOptions,
      token: vscode.CancellationToken
    ): vscode.ProviderResult<vscode.TextEdit[]> {
      // Carrega a configuração para a extensão
      const cfg = getConfig('arkFormatPowerShell');

      // Verifica se a formatação está habilitada globalmente
      if (cfg.get<boolean>(formatterConfigKeys.enabled) === false) {
        return [];
      }

      // Verifica se a formatação de intervalo está habilitada
      if (cfg.get<boolean>(formatterConfigKeys.rangeFormattingEnabled) === false) {
        return [];
      }

      // Verifica se a operação de formatação foi cancelada
      if (token.isCancellationRequested) {
        return [];
      }

      const reindent = cfg.get<boolean>(formatterConfigKeys.rangeFormattingReindent) ?? false;
      const useDocumentContext = cfg.get<boolean>(formatterConfigKeys.rangeFormattingUseDocumentContext) ?? true;

      // Constrói as opções do formatador interno a partir da configuração do VS Code e do EditorConfig
      let formatterOptions = buildFormatterOptions(cfg, options);

      // Verifica se o uso do EditorConfig está habilitado e se o documento é um arquivo
      if (cfg.get<boolean>(formatterConfigKeys.useEditorConfig) === true && document.uri.scheme === 'file') {
        const ecProps = parseEditorConfig(document.uri.fsPath);
        formatterOptions = applyEditorConfigOverrides(formatterOptions, ecProps);
      }

      // Analisa as linhas anteriores à seleção. O estado de aspas é sempre usado: sem ele, o texto de
      // uma string seria formatado como código. O nível de indentação depende da configuração.
      const context = computeSelectionContext(document, range.start);
      const baseIndent = reindent && useDocumentContext ? context.baseIndent : 0;

      // Cria o formatador de intervalo com as opções construídas, incluindo baseIndent
      const formatter = new PowerShellRangeFormatter({
        ...formatterOptions,
        removeLeadingBlankLines: false,
        insertFinalNewline: false,
        lineEnding: 'Auto',
        reindent,
        baseIndent,
        start: context.start
      });

      return formatter.formatRange(document, range);
    }
  });

  // Adiciona os provedores de formatação às assinaturas do contexto para gerenciamento de ciclo de vida
  context.subscriptions.push(docProvider, rangeProvider);
}

/**
 * Função para construir as opções do formatador interno a partir da configuração do VS Code e do EditorConfig.
 * As opções do EditorConfig sobrescrevem as opções padrão apenas quando definidas.
 * @param cfg Configuração do VS Code para a extensão, usada para ler as opções de formatação.
 * @param editorOptions Opções de formatação fornecidas pelo editor (ex: tabSize), usadas como fallback para algumas configurações.
 * @returns As opções de formatação construídas a partir da configuração do VS Code e do EditorConfig.
 */
function buildFormatterOptions (cfg: vscode.WorkspaceConfiguration, editorOptions: vscode.FormattingOptions): PowerShellFormatterOptions {
  return {
    indentStyle: cfg.get<IndentStyle>(formatterConfigKeys.indentStyle) ?? (editorOptions.insertSpaces === false ? 'tab' : 'space'),
    indentSize: cfg.get<number>(formatterConfigKeys.indentSize) ?? editorOptions.tabSize,
    lineEnding: cfg.get<LineEnding>(formatterConfigKeys.lineEnding) ?? 'CRLF',
    trimTrailingWhitespace: cfg.get<boolean>(formatterConfigKeys.trimTrailingWhitespace) ?? true,
    maxConsecutiveBlankLines: cfg.get<number>(formatterConfigKeys.maxConsecutiveBlankLines) ?? 1,
    removeLeadingBlankLines: cfg.get<boolean>(formatterConfigKeys.removeLeadingBlankLines) ?? true,
    insertFinalNewline: cfg.get<boolean>(formatterConfigKeys.insertFinalNewline) ?? true,
    collapseSpaces: cfg.get<boolean>(formatterConfigKeys.collapseSpaces) ?? true,
    formatBlockComments: cfg.get<boolean>(powerShellConfigKeys.formatBlockComments) ?? false,
    alignAssignments: cfg.get<boolean>(powerShellConfigKeys.alignAssignments) ?? false
  };
}

/**
 * Função para calcular o contexto de uma seleção a partir do trecho do documento anterior a ela.
 * @param document O documento a ser analisado.
 * @param position A posição inicial da seleção.
 * @returns O nível de indentação base e o ponto em que a seleção começa (ver `SelectionStart`).
 */
function computeSelectionContext (document: vscode.TextDocument, position: vscode.Position): { baseIndent: number; start: SelectionStart } {
  const st = createInitialState();
  let quoteMode: QuoteState = 'code';
  let inBlockComment = false;

  // Itera sobre as linhas anteriores à seleção para calcular o estado de indentação
  for (let i = 0; i < position.line; i++) {
    const raw = document.lineAt(i).text;
    const rawTrimmed = raw.trim();

    // Bloco de comentário multilinha (<# ... #>): o texto não é código e não afeta o contexto
    if (inBlockComment || (quoteMode === 'code' && isBlockCommentStart(rawTrimmed))) {
      inBlockComment = !(inBlockComment && isBlockCommentEnd(rawTrimmed));

      continue;
    }

    const nextQuoteMode = getQuoteModeAfterLine(raw, quoteMode);

    // Ignora conteúdo interno de strings multilinha; só o código fora delas conta para o contexto.
    if (quoteMode !== 'code') {
      indentAfterQuotedLine(raw, quoteMode, nextQuoteMode, st);
      quoteMode = nextQuoteMode;

      continue;
    }

    // Linhas vazias, shebangs e comentários de linha inteira não afetam a indentação
    if (rawTrimmed === '' || isShebang(rawTrimmed) || isFullLineComment(rawTrimmed)) {
      quoteMode = nextQuoteMode;

      continue;
    }

    // Atualiza o estado de indentação com base na linha atual
    const controlText = getControlText(raw, quoteMode);
    dedentBeforeLine(controlText, st);
    indentAfterLine(controlText, st);
    quoteMode = nextQuoteMode;
  }

  const midLine = position.character > 0;

  // O trecho da linha antes da seleção também pode abrir ou fechar uma string
  if (midLine && !inBlockComment) {
    quoteMode = getQuoteModeAfterLine(document.lineAt(position.line).text.slice(0, position.character), quoteMode);
  }

  return { baseIndent: Math.max(0, st.indent), start: { quoteMode, midLine } };
}

/**
 * Função de desativação da extensão
 */
export function deactivate () { }
