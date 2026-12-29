#!/usr/bin/env node
'use strict';
const assert = require('assert/strict');
const A = require('./access');
const { createRuntime } = require('./runtime-harness');
let passed = 0, failed = 0;
function test(name, check) {
    try { check(); passed++; console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + ': ' + error.stack); }
}
function labels(actor) {
    return [actor.text || '', ...actor.get_children().map(labels)].join(' ');
}
function setup(recent = [], files = []) {
    const r = createRuntime(), requests = [], launched = [];
    let enumerations = 0, finishes = 0, icons = 0, modifiedReads = 0;
    r.main.overview.hide = () => {};
    const originalUri = r.imports.gi.Gio.File.new_for_uri;
    const originalPath = r.imports.gi.Gio.File.new_for_path;
    r.imports.gi.Gio.app_info_launch_default_for_uri = uri => launched.push(uri);
    r.imports.gi.Cinnamon.DocSystem.get_default = () => ({ get_all: () => recent.map(item => ({
        get_uri: () => item.uri || 'file:///test-home/' + item.name,
        get_display_name: () => item.name,
        get_modified() { modifiedReads++; return 1; },
        get_gicon() { icons++; return null; }
    })) });
    r.imports.gi.Gio.File.new_for_uri = uri => {
        const file = originalUri(uri), item = recent.find(entry =>
            (entry.uri || 'file:///test-home/' + entry.name) === uri);
        file.query_exists = () => { throw Error('synchronous existence check'); };
        file.query_info_async = (attributes, flags, priority, token, callback) => {
            assert.equal(attributes, 'standard::type');
            assert.equal(flags, 0);
            assert.equal(priority, r.imports.gi.GLib.PRIORITY_LOW);
            if (item.startError) throw Error('query could not start');
            requests.push({uri, token});
            r.io.push(() => callback(file, {token}));
        };
        file.query_info_finish = result => {
            finishes++;
            if (item.missing || item.finishError ||
                result.token.is_cancelled() && !item.ignoreCancellation) throw Error('unavailable');
            return {get_file_type: () => item.directory ? r.imports.gi.Gio.FileType.DIRECTORY : 0};
        };
        return file;
    };
    r.imports.gi.Gio.File.new_for_path = value => {
        const file = originalPath(value);
        file.enumerate_children_finish = () => {
            enumerations++;
            let read = false;
            return {
                has_pending: () => false,
                next_files_async(_count, _priority, _token, callback) { r.io.push(() => callback(this, {})); },
                next_files_finish() {
                    if (read) return [];
                    read = true;
                    return files.map(name => ({get_name: () => name, get_display_name: () => name,
                        get_is_hidden: () => false, get_file_type: () => 0, get_attribute_uint64: () => 1}));
                },
                close_async(_priority, _token, callback) { r.io.push(() => callback(this, {})); },
                close_finish: () => true
            };
        };
        return file;
    };
    const p = new (A.symbol(r, 'SearchResults'))([{
        ...A.symbol(r, '_buildAppSearchMetadata')('Other', '', '', 'other.desktop'), app: {}
    }]);
    p._getPriorityFileSearchRoots = () => ['/test-home'];
    const drain = () => {
        let remaining = 1000;
        while (r.io.length) { assert.ok(remaining-- > 0); r.io.shift()(); }
    };
    return Object.assign(r, {p, requests, launched, drain,
        query(value = 'report') { p.search(value); r.advance(150); },
        finish() {
            p.destroy(); drain(); r.advance(1000);
            assert.equal(r.timers.size, 0);
            assert.deepEqual(r.errors, []);
        },
        getEnumerations: () => enumerations, getFinishes: () => finishes, getIcons: () => icons,
        getModifiedReads: () => modifiedReads});
}

test('five deleted recent files cannot suppress a valid filesystem result', () => {
    const r = setup(Array.from({length: 5}, (_, index) => ({name: 'report-deleted' + index, missing: true})),
        ['report-existing.txt']);
    r.query();
    assert.equal(r.p._fileSearchPending, true);
    assert.equal(r.getEnumerations(), 0);
    assert.equal(r.requests.length, 5);
    r.drain();
    assert.equal(r.getEnumerations(), 1);
    assert.match(labels(r.p._resultButtons[0]), /report-existing.txt/);
    assert.doesNotMatch(labels(r.p._content), /report-deleted/);
    r.p.activateSelected();
    assert.deepEqual(r.launched, ['file:///test-home/report-existing.txt']);
    assert.equal(r.getIcons(), 0, 'unavailable recent entries must not allocate icons');
    r.finish();
});

