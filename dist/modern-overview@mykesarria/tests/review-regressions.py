#!/usr/bin/env python3
"""Reproduce the review's native-resource, measurement and install failures."""
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parent.parent
RUNTIME = ROOT / 'dist/modern-overview@mykesarria'

spec = importlib.util.spec_from_file_location('native_benchmark', ROOT / 'scripts/benchmark-native.py')
benchmark = importlib.util.module_from_spec(spec)
spec.loader.exec_module(benchmark)
frames = [{'t_ms': 16.667, 'dt_ms': 16.667}, {'t_ms': 216.667, 'dt_ms': 200}]
summary = benchmark.summarize_frames_only('motion', 0, 300, frames, 60)
assert summary['paint_intervals'] == 2 and summary['paint_interval_max_ms'] == 200
assert summary['paint_intervals_over_2x_budget'] == 1
samples = [dict(t_ms=t, **{key: 0 for key in (
    'cpu_user_s', 'cpu_system_s', 'rss_kb', 'pss_kb', 'private_kb',
    'read_bytes', 'write_bytes', 'rchar', 'wchar', 'minor_faults', 'major_faults')})
    for t in (0, 300)]
assert benchmark.summarize_phase('motion', 0, 300, samples, frames, 60)['paint_intervals_over_2x_budget'] == 1
print('PASS benchmark retains intervals above 100 ms')

work = json.loads(subprocess.check_output(['node', str(ROOT / 'tests/performance-benchmark.js')], text=True))
# Rendering after the debounce restyles the rows. Rows themselves come from the
# pool prepared after the opening, so a later burst creates no actors at all.
for kind in ('typing', 'burst'):
    assert work[kind]['styles'] > 0, (kind, work[kind])
assert work['burst']['created'] == 0, ('burst reuses pooled rows', work['burst'])
print('PASS search benchmark includes result rendering after debounce')

