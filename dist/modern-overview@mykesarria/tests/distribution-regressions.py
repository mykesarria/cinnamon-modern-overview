#!/usr/bin/env python3
"""Exercise distribution scripts only in temporary homes and source trees."""
import os
import re
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import time
import unittest
import zipfile


ROOT = Path(__file__).resolve().parent.parent
UUID = 'modern-overview@mykesarria'


class DistributionRegressions(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='cmo-distribution-')
        self.addCleanup(self.temporary.cleanup)
        self.task = Path(self.temporary.name)
        self.home = self.task / 'home'
        self.home.mkdir()
        self.package = self.task / 'package'
        shutil.copytree(ROOT / 'dist' / UUID, self.package)
        for source, target in [('install-runtime.sh', 'install.sh'),
                               ('uninstall-runtime.sh', 'uninstall.sh')]:
            shutil.copy2(ROOT / 'runtime' / source, self.package / target)
        # Stub the settings and D-Bus boundary so tests never access the user's session.
        isolated_python = self.task / 'python'
        (isolated_python / 'gi').mkdir(parents=True)
        (isolated_python / 'gi/__init__.py').touch()
        (isolated_python / 'gi/repository.py').write_text('''import os
from types import SimpleNamespace

class Settings:
    new = staticmethod(lambda _: Settings())
    def get_strv(self, key):
        if key == 'enabled-extensions':
            return os.environ.get('CMO_TEST_ENABLED', '').split()
        return []

class Bus:
    def call_sync(self, name, path, iface, method, parameters, reply, flags, timeout, cancel):
        assert (name, path, iface, method, parameters, reply, flags, timeout) == (
            'org.Cinnamon', '/org/Cinnamon', 'org.Cinnamon', 'GetRunningXletUUIDs',
            ('extension',), '(as)', 1, 2000)
        return SimpleNamespace(unpack=lambda: (os.environ.get('CMO_TEST_RUNNING', '').split(),))

schema_source = SimpleNamespace(lookup=lambda *_: object())
Gio = SimpleNamespace(SettingsSchemaSource=SimpleNamespace(get_default=lambda: schema_source),
                      Settings=Settings, BusType=SimpleNamespace(SESSION=1),
                      bus_get_sync=lambda *_: Bus(),
                      DBusCallFlags=SimpleNamespace(NO_AUTO_START=1))
GLib = SimpleNamespace(Variant=lambda _, value: value,
                       VariantType=SimpleNamespace(new=lambda signature: signature))
''')
        self.env = dict(os.environ, HOME=str(self.home), PYTHONPATH=str(isolated_python),
                        PYTHONDONTWRITEBYTECODE='1', PYTHONNOUSERSITE='1',
                        DBUS_SESSION_BUS_ADDRESS='cmo-distribution-fixture',
                        GSETTINGS_BACKEND='memory')
        # The user's own cache folder must never be reached from here.
        self.env.pop('XDG_CACHE_HOME', None)
        self.destination = self.home / '.local/share/cinnamon/extensions' / UUID

    def run_script(self, name):
        result = subprocess.run(['bash', str(self.package / name)], env=self.env,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_update_and_uninstall_preserve_preferences_and_other_payload(self):
        protected = [self.home / '.config/cinnamon/spices' / UUID / f'{UUID}.json',
                     self.home / '.cinnamon/configs' / UUID / f'{UUID}.json',
                     self.home / '.local/share/cinnamon/extensions/other-extension/keep.js',
                     self.home / '.local/share/locale/pt_BR/LC_MESSAGES/other-extension.mo']
        for path in protected:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b'preserved user data')
        self.destination.mkdir(parents=True)
        (self.destination / 'old-module.js').write_text('// old version\n')
        self.run_script('install.sh')
        self.assertFalse((self.destination / 'old-module.js').exists())
        self.assertTrue((self.destination / 'extension.js').is_file())
        for name in ('tests', 'install.sh', 'uninstall.sh', 'README.md', '__pycache__'):
            self.assertFalse((self.destination / name).exists(), name)
        for path in protected:
            self.assertEqual(path.read_bytes(), b'preserved user data')
        self.run_script('uninstall.sh')
        self.assertFalse(self.destination.exists())
        for path in protected:
            self.assertEqual(path.read_bytes(), b'preserved user data')

    def test_uninstall_deletes_the_application_history_and_nothing_else_in_the_cache(self):
        for location in ('.cache', 'other cache'):
            with self.subTest(cache=location):
                cache = self.home / location
                if location != '.cache':
                    self.env['XDG_CACHE_HOME'] = str(cache)
                history = cache / UUID / 'app-usage.json'
                other = cache / 'other-program/keep'
                for path in (history, other):
                    path.parent.mkdir(parents=True)
                    path.write_text('x')
                self.run_script('install.sh')
                self.assertTrue(history.is_file())
                self.run_script('uninstall.sh')
                self.assertFalse(history.parent.exists())
                self.assertTrue(other.is_file())
                # A file that the extension did not write stays, with its folder.
                foreign = history.parent / 'notes.txt'
                history.parent.mkdir()
                foreign.write_text('mine')
                history.write_text('x')
                self.run_script('uninstall.sh')
                self.assertFalse(history.exists())
                self.assertEqual(foreign.read_text(), 'mine')

    def test_uninstall_leaves_files_when_configured_or_still_running(self):
        self.run_script('install.sh')
        catalog = self.home / '.local/share/locale/pt_BR/LC_MESSAGES' / (UUID + '.mo')
        for key, value in [('CMO_TEST_ENABLED', '!' + UUID), ('CMO_TEST_RUNNING', UUID)]:
            with self.subTest(state=key):
                result = subprocess.run(['bash', str(self.package / 'uninstall.sh')],
                                        env=dict(self.env, **{key: value}),
                                        capture_output=True, text=True, timeout=10)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('Disable Modern Overview', result.stderr)
                self.assertTrue((self.destination / 'extension.js').is_file())
                self.assertTrue(catalog.is_file())

    def test_uninstall_waits_for_install_then_removes_published_version(self):
        tools = self.task / 'tools'
        tools.mkdir()
        ready, release = self.task / 'ready', self.task / 'release'
        move = tools / 'mv'
        move.write_text('''#!/bin/bash
for value; do
    case "$value" in *.stage.*)
        touch "$CMO_DISTRIBUTION_READY"
        while [[ ! -f "$CMO_DISTRIBUTION_RELEASE" ]]; do sleep 0.01; done;;
    esac
done
exec /bin/mv "$@"
''')
        move.chmod(0o755)
        env = dict(self.env, PATH=str(tools) + ':' + os.environ['PATH'],
                   CMO_DISTRIBUTION_READY=str(ready), CMO_DISTRIBUTION_RELEASE=str(release))
        install = subprocess.Popen(['bash', str(self.package / 'install.sh')], env=env,
                                   stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        uninstall = None
        try:
            deadline = time.monotonic() + 5
            while not ready.exists():
                self.assertIsNone(install.poll(), 'installer exited before publication barrier')
                self.assertLess(time.monotonic(), deadline, 'installer did not reach publication barrier')
                time.sleep(0.01)
            uninstall = subprocess.Popen(['bash', str(self.package / 'uninstall.sh')], env=env,
                                         stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            with self.assertRaises(subprocess.TimeoutExpired, msg='uninstall bypassed the destination lock'):
                uninstall.wait(timeout=0.15)
        finally:
            release.touch()
            for process in (install, uninstall):
                if process:
                    _, errors = process.communicate(timeout=10)
                    self.assertEqual(process.returncode, 0, errors)
        self.assertFalse(self.destination.exists(), 'installation reappeared after uninstall')

    def test_translations_use_one_word_for_the_overview(self):
        # Half of the messages once said "Overview" and the others the translated word.
        for path in sorted((ROOT / 'po').glob('*.po')):
            text = path.read_text(encoding='utf-8').replace('"\n"', '')
            for message in re.findall(r'^msgstr(?:\[\d\])? "(.*)"$', text, re.M):
                if 'Project-Id-Version' not in message:
                    self.assertNotIn('Overview', message, path.name)

    def test_archives_allow_only_source_and_generated_runtime_files(self):
        project = self.task / 'source tree'
        (project / 'scripts').mkdir(parents=True)
        (project / 'assets').mkdir()
        shutil.copy2(ROOT / 'scripts/package.sh', project / 'scripts/package.sh')
        shutil.copy2(ROOT / 'assets/metadata.json', project / 'assets/metadata.json')
        for name in ('.gitignore', 'ARCHITECTURE.md', 'CHANGELOG.md', 'LICENSE', 'PERFORMANCE.md', 'README.md',
                     'TESTING.md', 'package.json', 'package-lock.json', 'tsconfig.json',
                     'install.sh', 'uninstall.sh', 'validate-extension.sh'):
            shutil.copy2(ROOT / name, project / name)
        kept = ('assets/shadows/title.png', 'assets/spices/README.md', 'tools/soak.js', 'docs/history/MOTION-FIX.md')
        for name in kept:
            (project / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / name, project / name)
        # Validate assembly here; full project validation has its own gate.
        validate = project / 'scripts/validate.sh'
        validate.write_text('#!/bin/bash\nexit 0\n')
        validate.chmod(0o755)
        runtime = project / 'dist' / UUID
        shutil.copytree(self.package, runtime)
        for root, entries in [(project, ('local/benchmarks/windows.json', '.aws/credentials', 'old.tar.xz',
                                        'modern-overview-diagnostics-test.txt', 'docs/old.zip')),
                              (runtime, ('__pycache__/stale.pyc', 'orphan.pyc', 'nested/orphan.pyo',
                                         'tests/private/capture.json', 'tests/old.zip'))]:
            for entry in entries:
                scratch = root / entry
                scratch.parent.mkdir(parents=True, exist_ok=True)
                scratch.write_bytes(b'private development data')
        (runtime / 'unsafe-link.js').symlink_to(project / 'local/benchmarks/windows.json')
        result = subprocess.run(['bash', str(project / 'scripts/package.sh')], env=self.env,
                                capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)
        archives = list((project / 'releases').glob('*.zip')) + list((project / 'releases').glob('*.tar.gz'))
        self.assertEqual(len(archives), 4)
        for archive in archives:
            with self.subTest(archive=archive.name):
                if archive.suffix == '.zip':
                    with zipfile.ZipFile(archive) as stream:
                        names = stream.namelist()
                else:
                    with tarfile.open(archive) as stream:
                        names = stream.getnames()
                self.assertTrue(any(name.endswith('/extension.js') for name in names))
                self.assertTrue(any(name.count('/') == 1 and name.endswith('/LICENSE') for name in names))
                self.assertTrue(any(name.endswith('/locale/pt_BR/LC_MESSAGES/' + UUID + '.mo') for name in names))
                if '-source.' in archive.name:
                    # The source archive must build and validate by itself.
                    for path in kept:
                        self.assertTrue(any(name.endswith('/' + path) for name in names), path)
                self.assertFalse(any({'__pycache__', 'local', 'benchmarks', '.aws', 'private'} & set(Path(name).parts) or
                                     name.endswith(('.pyc', '.pyo', '.zip', '.tar.xz', 'unsafe-link.js',
                                                    'modern-overview-diagnostics-test.txt')) for name in names))
        # What people download has to install as it is.
        for archive in archives:
            with self.subTest(install=archive.name):
                opened = self.task / ('opened-' + archive.name)
                shutil.unpack_archive(archive, opened)
                shutil.rmtree(self.destination, ignore_errors=True)
                result = subprocess.run(['bash', str(next(opened.iterdir()) / 'install.sh')], env=self.env,
                                        capture_output=True, text=True, timeout=30)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(sorted(path.name for path in (self.destination / 'shadows').iterdir()),
                                 sorted(path.name for path in (ROOT / 'assets/shadows').iterdir()))


if __name__ == '__main__':
    unittest.main(verbosity=2)