test('only validated recent paths count toward the traversal shortcut', () => {
    const r = setup(Array.from({length: 5}, (_, index) => ({name: 'report' + index, missing: index >= 3})));
    r.query(); r.drain();
    assert.equal(r.getEnumerations(), 1, 'three valid entries do not satisfy a five-result quota');
    assert.equal(r.p._resultButtons.length, 4);
    r.finish();
});

test('five existing recent files avoid unnecessary filesystem traversal', () => {
    const r = setup(Array.from({length: 5}, (_, index) => ({name: 'report' + index})));
    r.query();
    assert.equal(r.p._sections.has('Files'), false, 'unvalidated candidates cannot be shown');
    r.drain();
    assert.equal(r.getEnumerations(), 0);
    assert.equal(r.p._fileSearchPending, false);
    assert.equal(r.p._resultButtons.length, 6);
    assert.equal(r.getFinishes(), 5);
    r.finish();
});

test('nonmatching recent metadata never starts file I/O', () => {
    const r = setup([{name: 'unrelated.txt'}, {name: 'report-remote', uri: 'https://example.org/report'}]);
    r.query(); r.drain();
    assert.equal(r.requests.length, 0);
    assert.equal(r.getIcons(), 0);
    assert.equal(r.getModifiedReads(), 0, 'nonmatches must skip native modification metadata');
    assert.equal(r.getEnumerations(), 1);
    r.finish();
});

test('recent modification metadata is read only for matching local results', () => {
    const r = setup([{name: 'unrelated.txt'}, {name: 'report-first.txt'},
        {name: 'report-remote', uri: 'https://example.org/report'}, {name: 'report-second.txt'}]);
    r.query(); r.drain();
    assert.equal(r.getModifiedReads(), 2);
    assert.equal(r.requests.length, 2);
    const rendered = labels(r.p._content);
    assert.ok(rendered.indexOf('report-first.txt') < rendered.indexOf('report-second.txt'));
    r.finish();
});

test('a validated recent directory retains its native folder type', () => {
    const r = setup([{name: 'report-folder', directory: true}]);
    r.query(); r.drain();
    const row = r.p._resultButtons[0];
    assert.equal(row.get_first_child().get_first_child().get_first_child().icon_name, 'folder-symbolic');
    r.finish();
});

test('replacing a query rejects successful callbacks from its cancelled predecessor', () => {
    const r = setup([{name: 'report-old', ignoreCancellation: true}]);
    r.query();
    const oldToken = r.requests[0].token;
    r.p.queueSearch('notes');
    assert.equal(oldToken.is_cancelled(), true);
    r.advance(100); r.drain();
    assert.equal(r.p._lastQuery, 'notes');
    assert.equal(r.p._sections.has('Files'), false);
    assert.equal(r.getFinishes(), 1, 'stale callbacks must still finish their Gio result');
    assert.deepEqual(r.launched, []);
    r.finish();
});

test('destroying search cancels recent validation and permits late Gio completion', () => {
    const r = setup([{name: 'report-old', ignoreCancellation: true}]);
    r.query();
    r.p.destroy();
    assert.equal(r.requests[0].token.is_cancelled(), true);
    r.drain();
    assert.equal(r.getFinishes(), 1);
    assert.equal(r.getIcons(), 0);
    assert.deepEqual(r.launched, []);
    r.finish();
});

test('the search deadline clears pending Enter without visiting the Web if recent validation stalls', () => {
    const r = setup([{name: 'report-stalled', ignoreCancellation: true}]);
    r.query();
    r.p.activateSelected();
    assert.deepEqual(r.launched, []);
    r.advance(420);
    assert.equal(r.p._pendingActivation, false);
    assert.deepEqual(r.launched, []);
    assert.equal(r.requests[0].token.is_cancelled(), true);
    r.drain();
    assert.equal(r.p._sections.has('Files'), false);
    assert.deepEqual(r.launched, []);
    r.finish();
});

test('a stalled recent lookup leaves time for traversal to find a local result', () => {
    const r = setup([{name: 'report-stalled', ignoreCancellation: true}], ['report-local.txt']);
    r.query();
    r.p.activateSelected();
    const completeRecent = r.io.shift();
    r.advance(100);
    r.drain();
    assert.equal(r.getEnumerations(), 1);
    assert.equal(r.p._fileSearchPending, true);
    r.advance(320);
    assert.deepEqual(r.launched, ['file:///test-home/report-local.txt']);
    assert.equal(r.requests[0].token.is_cancelled(), true);
    completeRecent();
    assert.equal(r.getEnumerations(), 1);
    assert.equal(r.launched.length, 1);
    r.finish();
});

