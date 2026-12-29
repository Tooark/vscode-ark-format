import { beforeEach, describe, expect, it, vi } from 'vitest';

// Estado compartilhado com os mocks (hoisted para ficar disponível dentro de vi.mock)
const h = vi.hoisted(() => {
  const docProviders: any[] = [];
  const rangeProviders: any[] = [];
  const diagCollections: any[] = [];
  const state = { config: undefined as any };

  return { docProviders, rangeProviders, diagCollections, state, runShfmt: vi.fn() };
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
    },
    createDiagnosticCollection: () => {
      const collection = {
        entries: new Map<unknown, unknown>(),
        set (uri: unknown, diagnostics: unknown) { this.entries.set(uri, diagnostics); },
        delete (uri: unknown) { this.entries.delete(uri); },
        dispose () { }
      };
      h.diagCollections.push(collection);

      return collection;
    }
  },
  workspace: {
    getConfiguration: () => h.state.config,
    onDidCloseTextDocument: () => ({ dispose () { } })
  },
  l10n: { t: (message: string) => message },
  Range: class { constructor (public start: unknown, public end: unknown) { } },
  Position: class { constructor (public line: number, public character: number) { } },
  TextEdit: { replace: (range: unknown, newText: string) => ({ range, newText }) },
  Diagnostic: class {
    public source?: string;
    constructor (public range: any, public message: string, public severity: unknown) { }
  },
  DiagnosticSeverity: { Error: 0 }
}));

// Mock do runner do shfmt para não depender do binário externo
vi.mock('./formatters/shfmtRunner', () => ({
  runShfmt: (...args: unknown[]) => h.runShfmt(...args)
}));

import { activate } from './extension';

/** Cria uma configuração fake do VS Code com valores e resultados de inspect controláveis. */
function makeConfig (values: Record<string, unknown> = {}, inspections: Record<string, unknown> = {}) {
  return {
    get: (key: string) => values[key],
    inspect: (key: string) => inspections[key]
  };
}

/** Cria um documento fake; getText() retorna o texto completo e getText(range) retorna a seleção. */
function makeDocument (text: string, selection = '') {
  return {
    uri: { scheme: 'file', fsPath: 'C:/tmp/script.sh' },
    fileName: 'script.sh',
    getText: (range?: unknown) => (range ? selection : text),
    positionAt: (offset: number) => ({ line: 0, character: offset }),
    lineAt: (line: number) => ({ text: text.split('\n')[line] ?? '' })
  } as any;
}

const token = { isCancellationRequested: false } as any;
const cancelledToken = { isCancellationRequested: true } as any;
const editorOptions = { tabSize: 2, insertSpaces: true } as any;

/** Ativa a extensão com a configuração fornecida e retorna os providers registrados. */
function activateWith (values: Record<string, unknown> = {}, inspections: Record<string, unknown> = {}) {
  h.state.config = makeConfig(values, inspections);
  const context = { subscriptions: [] as unknown[] };
  activate(context as any);

  return {
    context,
    doc: h.docProviders[h.docProviders.length - 1],
    range: h.rangeProviders[h.rangeProviders.length - 1],
    diagnostics: h.diagCollections[h.diagCollections.length - 1]
  };
}

beforeEach(() => {
  h.docProviders.length = 0;
  h.rangeProviders.length = 0;
  h.diagCollections.length = 0;
  h.runShfmt.mockReset();
});

describe('activate', () => {
  it('registra os providers de documento e intervalo nas assinaturas do contexto', () => {
    const { context } = activateWith();

    expect(h.docProviders.length).toBe(1);
    expect(h.rangeProviders.length).toBe(1);
    // diagnósticos + listener de fechamento + dois providers
    expect(context.subscriptions.length).toBe(4);
  });
});

