import { beforeEach, describe, expect, it, vi } from 'vitest';

// Estado compartilhado com os mocks (hoisted para ficar disponível dentro de vi.mock)
const h = vi.hoisted(() => {
  const docProviders: any[] = [];
  const rangeProviders: any[] = [];
  const state = { config: undefined as any };

  return { docProviders, rangeProviders, state };
});

// Mock do módulo vscode: captura os providers registrados e expõe uma configuração controlável
vi.mock('vscode', () => ({
  languages: {
    registerDocumentFormattingEditProvider: (_selector: unknown, provider: unknown) => {
      h.docProviders.push(provider);

      return { dispose () { } };
    },
    registerDocumentRangeFormattingEditProvider: (_selector: unknown, provider: unknown) => {
      h.rangeProviders.push(provider);

      return { dispose () { } };
    }
  },
  workspace: {
    getConfiguration: () => h.state.config
  },
  Range: class { constructor (public start: unknown, public end: unknown) { } },
  Position: class { constructor (public line: number, public character: number) { } },
  TextEdit: { replace: (range: unknown, newText: string) => ({ range, newText }) }
}));

import { activate } from './extension';

/** Cria uma configuração fake do VS Code com valores controláveis. */
function makeConfig (values: Record<string, unknown> = {}) {
  return {
    get: (key: string) => values[key]
  };
}

/** Cria um documento fake; getText() retorna o texto completo e getText(range) retorna a seleção. */
function makeDocument (text: string, selection = '') {
  return {
    uri: { scheme: 'file', fsPath: 'C:/tmp/script.ps1' },
    fileName: 'script.ps1',
    getText: (range?: unknown) => (range ? selection : text),
    positionAt: (offset: number) => ({ line: 0, character: offset }),
    lineAt: (line: number) => ({ text: text.split('\n')[line] ?? '' })
  } as any;
}

const token = { isCancellationRequested: false } as any;
const cancelledToken = { isCancellationRequested: true } as any;
const editorOptions = { tabSize: 2, insertSpaces: true } as any;

/** Ativa a extensão com a configuração fornecida e retorna os providers registrados. */
function activateWith (values: Record<string, unknown> = {}) {
  h.state.config = makeConfig(values);
  const context = { subscriptions: [] as unknown[] };
  activate(context as any);

  return {
    context,
    doc: h.docProviders[h.docProviders.length - 1],
    range: h.rangeProviders[h.rangeProviders.length - 1]
  };
}

beforeEach(() => {
  h.docProviders.length = 0;
  h.rangeProviders.length = 0;
});

describe('activate', () => {
  it('registra os providers de documento e intervalo nas assinaturas do contexto', () => {
    const { context } = activateWith();

    expect(h.docProviders.length).toBe(1);
    expect(h.rangeProviders.length).toBe(1);
    expect(context.subscriptions.length).toBe(2);
  });
});

describe('provider de documento', () => {
  it('retorna vazio quando a formatação está desabilitada', () => {
    const { doc } = activateWith({ enabled: false });

    expect(doc.provideDocumentFormattingEdits(makeDocument('Write-Host "hi"\n'), editorOptions, token)).toEqual([]);
  });

  it('retorna vazio quando a operação foi cancelada', () => {
    const { doc } = activateWith();

    expect(doc.provideDocumentFormattingEdits(makeDocument('Write-Host "hi"\n'), editorOptions, cancelledToken)).toEqual([]);
  });

  it('formata o documento com os padrões da extensão (CRLF por padrão)', () => {
    const { doc } = activateWith();
    const edits = doc.provideDocumentFormattingEdits(makeDocument('if ($true) {\nWrite-Host "hi"\n}\n'), editorOptions, token);

    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('if ($true) {\r\n  Write-Host "hi"\r\n}\r\n');
  });
});