test('recent results completing after traversal starts are ranked and deduplicated', () => {
    const r = setup([{name: 'report-recent.txt'}], ['report-recent.txt', 'report-local.txt']);
    r.query();
    const completeRecent = r.io.shift();
    r.advance(100);
    r.drain();
    assert.equal(r.getEnumerations(), 1);
    assert.equal(r.p._fileSearchPending, true);
    completeRecent();
    assert.equal(r.p._fileSearchPending, false);
    assert.equal(r.p._resultButtons.length, 3);
    assert.match(labels(r.p._resultButtons[0]), /report-recent.txt/);
    assert.match(labels(r.p._resultButtons[1]), /report-local.txt/);
    r.finish();
});

test('late validation cannot cancel a newer query deadline or pending Enter', () => {
    const r = setup([{name: 'report-old', ignoreCancellation: true}]);
    r.query();
    r.p.search('notes'); r.advance(150);
    const deadline = r.p._fileSearchDeadlineId;
    r.p.activateSelected();
    const lateRecent = r.io.shift(); lateRecent();
    assert.equal(r.p._fileSearchDeadlineId, deadline);
    assert.equal(r.p._pendingActivation, true);
    assert.equal(r.p._fileSearchPending, true);
    r.drain();
    assert.deepEqual(r.launched, []);
    r.finish();
});

test('errors starting or finishing recent validation do not abort traversal', () => {
    const r = setup([{name: 'report-start', startError: true}, {name: 'report-finish', finishError: true}],
        ['report-existing.txt']);
    r.query(); r.drain();
    assert.equal(r.p._fileSearchPending, false);
    assert.equal(r.getEnumerations(), 1);
    assert.match(labels(r.p._resultButtons[0]), /report-existing/);
    r.finish();
});

test('duplicate recent URIs are validated once and do not consume extra result slots', () => {
    const r = setup([{name: 'report.txt'}, {name: 'report.txt'}]);
    r.query(); r.drain();
    assert.equal(r.requests.length, 1);
    assert.equal(r.p._resultButtons.length, 2);
    assert.equal(r.getEnumerations(), 1);
    r.finish();
});

test('short queries keep their three-result shortcut after asynchronous validation', () => {
    const r = setup([{name: 'report1'}, {name: 'report2'}, {name: 'report3'}]);
    r.query('re'); r.drain();
    assert.equal(r.getEnumerations(), 0);
    assert.equal(r.p._resultButtons.length, 4);
    r.finish();
});

test('125 matching recent items keep at most eight native validations in flight', () => {
    const r = setup(Array.from({length: 125}, (_, index) => ({name: 'report' + index})));
    r.query();
    assert.equal(r.requests.length, 8);
    assert.equal(r.p._recentScanIdleId, 0, 'a saturated provider must wait for I/O');
    r.advance(0);
    assert.equal(r.requests.length, 8, 'idle callbacks must not poll a saturated provider');
    while (r.io.length || r.p._recentScanIdleId) {
        if (r.io.length) r.io.shift()();
        r.advance(0);
        assert.ok(r.requests.length - r.getFinishes() <= 8);
    }
    assert.equal(r.requests.length, 125);
    assert.equal(r.getEnumerations(), 0);
    assert.equal(r.p._fileSearchPending, false);
    assert.equal(r.p._resultButtons.length, 6);
    r.finish();
});

test('cancelling a saturated provider does not resume it or clear a newer scan idle', () => {
    const r = setup(Array.from({length: 125}, (_, index) => ({name: 'report' + index, ignoreCancellation: true})));
    r.query();
    assert.equal(r.requests.length, 8);
    r.p.search('notes');
    r.p._startFileSearch('notes', r.p._fileSearchGeneration);
    const marker = r.p._recentScanIdleId;
    assert.ok(marker, 'nonmatching metadata in the new query must yield its own scan');
    r.drain();
    assert.equal(r.p._recentScanIdleId, marker, 'stale completion must preserve the newer owner');
    assert.equal(r.requests.length, 8);
    assert.equal(r.getIcons(), 0);
    assert.equal(r.p._sections.has('Files'), false);
    r.finish();
});

test('recent completion with five matches stops remaining directory traversal after head start', () => {
    const r = setup([
        {name: 'report1'}, {name: 'report2'}, {name: 'report3'}, {name: 'report4'}, {name: 'report5'}
    ], ['report-extra.txt']);
    r.query();
    const pendingRecent = r.io.splice(0, 5);
    r.advance(45);
    assert.equal(r.p._fileSearchPending, true);
    assert.equal(r.p._fileTraversalStartId, 0);
    pendingRecent.forEach(cb => cb());
    assert.equal(r.p._fileSearchPending, false);
    assert.equal(r.p._resultButtons.length, 6);
    r.drain();
    assert.equal(r.p._resultButtons.length, 6);
    r.finish();
});