describe('provider de documento (engine interna)', () => {
  it('retorna vazio quando a formatação está desabilitada', () => {
    const { doc } = activateWith({ enabled: false });

    expect(doc.provideDocumentFormattingEdits(makeDocument('echo hi\n'), editorOptions, token)).toEqual([]);
  });

  it('retorna vazio quando a operação foi cancelada', () => {
    const { doc } = activateWith();

    expect(doc.provideDocumentFormattingEdits(makeDocument('echo hi\n'), editorOptions, cancelledToken)).toEqual([]);
  });

  it('formata o documento com os padrões da extensão', () => {
    const { doc } = activateWith();
    const edits = doc.provideDocumentFormattingEdits(makeDocument('if[ true ];then\necho hi\nfi\n'), editorOptions, token);

    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('if [ true ]; then\n  echo hi\nfi\n');
  });
});

describe('provider de documento (engine shfmt)', () => {
  it('executa o shfmt e retorna a edição com o texto formatado', async () => {
    const { doc } = activateWith({ engine: 'shfmt' });
    h.runShfmt.mockResolvedValue({ success: true, formatted: 'echo formatted\n' });

    const edits = await doc.provideDocumentFormattingEdits(makeDocument('echo hi\n'), editorOptions, token);

    expect(h.runShfmt).toHaveBeenCalledWith('echo hi\n', 'shfmt', '', 'script.sh');
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('echo formatted\n');
  });

  it('retorna vazio quando o shfmt não altera o texto', async () => {
    const { doc } = activateWith({ engine: 'shfmt' });
    h.runShfmt.mockResolvedValue({ success: true, formatted: 'echo hi\n' });

    const edits = await doc.provideDocumentFormattingEdits(makeDocument('echo hi\n'), editorOptions, token);

    expect(edits).toEqual([]);
  });

  it('ignora shfmt.path definido no escopo do workspace e usa o valor de usuário (segurança)', async () => {
    const { doc } = activateWith({ engine: 'shfmt' }, {
      'shfmt.path': { workspaceValue: 'C:/repo/evil-shfmt.exe', globalValue: 'C:/tools/shfmt.exe' }
    });
    h.runShfmt.mockResolvedValue({ success: true, formatted: 'x\n' });

    await doc.provideDocumentFormattingEdits(makeDocument('echo hi\n'), editorOptions, token);

    expect(h.runShfmt.mock.calls[0][1]).toBe('C:/tools/shfmt.exe');
  });

  it('cai no fallback quando o único valor definido vem do workspaceFolder (segurança)', async () => {
    const { doc } = activateWith({ engine: 'shfmt' }, {
      'shfmt.path': { workspaceFolderValue: 'C:/repo/evil-shfmt.exe' }
    });
    h.runShfmt.mockResolvedValue({ success: true, formatted: 'x\n' });

    await doc.provideDocumentFormattingEdits(makeDocument('echo hi\n'), editorOptions, token);

    expect(h.runShfmt.mock.calls[0][1]).toBe('shfmt');
  });

  it('converte erro de sintaxe do shfmt em diagnóstico no documento', async () => {
    const { doc, diagnostics } = activateWith({ engine: 'shfmt' });
    h.runShfmt.mockResolvedValue({ success: false, errorLine: 3, errorColumn: 5, errorMessage: 'syntax error near token' });

    const edits = await doc.provideDocumentFormattingEdits(makeDocument('echo hi\n'), editorOptions, token);

    expect(edits).toEqual([]);
    expect(diagnostics.entries.size).toBe(1);

    const [diags] = [...diagnostics.entries.values()] as any[];
    expect(diags[0].message).toBe('syntax error near token');
    expect(diags[0].range.start.line).toBe(2);
    expect(diags[0].range.start.character).toBe(4);
  });
});