describe('provider de intervalo', () => {
  it('retorna vazio quando a formatação de intervalo está desabilitada', () => {
    const { range } = activateWith({ 'rangeFormatting.enabled': false });
    const document = makeDocument('Write-Host "hi"', 'Write-Host "hi"');
    const selection = { start: { line: 0, character: 0 }, end: { line: 0, character: 15 } };

    expect(range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token)).toEqual([]);
  });

  it('reindenta a seleção usando o contexto das linhas anteriores (computeSelectionContext)', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('if ($true) {\nWrite-Host "hi"\n}', 'Write-Host "hi"');
    const selection = { start: { line: 1, character: 0 }, end: { line: 1, character: 15 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('  Write-Host "hi"');
  });

  it('não conta conteúdo de here-strings no cálculo do contexto', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('$x = @"\nif ($true) {\n"@\nWrite-Host "next"', 'Write-Host "next"');
    const selection = { start: { line: 3, character: 0 }, end: { line: 3, character: 17 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // Sem edições: a seleção já está no nível correto (baseIndent 0)
    expect(edits).toEqual([]);
  });
});

describe('provider de intervalo: contexto com blocos de uma linha e # no meio de palavras', () => {
  it('não desloca o contexto após cláusulas que seguem blocos de uma linha', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument(
      'function Test {\n  try { Get-Item x }\n  catch { Write-Host err }\n  if ($a) { 1 }\n  else { 2 }\nWrite-Host "hi"\n}',
      'Write-Host "hi"'
    );
    const selection = { start: { line: 5, character: 0 }, end: { line: 5, character: 15 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('  Write-Host "hi"');
  });

  it('conta o bloco aberto em uma linha com # no meio de uma palavra', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('Invoke-RestMethod https://x.io/#/api | ForEach-Object {\nWrite-Host "hi"\n}', 'Write-Host "hi"');
    const selection = { start: { line: 1, character: 0 }, end: { line: 1, character: 15 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('  Write-Host "hi"');
  });
});

describe('provider de intervalo: contexto após bloco de comentário', () => {
  it('não conta o texto de um bloco <# ... #> no cálculo do contexto', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument(
      "function Test {\n  <#\n  .SYNOPSIS\n    Don't do this {\n    ) }\n  #>\n  if ($a) {\nWrite-Host \"hi\"\n  }\n}",
      'Write-Host "hi"'
    );
    const selection = { start: { line: 7, character: 0 }, end: { line: 7, character: 15 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // function { +1 e if { +1: o texto do bloco de comentário não participa do contexto
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('    Write-Host "hi"');
  });
});

describe('provider de intervalo: seleção que começa dentro de uma string', () => {
  /** Formata as linhas `first` a `last` de um documento, com a seleção a partir da coluna `character`. */
  function formatLines (lines: string[], first: number, last: number, settings: Record<string, unknown> = {}, character = 0) {
    const { range } = activateWith(settings);
    const selected = [lines[first].slice(character), ...lines.slice(first + 1, last + 1)].join('\n');
    const selection = { start: { line: first, character }, end: { line: last, character: lines[last].length } };
    const edits = range.provideDocumentRangeFormattingEdits(makeDocument(lines.join('\n'), selected), selection, editorOptions, token);

    return edits.length === 0 ? selected : edits[0].newText;
  }

  const variants: Array<[string, Record<string, unknown>]> = [
    ['padrão', {}],
    ['reindent', { 'rangeFormatting.reindent': true }],
    ['reindent sem o contexto do documento', { 'rangeFormatting.reindent': true, 'rangeFormatting.useDocumentContext': false }],
    ['alignAssignments', { alignAssignments: true }],
    ['reindent e alignAssignments', { 'rangeFormatting.reindent': true, alignAssignments: true }]
  ];
  const text = ['$a = 1', '$longo   =   2', '    x{   ', '', '', '', 'fim'];

  describe.each(variants)('%s', (_name, settings) => {
    it.each([
      ['here-string @\'', '  $t = @\'', '\'@'],
      ['here-string @"', '  $t = @"', '"@'],
      ['string de aspas simples', '  $t = \'a', '\''],
      ['string de aspas duplas', '  $t = "a', '"'],
      ['string dentro de "$(...)"', '  $t = "a $(\'b', '\')"']
    ])('preserva o texto: %s', (_kind, open, close) => {
      const lines = ['function Test {', open, ...text, close, '}'];

      expect(formatLines(lines, 2, 8, settings)).toBe(text.join('\n'));
    });

    it('preserva o texto quando a seleção começa no meio de uma linha', () => {
      // Selecionado a partir de `'@`, o terminador recuado continua sendo texto
      const lines = ['$t = @\'', '  \'@   ', 'nome   =   1', '\'@'];

      expect(formatLines(lines, 1, 2, settings, 2)).toBe('\'@   \nnome   =   1');
      // A string começa na linha da seleção, antes dela
      expect(formatLines(['$t = \'a   b   ', '$c   =   1', '\''], 0, 1, settings, 8)).toBe('  b   \n$c   =   1');
    });
  });

  it('formata o código da seleção depois do fim da string', () => {
    const lines = ['function Test {', '  Foo ("a', 'b   ', 'c")', 'Write-Host   1', '}'];

    expect(formatLines(lines, 2, 4)).toBe('b   \nc")\nWrite-Host 1');
    expect(formatLines(lines, 4, 4, { 'rangeFormatting.reindent': true })).toBe('  Write-Host 1');
  });

  it('conta o código depois do terminador de uma here-string no contexto', () => {
    const lines = ['function Test {', '  if ($x -eq @\'', 'a', '\'@) {', 'Write-Host 1', '  }', '}'];

    expect(formatLines(lines, 4, 4, { 'rangeFormatting.reindent': true })).toBe('    Write-Host 1');
  });
});
