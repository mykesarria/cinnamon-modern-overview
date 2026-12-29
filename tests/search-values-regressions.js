#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
const r = createRuntime();
const grid = r.modules.appSearch;
const search = r.modules.searchResults;
let passed = 0, failed = 0;
function test(name, callback) {
    try { callback(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.message.split('\n')[0]); }
}

test('search folds case the same way in every language', () => {
    const { toLocaleLowerCase } = String.prototype;
    // SpiderMonkey follows the session locale; act as a Turkish session.
    String.prototype.toLocaleLowerCase = function () { return toLocaleLowerCase.call(this, 'tr'); };
    try {
        const fold = A.symbol(r, 'normalize');
        for (const [name, typed] of [['Inkscape', 'ink'], ['IDLE', 'idle'], ['İnternet', 'inter'], ['Işık', 'isik']])
            assert.ok(fold(name).startsWith(fold(typed)), `${typed} finds ${name}: ${fold(name)}`);
    } finally { String.prototype.toLocaleLowerCase = toLocaleLowerCase; }
});

test('typing on narrows app matches incrementally with the same results as a fresh scan', () => {
    const names = [
        ['Visual Studio Code', 'Code editing', 'Development;IDE', 'code.desktop'],
        ['VS Code', 'Editor', '', 'vscode.desktop'],
        ['LibreOffice Calc', 'Spreadsheet', 'Office', 'libreoffice-calc.desktop'],
        ['LibreOffice Writer', 'Word processor', 'Office', 'libreoffice-writer.desktop'],
        ['Firefox Web Browser', 'Browse the Web', 'Internet;WWW', 'firefox.desktop'],
        ['Terminal', 'Use the command line', 'shell;prompt;command', 'org.gnome.Terminal.desktop'],
        ['Configurações do Sistema', 'Preferências', 'settings;control', 'cinnamon-settings.desktop'],
        ['Arquivos', 'Gerenciador de arquivos', 'files;folder', 'nemo.desktop'],
        ['Área de Impressão', 'Impressoras', 'print', 'system-config-printer.desktop'],
        ['Calculadora', 'Cálculos', 'math', 'gnome-calculator.desktop'],
        ['GIMP Image Editor', 'Edit images', 'paint;photo', 'gimp.desktop'],
        ['Thunderbird Mail', 'Email', 'mail', 'thunderbird.desktop'],
        ['Text Editor', 'Edit text files', 'notepad', 'xed.desktop'],
        ['System Monitor', 'Processes', 'task manager', 'gnome-system-monitor.desktop'],
        ['Disks', 'Manage drives', 'partition', 'gnome-disks.desktop']
    ];
    const catalog = [];
    for (let copy = 0; copy < 8; copy++)
        for (const [name, description, keywords, id] of names)
            catalog.push({ ...grid._buildAppSearchMetadata(copy ? `${name} ${copy}` : name, description, keywords, `${copy}-${id}`),
                app: { id: `${copy}-${id}` } });
    const find = A.symbol(r, 'findAppMatches'), forget = A.symbol(r, 'forgetDirectMatches');
    const ids = list => list.map(entry => entry.desktopId);
    const sequences = ['visual studio', 'vscode', 'vsco', 'libreofficec', 'libre calc', 'fire', 'firefxo',
        'terminal', 'config', 'configuracoes', 'área', 'area de', 'arq', 'calc', 'gimp image', 'text ed', 'sys mon', 'disks'];
    for (const word of sequences) {
        let typed = '';
        for (const character of word) {
            typed += character;
            for (const limit of [6, 200]) {
                const incremental = ids(find(catalog, typed, limit));
                forget();
                const fresh = ids(find(catalog, typed, limit));
                assert.deepEqual(incremental, fresh, `${typed} (limit ${limit})`);
                // Leave the cache as typing would: the next character narrows it.
                find(catalog, typed, limit);
            }
        }
        // Erasing back is a new prefix: the cache must not narrow it.
        assert.deepEqual(ids(find(catalog, word.slice(0, 2), 6)), (forget(), ids(find(catalog, word.slice(0, 2), 6))), word);
    }
    // Another catalog array is never narrowed by the previous one's matches.
    find(catalog, 'fire', 6);
    const other = catalog.slice(0, 10);
    assert.deepEqual(ids(find(other, 'firef', 6)), (forget(), ids(find(other, 'firef', 6))));
});

