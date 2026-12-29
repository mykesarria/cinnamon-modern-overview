#!/usr/bin/env python3
"""Verify installation rollback for both modules and user gettext catalogs."""
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parent.parent
UUID = 'modern-overview@mykesarria'


class InstallerLocaleRegressions(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='cmo-locale-install-')
        self.addCleanup(self.temporary.cleanup)
        self.task = Path(self.temporary.name)
        self.home = self.task / 'home'
        self.package = self.task / 'package'
        shutil.copytree(ROOT / 'dist' / UUID, self.package)
        shutil.copy2(ROOT / 'runtime/install-runtime.sh', self.package / 'install.sh')
        self.destination = self.home / '.local/share/cinnamon/extensions' / UUID
        self.locales = self.home / '.local/share/locale'
        self.env = dict(os.environ, HOME=str(self.home))
        self.protected = self.home / '.config/cinnamon/spices' / UUID / f'{UUID}.json'
        self.protected.parent.mkdir(parents=True)
        self.protected.write_bytes(b'user preferences remain unchanged')
        for language in ('es', 'pt_BR'):
            path = self.locales / language / 'LC_MESSAGES' / f'{UUID}.mo'
            path.parent.mkdir(parents=True)
            path.write_bytes(('previous ' + language).encode())
        other = self.locales / 'es/LC_MESSAGES/other-extension.mo'
        other.write_bytes(b'unrelated catalog')

    def snapshot(self):
        return {str(path.relative_to(self.locales)): path.read_bytes()
                for path in self.locales.rglob('*') if path.is_file()}

    def fail_with(self, command, body):
        tools = self.task / 'tools'
        tools.mkdir()
        executable = tools / command
        executable.write_text('#!/bin/bash\n' + body + '\n')
        executable.chmod(0o755)
        return dict(self.env, PATH=str(tools) + ':' + os.environ['PATH'])

    def install(self, env):
        return subprocess.run(['bash', str(self.package / 'install.sh')], env=env,
                              capture_output=True, text=True, timeout=10)

    def assert_rollback(self, before, previous):
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(self.protected.read_bytes(), b'user preferences remain unchanged')
        if previous:
            self.assertEqual((self.destination / 'previous.js').read_bytes(), b'previous modules')
            self.assertEqual(list(self.destination.iterdir()), [self.destination / 'previous.js'])
        else:
            self.assertFalse(self.destination.exists())
        parent = self.destination.parent
        self.assertFalse(list(parent.glob(UUID + '.stage.*')))
        self.assertFalse(list(parent.glob(UUID + '.backup.*')))

    def previous_version(self):
        self.destination.mkdir(parents=True)
        (self.destination / 'previous.js').write_bytes(b'previous modules')

    def test_failed_publication_restores_modules_and_existing_and_new_catalogs(self):
        self.previous_version()
        before = self.snapshot()
        env = self.fail_with('mv', '''for value; do
    case "$value" in *.stage.*) exit 7;; esac
done
exec /bin/mv "$@"''')
        result = self.install(env)
        self.assertNotEqual(result.returncode, 0)
        self.assert_rollback(before, True)

    def test_failed_first_install_removes_new_catalogs_without_erasing_other_files(self):
        before = self.snapshot()
        env = self.fail_with('mv', '''for value; do
    case "$value" in *.stage.*) exit 7;; esac
done
exec /bin/mv "$@"''')
        self.assertNotEqual(self.install(env).returncode, 0)
        self.assert_rollback(before, False)

    def test_failure_midway_through_catalogs_rolls_back_earlier_copies(self):
        self.previous_version()
        before = self.snapshot()
        env = self.fail_with('mv', '''for value; do
    case "$value" in */catalog-new.1) exit 7;; esac
done
exec /bin/mv "$@"''')
        self.assertNotEqual(self.install(env).returncode, 0)
        self.assert_rollback(before, True)

    def test_failed_publication_preserves_a_catalog_symlink_and_its_target(self):
        self.previous_version()
        target = self.task / 'external catalog'
        target.write_bytes(b'linked data')
        catalog = self.locales / 'pt_BR/LC_MESSAGES' / f'{UUID}.mo'
        catalog.unlink()
        catalog.symlink_to(target)
        before = self.snapshot()
        env = self.fail_with('mv', '''for value; do
    case "$value" in *.stage.*) exit 7;; esac
done
exec /bin/mv "$@"''')
        self.assertNotEqual(self.install(env).returncode, 0)
        self.assert_rollback(before, True)
        self.assertTrue(catalog.is_symlink())
        self.assertEqual(catalog.readlink(), target)
        self.assertEqual(target.read_bytes(), b'linked data')

    def test_interruption_while_a_temporary_folder_appears_leaves_nothing(self):
        for step, folder in enumerate(('stage', 'backup')):
            with self.subTest(folder=folder):
                body = f'''/bin/$(basename "$0") "$@"; code=$?
case "$*" in *.{folder}.*) kill -TERM 0; sleep 1;; esac
exit $code'''
                shutil.rmtree(self.task / 'tools', ignore_errors=True)
                env = self.fail_with('mktemp', body)
                shutil.copy2(self.task / 'tools/mktemp', self.task / 'tools/mkdir')
                result = subprocess.run(['bash', str(self.package / 'install.sh')], env=env,
                                        capture_output=True, text=True, timeout=10, start_new_session=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual([path.name for path in self.destination.parent.iterdir()],
                                 [UUID + '.install.lock'])

    def test_interruption_cleans_up_only_after_the_running_copy_has_ended(self):
        # A copy waiting for the disk outlives the signal and still writes.
        env = self.fail_with('cp', '''trap '' TERM HUP
for target; do :; done
case "$target" in *.stage.*)
    if [[ ! -e "$HOME/interrupted" ]]; then
        : > "$HOME/interrupted"; kill -s "$SIGNAL" 0; sleep .4
        mkdir -p "$target"; echo late > "$target/late.js"
    fi;;
esac
exec /bin/cp "$@"''')
        for name in ('TERM', 'HUP'):
            with self.subTest(signal=name):
                (self.home / 'interrupted').unlink(missing_ok=True)
                shutil.rmtree(self.destination.parent, ignore_errors=True)
                result = subprocess.run(['bash', str(self.package / 'install.sh')], env=dict(env, SIGNAL=name),
                                        capture_output=True, text=True, timeout=10, start_new_session=True)
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual([path.name for path in self.destination.parent.iterdir()],
                                 [UUID + '.install.lock'])

    def test_interruption_during_the_rollback_does_not_stop_it(self):
        self.previous_version()
        before = self.snapshot()
        env = self.fail_with('mv', '''case "$*" in
    *.stage.*) exit 7;;
    *'/catalog.'*) kill -TERM $PPID; sleep .1;;
esac
exec /bin/mv "$@"''')
        self.assertNotEqual(self.install(env).returncode, 0)
        self.assert_rollback(before, True)


if __name__ == '__main__':
    unittest.main(verbosity=2)
