#!/usr/bin/env node
'use strict';
// Tests and native tools reach the extension's parts through tests/access.js
// (see the comment there). This check rejects the direct forms that broke on
// refactors: finding the Overview by position or by an internal field, reading
// a class or function from a named module, reading module state with
// vm.runInContext, and naming the objects the Overview owns.
const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');

const root = process.env.CMO_SOURCE_ROOT || path.resolve(__dirname, '..');
const testsDir = path.join(root, 'tests');
let passed = 0;
function test(name, callback) { callback(); passed++; console.log('PASS ' + name); }

// The layer itself and the harness that builds the runtime it reads.
const EXEMPT = new Set(['access.js', 'access-policy.js', 'runtime-harness.js']);

const RULES = [
    { name: 'Overview found by position or internal field',
      pattern: /(overlay_group|switcherGroup)\??\.(children|get_children\(\))(\[\d+\]|\??\.(find|map))[^;\n]*_delegate/,
      fix: 'A.overview(r)' },
    { name: 'member read from a named module',
      pattern: /\.modules\.(?!extension\b)[A-Za-z_$][\w$]*\.[A-Za-z_$]/,
      fix: "A.symbol(r, 'Name'), or A.owner(r, 'Name').Name = ... to replace it" },
    { name: 'destructuring a named module',
      pattern: /}\s*=\s*[\w$.()]*\.modules\.(?!extension\b)\w+/,
      fix: "A.symbol(r, 'Name')" },
    { name: 'module state read with vm.runInContext',
      pattern: /vm\.runInContext\([^)]*\.modules\./,
      fix: "A.state(r, 'binding.expression')" },
    { name: 'Overview-owned object named directly',
      pattern: /\._(backdrop|swipe|scene|keyboard)\b/,
      fix: 'A.backdrop(o), A.swipe(o), A.scene(o), A.keyboard(o)' }
];

function violations(file, text) {
    const found = [];
    text.split('\n').forEach((line, index) => {
        for (const rule of RULES)
            if (rule.pattern.test(line))
                found.push(`${file}:${index + 1}: ${rule.name}; use ${rule.fix}\n    ${line.trim()}`);
    });
    return found;
}

test('tests reach the extension through tests/access.js', () => {
    const found = fs.readdirSync(testsDir)
        .filter(name => name.endsWith('.js') && !EXEMPT.has(name))
        .flatMap(name => violations('tests/' + name, fs.readFileSync(path.join(testsDir, name), 'utf8')));
    assert.deepEqual(found, [], '\n' + found.join('\n'));
});

test('the rules catch each direct form', () => {
    const samples = [
        "const o = r.shell.overlay_group.children[0]._delegate;",
        "const o = global.overlay_group.get_children().map(a => a._delegate).find(d => d?._scene?.signals);",
        "new r.modules.workspace.WindowClone(actor, monitor);",
        "const { WindowPositionFlags } = r.modules.workspace;",
        "vm.runInContext('liveClones.size', r.modules.windowClone);",
        "overview._keyboard._composePending"
    ];
    for (const sample of samples)
        assert.notDeepEqual(violations('sample', sample), [], sample);
    assert.deepEqual(violations('sample', 'r.modules.extension.enable(); A.keyboard(o)._composePending;'), []);
});

test('the native tools find the Overview by its actor name', () => {
    for (const file of ['tools/soak.js', 'scripts/benchmark-native.py']) {
        const text = fs.readFileSync(path.join(root, file), 'utf8');
        assert.match(text, /name\s*===\s*'cmo-overview'/, file);
        assert.doesNotMatch(text, /_delegate\)\.find\(/, file + ' still finds the Overview by a field');
    }
});

test('the Overview root actor keeps the name the tools look for', () => {
    const source = fs.readFileSync(path.join(root, 'src/overview.ts'), 'utf8');
    assert.match(source, /this\._group = new St\.Widget\(\{ name: 'cmo-overview'/);
    const { createRuntime } = require('./runtime-harness');
    const A = require('./access');
    const r = createRuntime();
    r.modules.extension.enable();
    assert.ok(A.overview(r), 'A.overview(r) finds the enabled Overview');
    r.modules.extension.disable();
    assert.equal(A.overview(r), null);
});

console.log(`Access policy: ${passed} passed`);