test('the joined-name rule still matches after a short single word', () => {
    const catalog = [{ ...grid._buildAppSearchMetadata('VS Code', '', '', 'editor-a.desktop'), app: {} }];
    const find = A.symbol(r, 'findAppMatches');
    A.symbol(r, 'forgetDirectMatches')();
    assert.equal(find(catalog, 'vsc', 6).length, 0, 'three characters do not use the joined name');
    assert.equal(find(catalog, 'vsco', 6).length, 1, 'four do, although "vsc" matched nothing');
});

test('calculator preserves exact safe integers beyond twelve significant digits', () => {
    for (const [expression, expected] of [
        ['1234567890123+1', 1234567890124],
        ['-1234567890123-1', -1234567890124],
        ['12345678901234/2', 6172839450617],
        ['9007199254740991-1', 9007199254740990],
        ['9007199254740990+1', Number.MAX_SAFE_INTEGER],
        ['-9007199254740990-1', Number.MIN_SAFE_INTEGER]
    ]) assert.equal(A.symbol(r, 'evaluateMathExpression')(expression), expected, expression);
});

test('calculator retains precedence, decimal cleanup and finite extreme results', () => {
    for (const [expression, expected] of [
        ['2^3^2', 512], ['-2^2', -4], ['2^-2', 0.25], ['0.1+0.2', 0.3],
        ['1,5×2', 3], ['(2+3)÷2', 2.5], ['1/100000000000', 1e-11],
        ['10^-320', 1e-320], ['10^308', 1e308],
        ['1000000000000+0.5', 1000000000000.5], ['100000000000.25*2', 200000000000.5],
        ['-1*0', 0], ['50%', 0.5], ['5%', 0.05], ['200*15%', 30],
        ['100+15%', 115], ['100-15%', 85], ['100+2*15%', 100.3],
        ['2(3+4)', 14], ['(2+3)(4+5)', 45], ['(2+3)4', 20],
        ['= 2+2', 4], ['2+2=', 4], ['100 % 3', null],
        ['1/0', null], ['9^9999', null], ['2**3', null], ['2+(', null], ['process.exit()', null]
    ]) {
        const actual = A.symbol(r, 'evaluateMathExpression')(expression);
        assert.equal(actual, expected, expression);
        if (expected === 0) assert.ok(Object.is(actual, 0), 'must normalize -0 to +0');
    }
});

test('application relevance preserves exact, prefix, contains and metadata order', () => {
    const entries = [
        ['Tool Search', '', '', 'tool.desktop'],
        ['Search Tools', '', '', 'search-tools.desktop'],
        ['Search', '', '', 'search.desktop'],
        ['Utility', 'Search documents', '', 'utility.desktop']
    ].map(args => grid._buildAppSearchMetadata(...args));
    assert.deepEqual(Array.from(grid.findAppMatches(entries, 'search', 6), item => item.displayName),
        ['Search', 'Search Tools', 'Tool Search', 'Utility']);
});

test('application matching retains accents, initials, mixed metadata and typo fallback', () => {
    const entries = [
        ['Visual Studio Code', 'Editor de código', 'development', 'code.desktop'],
        ['Calculadora', 'Cálculos científicos', 'math', 'calc.desktop'],
        ['Firefox', 'Navegador web', 'internet', 'firefox.desktop']
    ].map(args => grid._buildAppSearchMetadata(...args));
    for (const [query, name] of [
        ['VSC', 'Visual Studio Code'], ['visual codigo', 'Visual Studio Code'],
        ['calculos', 'Calculadora'], ['firefxo', 'Firefox']
    ]) assert.deepEqual(Array.from(grid.findAppMatches(entries, query, 6), item => item.displayName), [name], query);
    assert.equal(grid.findAppMatches(entries, 'term-without-match', 6).length, 0);
});