test('filesystem traversal skips ignored heavy build and cache directories', () => {
    const r = setup([], []);
    const originalPath = r.imports.gi.Gio.File.new_for_path;
    const visited = [];
    r.imports.gi.Gio.File.new_for_path = value => {
        const file = originalPath(value);
        const makeEnumerator = entries => ({
            has_pending: () => false,
            next_files_async(_count, _priority, _token, callback) { r.io.push(() => callback(this, {})); },
            next_files_finish() {
                const batch = entries.splice(0, entries.length);
                return batch;
            },
            close_async(_priority, _token, callback) { r.io.push(() => callback(this, {})); },
            close_finish: () => true
        });
        file.enumerate_children_async = (_a, _f, _p, _t, callback) => {
            visited.push(file.get_path());
            r.io.push(() => callback(file, {}));
        };
        file.enumerate_children_finish = () => makeEnumerator(
            file.get_path() === '/test-home'
                ? [
                    {get_name: () => 'node_modules', get_display_name: () => 'node_modules', get_is_hidden: () => false, get_file_type: () => r.imports.gi.Gio.FileType.DIRECTORY, get_attribute_uint64: () => 1},
                    {get_name: () => 'docs', get_display_name: () => 'docs', get_is_hidden: () => false, get_file_type: () => r.imports.gi.Gio.FileType.DIRECTORY, get_attribute_uint64: () => 1}
                ]
                : []
        );
        file.get_child = name => r.imports.gi.Gio.File.new_for_path(file.get_path() + '/' + name);
        return file;
    };
    r.query('report');
    r.drain();
    assert.deepEqual(visited, ['/test-home', '/test-home/docs']);
    r.finish();
});

test('recent file search matches parent directory context without full-tree enumeration', () => {
    const r = setup([{
        name: 'Fatura-Luz.pdf',
        uri: 'file:///test-home/Downloads/Fatura-Luz.pdf'
    }], []);
    r.query('downloads fatura');
    r.drain();
    assert.match(labels(r.p._resultButtons[0]), /Fatura-Luz\.pdf/);
    r.finish();
});

test('files appear progressively: early best match, then the list completes in place', () => {
    const r = setup([{name: 'report1.txt'}], ['report-existing.txt']);
    r.p.search('report'); r.advance(150);
    for (let guard = 0; r.requests.length === 0 && guard < 20; guard++) r.advance(1);
    assert.equal(r.requests.length, 1);
    r.io.shift()();  // the recent entry is valid; traversal keeps going
    r.advance(130);
    assert.equal(r.p._fileSearchPending, true, 'the scan is still running');
    const rows = r.p._sections.get('Files')?.rows.get_children() ?? [];
    assert.equal(rows.length, 1, 'the best file so far is already shown');
    assert.match(labels(rows[0]), /report1.txt/);
    const early = rows[0];
    r.drain(); r.advance(500); r.drain();
    assert.equal(r.p._fileSearchPending, false);
    const final = r.p._sections.get('Files').rows.get_children();
    assert.equal(final.length, 2);
    assert.ok(final.includes(early), 'the early row is kept, not rebuilt');
    assert.equal(r.p._resultButtons.filter(button => button._overviewFilePath).length, 2);
    assert.equal(new Set(r.p._resultButtons).size, r.p._resultButtons.length, 'no duplicate buttons');
    r.finish();
});

test('an explicitly selected early file stays selected when the list completes', () => {
    const r = setup([{name: 'report1.txt'}], ['report-existing.txt']);
    r.p.search('report'); r.advance(150);
    for (let guard = 0; r.requests.length === 0 && guard < 20; guard++) r.advance(1);
    r.io.shift()(); r.advance(130);
    const early = r.p._sections.get('Files').rows.get_children()[0];
    r.p._selectResult(early, true);
    r.drain(); r.advance(500); r.drain();
    assert.equal(r.p._selectedResult, early);
    r.p.activateSelected();
    assert.deepEqual(r.launched, ['file:///test-home/report1.txt']);
    r.finish();
});

console.log(`Search asynchronous regressions: ${failed ? 'FAIL' : 'PASS'} (${passed} passed, ${failed} failed; simulated Gio scheduling)`);
if (failed) process.exitCode = 1;
