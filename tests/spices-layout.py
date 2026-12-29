#!/usr/bin/env python3
"""The rules of cinnamon-spices-extensions' validate-spice, plus what its
review guide rejects: compiled or minified files, scripts and developer files.

Usage: spices-layout.py <path of the UUID directory>
"""
import json
import pathlib
import re
import shutil
import struct
import subprocess
import sys

spice = pathlib.Path(sys.argv[1]).resolve()
uuid = spice.name
files = spice / 'files' / uuid
errors = []


def check(condition, message):
    if not condition:
        errors.append(message)


for name in ('info.json', 'screenshot.png', 'README.md', f'files/{uuid}/metadata.json', f'files/{uuid}/icon.png', f'files/{uuid}/extension.js'):
    check((spice / name).is_file(), 'missing ' + name)
check([path.name for path in (spice / 'files').iterdir()] == [uuid], 'files/ may only contain the UUID directory')
check(not (spice / 'icon.png').exists(), 'icon.png belongs in files/' + uuid)
author = json.loads((spice / 'info.json').read_text()).get('author', '')
check(author and not re.search(r'\s', author), 'info.json needs an author without spaces')
metadata = json.loads((files / 'metadata.json').read_text())
check(metadata.get('uuid') == uuid, 'wrong uuid in metadata.json')
for field in ('uuid', 'name', 'description'):
    check(metadata.get(field), 'metadata.json lacks ' + field)
for field in ('icon', 'dangerous', 'last-edited'):
    check(field not in metadata, 'metadata.json may not have ' + field)
check(json.dumps(metadata, ensure_ascii=False).isascii(), 'metadata.json must be ASCII')
if (files / 'icon.png').is_file():
    width, height = struct.unpack('>II', (files / 'icon.png').read_bytes()[16:24])
    check(width == height, 'icon.png must be square')
allowed = {'.js', '.json', '.css', '.py', '.png', '.po', '.pot'}
for path in files.rglob('*'):
    if path.is_dir():
        continue
    check(path.suffix in allowed or path == files / 'LICENSE', f'{path.relative_to(spice)} does not belong in a spice')
    check((path.suffix in ('.po', '.pot')) == (path.parent == files / 'po'), f'{path.relative_to(spice)} is misplaced')
    if path.suffix in ('.js', '.css') and path.name != 'stylesheet.css':
        longest = max(map(len, path.read_text().splitlines()))
        check(longest < 1200, f'{path.name} looks minified (line of {longest} characters)')
check(len(list((files / 'po').glob('*.pot'))) == 1, 'po/ needs exactly one template')
if shutil.which('msgfmt'):
    for path in sorted((files / 'po').glob('*.po')):
        result = subprocess.run(['msgfmt', '-c', str(path), '-o', '/dev/null'], capture_output=True, text=True)
        check(not result.stderr, f'{path.name}: {result.stderr.strip()}')
if shutil.which('xgettext'):
    for path in (files / 'po').glob('*.pot'):
        result = subprocess.run(['xgettext', str(path), '-o', '-'], capture_output=True, text=True)
        check(not result.stderr, f'{path.name}: {result.stderr.strip()}')
if errors:
    sys.exit('Spices layout: FAIL\n  ' + '\n  '.join(errors))
print(f'Spices layout: PASS ({sum(1 for path in files.rglob("*") if path.is_file())} files)')
