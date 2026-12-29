#!/usr/bin/env python3
"""Check public CJS bindings in the source and emitted runtime; never rewrite JS."""
import json
import pathlib
import re
import sys

root = pathlib.Path(__file__).resolve().parent.parent
runtime = pathlib.Path(sys.argv[1])
inventory = {}
for path in sorted((root / 'src').glob('*.ts')):
    source = path.read_text()
    contract = source.split('export type Module =', 1)[1]
    names = re.findall(r'\btypeof\s+(\w+)', contract)
    assert names, f'{path}: missing public contract'
    generated = (runtime / (path.stem + '.js')).read_text()
    members = {}
    for name in names:
        pattern = r'^var\s+' + re.escape(name) + r'\s*='
        source_pattern = r'^var\s+' + re.escape(name) + r'\s*(?::[^=\n]+)?='
        assert re.search(source_pattern, source, re.M), f'{path}: public {name} must use an explicit var binding'
        assert re.search(pattern, generated, re.M), f'{path}: emitted public binding missing: {name}'
        members[name] = 'function' if re.search(pattern + r'\s*(?:function|class)\b', generated, re.M) else 'value'
    inventory[path.stem] = members
(runtime / 'module-exports.json').write_text(json.dumps(inventory, indent=2) + '\n')
print(f'Explicit public CJS bindings: PASS ({len(inventory)} modules)')