test('file relevance retains exact names, stems, accents, separators and all query terms', () => {
    const query = A.symbol(r, 'prepareFileSearchQuery')('relatorio final');
    const exact = A.symbol(r, 'scoreFileName')('Relatório-final.pdf', query);
    const prefix = A.symbol(r, 'scoreFileName')('Relatório-final-2026.pdf', query);
    const contains = A.symbol(r, 'scoreFileName')('Cópia Relatório-final.pdf', query);
    assert.ok(exact > prefix && prefix > contains, 'file ranking must preserve exact > prefix > contains');
    assert.equal(A.symbol(r, 'scoreFileName')('Relatório.pdf', query), null);
    assert.equal(A.symbol(r, 'scoreFileName')('Photo.png', query), null);
});

test('web destination accepts domain labels, ports and existing HTTP HTTPS addresses', () => {
    const panel = new search.SearchResults([], null, null);
    try {
        for (const query of ['example.com', 'www.my-app.com', 'v2.api2.example.com',
            'example.com:8080/path?x=1#top', 'example.com:65535', 'example.xn--p1ai',
            'https://example.com/path?x=1#top', 'http://localhost:8080', 'https://[::1]:8080/a']) {
            panel.search(query);
            assert.equal(panel._webUri, /^https?:\/\//i.test(query) ? query : 'https://' + query, query);
        }
    } finally { panel.destroy(); }
});

test('web queries containing spaces or unsupported schemes keep the encoded search destination', () => {
    const panel = new search.SearchResults([], null, null);
    try {
        for (const query of ['https://example.com/a b', 'https://', 'https://?query',
            'www.-invalid.com', 'example.com:65536', 'example.com:port',
            'find example.com', 'ftp://example.com/a', 'file:///tmp/report', 'javascript:alert(1)']) {
            panel.search(query);
            assert.equal(panel._webUri, 'https://www.google.com/search?q=' + encodeURIComponent(query), query);
        }
    } finally { panel.destroy(); }
});

test('application matching handles compound names, word boundaries and multi-word typos', () => {
    const entries = [
        ['Virtual Box', '', '', 'vbox.desktop'],
        ['Libre Office Writer', '', '', 'lowriter.desktop'],
        ['Tool Art', '', '', 'toolart.desktop'],
        ['GParted', '', '', 'gparted.desktop'],
        ['Visual Studio Code', 'Editor de código', 'development', 'code.desktop']
    ].map(args => grid._buildAppSearchMetadata(...args));
    assert.deepEqual(Array.from(grid.findAppMatches(entries, 'virtualbox', 6), i => i.displayName), ['Virtual Box']);
    assert.deepEqual(Array.from(grid.findAppMatches(entries, 'libreoffice', 6), i => i.displayName), ['Libre Office Writer']);
    assert.deepEqual(Array.from(grid.findAppMatches(entries, 'art', 6), i => i.displayName), ['Tool Art', 'GParted']);
    assert.deepEqual(Array.from(grid.findAppMatches(entries, 'visual stuido', 6), i => i.displayName), ['Visual Studio Code']);
});

test('file extension hints and parent directory context refine local ranking', () => {
    const extQuery = A.symbol(r, 'prepareFileSearchQuery')('.pdf');
    const pdfScore = A.symbol(r, 'scoreFileCandidate')('notes.pdf', extQuery, {});
    const txtScore = A.symbol(r, 'scoreFileCandidate')('pdf-notes.txt', extQuery, {});
    assert.ok(pdfScore > txtScore, 'explicit .pdf search must prioritize actual PDF files');

    const pathQuery = A.symbol(r, 'prepareFileSearchQuery')('downloads fatura');
    assert.equal(A.symbol(r, 'scoreFileName')('Fatura.pdf', pathQuery), null);
    assert.ok(A.symbol(r, 'scoreFileWithParent')('Fatura.pdf', ['downloads'], pathQuery) > 0);
    assert.equal(A.symbol(r, 'scoreFileWithParent')('README.md', ['downloads'], pathQuery), null);
});

test('web destination accepts localhost/IPv4 and keeps local filenames as search queries', () => {
    const panel = new search.SearchResults([], null, null);
    try {
        for (const [query, expected] of [
            ['localhost:3000', 'http://localhost:3000'],
            ['localhost/admin', 'http://localhost/admin'],
            ['127.0.0.1:8080/api', 'http://127.0.0.1:8080/api'],
            ['192.168.1.1', 'http://192.168.1.1'],
            ['999.1.1.1', 'https://www.google.com/search?q=999.1.1.1'],
            ['relatorio.pdf', 'https://www.google.com/search?q=relatorio.pdf'],
            ['config.json', 'https://www.google.com/search?q=config.json'],
            ['readme.md', 'https://www.google.com/search?q=readme.md'],
            ['backup.zip', 'https://www.google.com/search?q=backup.zip']
        ]) {
            panel.search(query);
            assert.equal(panel._webUri, expected, query);
        }
    } finally { panel.destroy(); }
});

test('search value checks leave no callbacks, catalog handlers or reported errors', () => {
    A.symbol(r, 'releaseAppCatalog')();
    assert.equal(r.timers.size, 0);
    assert.equal(r.appSystem._handlers.size, 0);
    assert.deepEqual(r.errors, []);
});

// The session language decides what a lone "1,000" means, as in the
// calculator the result opens.
function withDecimal(separator, callback) {
    const evaluate = A.symbol(r, 'evaluateMathExpression');
    // The runtime lives in its own VM context, with its own Number.
    const { prototype } = evaluate.constructor('return Number')(), { toLocaleString } = prototype;
    prototype.toLocaleString = () => '1' + separator + '5';
    try { callback(evaluate); }
    finally { prototype.toLocaleString = toLocaleString; }
}

test('the calculator reads thousands separators that cannot be decimals in any language', () => {
    for (const separator of ['.', ',']) withDecimal(separator, evaluate => {
        for (const [query, expected] of [
            ['1,234,567+1', 1234568], ['1.234.567+1', 1234568],
            ['1,234.56+1', 1235.56], ['1.234,56+1', 1235.56], ['1,234,567.5*2', 2469135],
            ['1,5*2', 3], ['1.5*2', 3], ['0,125*8', 1], ['0.125*8', 1], [',125*8', 1],
            ['1234,567*1', 1234.567], ['12,50+1', 13.5], ['1,0000*2', 2]
        ]) assert.equal(evaluate(query), expected, `${query} with "${separator}" decimals`);
    });
});

test('a lone group of three digits follows the decimal separator of the language', () => {
    withDecimal('.', evaluate => {
        assert.equal(evaluate('1,000*2'), 2000);
        assert.equal(evaluate('1.000*2'), 2);
        assert.equal(evaluate('12,500+1,250'), 13750);
        assert.equal(evaluate('(1,000)(2)'), 2000);
    });
    withDecimal(',', evaluate => {
        assert.equal(evaluate('1.000*2'), 2000);
        assert.equal(evaluate('1,000*2'), 2);
        assert.equal(evaluate('200*1.000%'), 2000);
    });
});

test('malformed number groups are not a calculation', () => {
    for (const separator of ['.', ',']) withDecimal(separator, evaluate => {
        for (const query of ['1,23,456+1', '1.2.3+1', '1,2,3*2', '1,234.567.890+1', '1.234,567,890.1+1', '1,,000*2', '12.34,567+1'])
            assert.equal(evaluate(query), null, query);
    });
});

console.log(`Search values regressions: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