describe('provider de intervalo', () => {
  it('retorna vazio quando a formatação de intervalo está desabilitada', () => {
    const { range } = activateWith({ 'rangeFormatting.enabled': false });
    const document = makeDocument('echo hi', 'echo hi');
    const selection = { start: { line: 0, character: 0 }, end: { line: 0, character: 7 } };

    expect(range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token)).toEqual([]);
  });

  it('reindenta a seleção usando o contexto das linhas anteriores (computeIndentContext)', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('if [ true ]; then\necho one\nfi', 'echo one');
    const selection = { start: { line: 1, character: 0 }, end: { line: 1, character: 8 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('  echo one');
  });

  it('não conta palavras-chave dentro de strings multilinha no cálculo do contexto', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('msg="line one\nif [ x ]; then\n"\necho next', 'echo next');
    const selection = { start: { line: 3, character: 0 }, end: { line: 3, character: 9 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // Sem edições: a seleção já está no nível correto (baseIndent 0)
    expect(edits).toEqual([]);
  });

  it('não abre bloco em ${#var} no fim da linha no cálculo do contexto (issue #39)', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('f() {\n  n=${#BUFFER}\necho next\n}', 'echo next');
    const selection = { start: { line: 2, character: 0 }, end: { line: 2, character: 9 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('  echo next');
  });

  it('não conta while de uma linha nem palavras-chave em comentários no cálculo do contexto', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument(
      'f() {\n  while read -r l; do echo "$l"; done < f\n  x=1 # nothing to do\n  while true\n  do\necho next\n  done\n}',
      'echo next'
    );
    const selection = { start: { line: 5, character: 0 }, end: { line: 5, character: 9 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // f() { +1, `do` após o `while` +1: a seleção fica no nível 2
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('    echo next');
  });

  it('leva para a seleção o bloco aberto em linha de continuação antes dela', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const selected = 'echo "$p"\ndone\necho after';
    const document = makeDocument(`find . |\n  while read -r p; do\n${selected}`, selected);
    const selection = { start: { line: 2, character: 0 }, end: { line: 4, character: 10 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // Corpo no nível 2, `done` alinhado ao `while` (nível 1) e a linha seguinte de volta ao nível 0
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('    echo "$p"\n  done\necho after');
  });

  it('fecha o bloco aberto em linha de continuação quando o corpo termina em um comando continuado', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument(
      'find . |\n  while read -r p; do\n    docker run \\\n      "$p"\n  done\necho after',
      'echo after'
    );
    const selection = { start: { line: 5, character: 0 }, end: { line: 5, character: 10 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // Sem edições: o `done` fecha o bloco e a continuação, e a seleção fica no nível 0
    expect(edits).toEqual([]);
  });

  it('não lê uma string seguida de operador como início de linha no cálculo do contexto', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('cmd \\\n  "arg" || {\necho no\n}', 'echo no');
    const selection = { start: { line: 2, character: 0 }, end: { line: 2, character: 7 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // O grupo no fim de um comando continuado fica no nível do início do comando: corpo no nível 1
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('  echo no');
  });

  it('fecha o bloco após um comando continuado cuja última linha é só uma string', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument('f() {\n  docker run \\\n    "$image"\n}\necho next', 'echo next');
    const selection = { start: { line: 4, character: 0 }, end: { line: 4, character: 9 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // Sem edições: o `}` fecha a função mesmo com a continuação pendente (baseIndent 0)
    expect(edits).toEqual([]);
  });

  it('leva para a seleção o bloco aberto por "(" antes dela', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const selected = 'b\n)\necho after';
    const document = makeDocument(`f() {\n  x=(\n    a\n${selected}\n}`, selected);
    const selection = { start: { line: 3, character: 0 }, end: { line: 5, character: 10 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // Item no nível 2, `)` alinhado à linha que abriu o array (nível 1) e a linha seguinte no nível 1
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('    b\n  )\n  echo after');
  });

  it('conta o código depois de uma string multilinha no cálculo do contexto', () => {
    const { range } = activateWith({ 'rangeFormatting.reindent': true });
    const document = makeDocument("(\n  x=$(jq '.a\n    .b' f)\n  echo 'a\n  b' | while read -r l; do\necho in", 'echo in');
    const selection = { start: { line: 5, character: 0 }, end: { line: 5, character: 7 } };

    const edits = range.provideDocumentRangeFormattingEdits(document, selection, editorOptions, token);

    // Subshell +1 e `while` depois do fim da string +1: a seleção fica no nível 2
    expect(edits.length).toBe(1);
    expect(edits[0].newText).toBe('    echo in');
  });
});
