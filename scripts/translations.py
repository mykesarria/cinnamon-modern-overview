#!/usr/bin/env python3
"""Extract/check singular gettext catalogs and compile standard GNU MO files.

Uses only the Python standard library. Translators edit ordinary PO files;
unsupported plural/context entries fail explicitly rather than being discarded.
GNU msgfmt can also compile these catalogs. Runtime lookup is native gettext.
"""
import argparse
import ast
import gettext
import io
import json
import pathlib
import re
import struct

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOMAIN = 'modern-overview@mykesarria'


def messages():
    result = {}
    patterns = [
        r'''_\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*\)''',
        r'''\.translate\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')\s*\)''',
    ]
    for path in sorted((ROOT / 'src').glob('*.ts')):
        source = path.read_text()
        for pattern in patterns:
            for match in re.finditer(pattern, source):
                message = ast.literal_eval(match[1])
                location = f'{path.relative_to(ROOT)}:{source[:match.start()].count(chr(10)) + 1}'
                locations = result.setdefault(message, [])
                if location not in locations:
                    locations.append(location)
    metadata = json.loads((ROOT / 'assets/metadata.json').read_text())
    for key in ['name', 'description']:
        result.setdefault(metadata[key], []).append('assets/metadata.json')
    schema_path = ROOT / 'assets/settings-schema.json'
    if schema_path.exists():
        schema = json.loads(schema_path.read_text())
        for value in schema.values():
            if isinstance(value, dict):
                for field in ('description', 'tooltip'):
                    if isinstance(value.get(field), str):
                        result.setdefault(value[field], []).append('assets/settings-schema.json')
            if isinstance(value, dict) and value.get('type') == 'layout':
                for item in value.values():
                    if isinstance(item, dict) and isinstance(item.get('title'), str):
                        result.setdefault(item['title'], []).append('assets/settings-schema.json')
    return result


def read_po(path):
    entries = {}
    current = {}; field = None; fuzzy = False

    def finish():
        if not current:
            return
        if 'msgid' not in current or 'msgstr' not in current:
            raise ValueError(f'{path}: incomplete PO entry')
        key = current['msgid']
        if key in entries:
            raise ValueError(f'{path}: duplicate msgid: {key}')
        entries[key] = '' if fuzzy else current['msgstr']

    for line in path.read_text().splitlines() + ['']:
        line = line.strip()
        if not line:
            finish(); current = {}; field = None; fuzzy = False
        elif line.startswith('#'):
            fuzzy = fuzzy or line.startswith('#,') and 'fuzzy' in line
        elif line.startswith(('msgid_plural', 'msgctxt', 'msgstr[')):
            raise ValueError(f'{path}: plural/context entries require extending the compiler')
        elif line.startswith(('msgid ', 'msgstr ')):
            field, value = line.split(' ', 1)
            current[field] = ast.literal_eval(value)
        elif line.startswith('"') and field:
            current[field] += ast.literal_eval(line)
        else:
            raise ValueError(f'{path}: invalid PO line: {line}')
    return entries


def compile_mo(entries):
    pairs = sorted((key.encode(), value.encode()) for key, value in entries.items() if value)
    count = len(pairs); start = 28 + count * 16
    originals = b''; translated = b''; index1 = []; index2 = []
    for key, value in pairs:
        index1.append((len(key), len(originals))); originals += key + b'\0'
        index2.append((len(value), len(translated))); translated += value + b'\0'
    header = struct.pack('<7I', 0x950412de, 0, count, 28, 28 + count * 8, 0, 0)
    table1 = b''.join(struct.pack('<2I', length, start + offset) for length, offset in index1)
    table2 = b''.join(struct.pack('<2I', length, start + len(originals) + offset) for length, offset in index2)
    return header + table1 + table2 + originals + translated


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--update-pot', action='store_true')
    parser.add_argument('--output', type=pathlib.Path)
    args = parser.parse_args()
    inventory = messages(); po = ROOT / 'po'; po.mkdir(exist_ok=True)
    if args.update_pot:
        lines = ['msgid ""', 'msgstr ""', '"Content-Type: text/plain; charset=UTF-8\\n"', '']
        for key in sorted(inventory):
            lines += ['#: ' + ' '.join(inventory[key]), 'msgid ' + json.dumps(key, ensure_ascii=False), 'msgstr ""', '']
        (po / (DOMAIN + '.pot')).write_text('\n'.join(lines))
    template = read_po(po / (DOMAIN + '.pot'))
    assert set(template) - {''} == set(inventory), 'Translation template is stale; run --update-pot'
    catalogs = list(po.glob('*.po'))
    assert catalogs, 'No translation catalogs'
    for path in catalogs:
        entries = read_po(path)
        assert set(entries) - {''} == set(inventory), f'{path}: missing/obsolete messages'
        for key, value in entries.items():
            if key and value:
                assert re.findall(r'%[sd]', key) == re.findall(r'%[sd]', value), f'{path}: placeholders differ: {key}'
        data = compile_mo(entries)
        native = gettext.GNUTranslations(io.BytesIO(data))
        for key, value in entries.items():
            if key and value:
                assert native.gettext(key) == value
        if args.output:
            target = args.output / path.stem / 'LC_MESSAGES' / (DOMAIN + '.mo')
            target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes(data)
    print(f'Gettext catalogs: PASS ({len(catalogs)} languages; {len(inventory)} messages)')


if __name__ == '__main__':
    main()