with tempfile.TemporaryDirectory(prefix='cmo-review-') as temp:
    temp = Path(temp)
    package, installed = temp / 'package', temp / 'installed'
    shutil.copytree(RUNTIME, package)
    installer = package / 'install.sh'
    script = installer.read_text().replace(
        'DEST="$HOME/.local/share/cinnamon/extensions/$UUID"', f'DEST="{installed}"'
    ).replace('target="$HOME/.local/share/locale/$relative"', f'target="{temp}/locale/$relative"')
    installer.write_text(script)
    installed.mkdir()
    sentinel = installed / 'previous-version'
    sentinel.write_text('working')
    metadata = package / 'metadata.json'
    original_metadata = metadata.read_bytes()
    metadata.unlink()
    result = subprocess.run(['bash', str(installer)], capture_output=True, text=True)
    assert result.returncode != 0 and sentinel.read_text() == 'working'
    assert sorted(p.name for p in installed.iterdir()) == ['previous-version']
    metadata.write_bytes(original_metadata)
    # A complete package can still fail during copying or final publication.
    for command, stub in (
        ('cp', 'exit 1'),
        ('mv', 'for value; do case "$value" in *.stage.*) exit 1;; esac; done\nexec /bin/mv "$@"'),
    ):
        tools = temp / command
        tools.mkdir()
        executable = tools / command
        executable.write_text('#!/bin/bash\n' + stub + '\n')
        executable.chmod(0o755)
        env = dict(os.environ, PATH=str(tools) + ':' + os.environ['PATH'])
        result = subprocess.run(['bash', str(installer)], env=env, capture_output=True, text=True)
        assert result.returncode != 0 and sentinel.read_text() == 'working', result.stderr
        assert not list(temp.glob('installed.stage.*'))
        assert not list(temp.glob('installed.backup.*'))
    subprocess.run(['bash', str(installer)], check=True, capture_output=True)
    assert (installed / 'extension.js').is_file() and not sentinel.exists()
    print('PASS failed installation preserves previous version; successful update replaces it')

    packages = [temp / 'package-A', temp / 'package-B']
    for name, destination in zip(('A', 'B'), packages):
        shutil.copytree(package, destination)
        (destination / 'edition.js').write_text('// ' + name + '\n')
    blocker = temp / 'concurrent-tools'
    blocker.mkdir()
    ready, release = temp / 'first-ready', temp / 'release-first'
    (blocker / 'mv').write_text('''#!/bin/bash
for value; do
    case "$value" in *.stage.*)
        if mkdir "$CMO_INSTALL_TEST_READY" 2>/dev/null; then
            while [[ ! -f "$CMO_INSTALL_TEST_RELEASE" ]]; do sleep 0.01; done
        fi;;
    esac
done
exec /bin/mv "$@"
''')
    (blocker / 'mv').chmod(0o755)
    env = dict(os.environ, PATH=str(blocker) + ':' + os.environ['PATH'],
               CMO_INSTALL_TEST_READY=str(ready), CMO_INSTALL_TEST_RELEASE=str(release))
    first = subprocess.Popen(['bash', str(packages[0] / 'install.sh')], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    second = None
    try:
        deadline = time.monotonic() + 5
        while not ready.exists():
            assert first.poll() is None and time.monotonic() < deadline, 'first publication did not reach barrier'
            time.sleep(0.01)
        second = subprocess.Popen(['bash', str(packages[1] / 'install.sh')], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            second.wait(timeout=0.15)
            raise AssertionError('second installation bypassed the destination lock')
        except subprocess.TimeoutExpired:
            pass
    finally:
        release.touch()
        for process in (first, second):
            if process:
                stdout, stderr = process.communicate(timeout=10)
                assert process.returncode == 0, stderr.decode()
    assert (installed / 'edition.js').read_text() == '// B\n'
    assert not list(installed.rglob('*.stage.*'))
    assert not list(temp.glob('installed.stage.*')) and not list(temp.glob('installed.backup.*'))
    print('PASS concurrent installations serialize and publish one complete root package')

    diagnostic_home, diagnostic_tools = temp / 'diagnostic-home', temp / 'diagnostic-tools'
    diagnostic_home.mkdir(); diagnostic_tools.mkdir()
    messages = ['[CMO] expected-debug', 'Modern Overview: actor cleanup failed',
                'AppGrid catalog failed', 'SearchResults calculator launch failed',
                'Overview app context menu failed to open']
    (diagnostic_home / '.xsession-errors').write_text('\n'.join(messages + ['unrelated daemon message about Overview']) + '\n')
    rotated_stack = 'at shell callback (modern-overview@mykesarria/overviewBridge.js:123)'
    (diagnostic_home / '.xsession-errors.old').write_text(rotated_stack + '\nunrelated daemon message\n')
    for name in ('gsettings', 'cinnamon', 'muffin', 'dpkg-query', 'lspci', 'xrandr'):
        tool = diagnostic_tools / name
        tool.write_text('#!/bin/sh\nexit 0\n'); tool.chmod(0o755)
    journal = diagnostic_tools / 'journalctl'
    journal.write_text('#!/bin/sh\nprintf "%s\\n" "Modern Overview: asynchronous enable failed from journal"\n')
    journal.chmod(0o755)
    diagnostic = temp / 'diagnose.sh'
    diagnostic.write_text((ROOT / 'runtime/diagnose-runtime.sh').read_text().replace('$HOME', '${CMO_DIAGNOSTIC_HOME}'))
    report = temp / 'diagnostic.txt'
    subprocess.run(['bash', str(diagnostic), str(report)], check=True, capture_output=True,
                   env=dict(os.environ, CMO_DIAGNOSTIC_HOME=str(diagnostic_home),
                            PATH=str(diagnostic_tools) + ':' + os.environ['PATH']))
    content = report.read_text()
    assert all(message in content for message in messages)
    assert '~/.xsession-errors.old Overview tail' in content and rotated_stack in content
    assert 'Modern Overview: asynchronous enable failed from journal' in content
    assert 'unrelated daemon message' not in content
    assert 'session log lines are copied verbatim' in content
    assert report.stat().st_mode & 0o777 == 0o600
    print('PASS diagnostic retains runtime warnings/errors and keeps its report private by default')

    native = shutil.which('cjs') or shutil.which('gjs')
    if native:
        directory = temp / 'files'
        directory.mkdir()
        for i in range(48):
            (directory / str(i)).touch()
        source = (RUNTIME / 'searchResults.js').read_text()
        # Execute the emitted methods, rather than copying their implementation.
        close_method = source[source.index('_closeEnumerator(enumerator) {'):source.index('_getPriorityFileSearchRoots() {')]
        cancel_method = source[source.index('_cancelFileSearch() {'):source.index('_isCurrentFileSearch(generation, cancellable) {')]
        probe = temp / 'enumerator.js'
        probe.write_text('''const {Gio, GLib} = imports.gi;
const Lifecycle = {removeSource() {}};
const loop = new GLib.MainLoop(null, false);
const enumerator = Gio.File.new_for_path(PATH).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
const token = new Gio.Cancellable();
class Probe {
constructor() {
this._closingFileEnumerators = new WeakSet();
this._activeFileEnumerator = enumerator;
this._fileSearchCancellable = token;
this._fileSearchGeneration = 0;
}
CLOSE_METHOD
CANCEL_METHOD
}
const panel = new Probe();
let closeCalls = 0;
const close = enumerator.close_async;
enumerator.close_async = function(priority, cancellable, callback) {
closeCalls++;
return close.call(this, priority, cancellable, (source, result) => {
callback(source, result);
if (!source.is_closed() || closeCalls !== 1) throw Error('enumerator was not closed exactly once');
loop.quit();
});
};
enumerator.next_files_async(10, GLib.PRIORITY_LOW, token, (source, result) => {
try { source.next_files_finish(result); } catch (error) {}
panel._closeEnumerator(source);
});
if (!enumerator.has_pending()) throw Error('probe must cancel an in-flight read');
panel._cancelFileSearch();
if (closeCalls !== 0) throw Error('attempted close during pending read');
loop.run();
if (!enumerator.is_closed() || !token.is_cancelled()) throw Error('cancelled read left enumerator open');
print('PASS native Gio closes enumerator after cancelled read');
'''.replace('PATH', json.dumps(str(directory))).replace('CLOSE_METHOD', close_method).replace('CANCEL_METHOD', cancel_method))
        result = subprocess.run([native, str(probe)], capture_output=True, text=True, timeout=10, check=True)
        print(result.stdout.strip())
    else:
        print('SKIP native enumerator regression: cjs/gjs unavailable')
