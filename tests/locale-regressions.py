#!/usr/bin/env python3
"""Validate packaged gettext files and panel/settings localization coverage."""
import gettext
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(os.environ.get('CMO_RUNTIME_ROOT', pathlib.Path(__file__).resolve().parent.parent / 'dist/modern-overview@mykesarria'))
LOCALES = {'pt_BR': 'pt_BR.UTF-8', 'pt': 'pt_PT.UTF-8', 'es': 'es_ES.UTF-8',
           'fr': 'fr_FR.UTF-8', 'de': 'de_DE.UTF-8', 'ar': 'ar_EG.UTF-8'}
KEYS = [
    'Applications', 'Files', 'Window %d',
    'Panel shortcut', 'Show Applications button on the panel',
    'Use a custom icon and size', 'Icon', 'Icon size', 'Configure...',
    'Diagnostics', 'Enable debug logging'
]
EXPECTED = {
    'pt_BR': ['Aplicativos', 'Arquivos', 'Janela %d', 'Atalho no painel',
              'Mostrar bot\u00e3o de Aplicativos no painel', 'Usar \u00edcone e tamanho personalizados',
              '\u00cdcone', 'Tamanho do \u00edcone', 'Configurar...'],
    'pt': ['Aplica\u00e7\u00f5es', 'Ficheiros', 'Janela %d', 'Atalho no painel',
           'Mostrar bot\u00e3o de Aplica\u00e7\u00f5es no painel', 'Usar \u00edcone e tamanho personalizados',
           '\u00cdcone', 'Tamanho do \u00edcone', 'Configurar...'],
    'es': ['Aplicaciones', 'Archivos', 'Ventana %d', 'Acceso directo en el panel',
           'Mostrar el bot\u00f3n Aplicaciones en el panel', 'Usar un icono y tama\u00f1o personalizados',
           'Icono', 'Tama\u00f1o del icono', 'Configurar...'],
    'fr': ['Applications', 'Fichiers', 'Fen\u00eatre %d', 'Raccourci du panneau',
           'Afficher le bouton Applications dans le panneau', 'Utiliser une ic\u00f4ne et une taille personnalis\u00e9es',
           'Ic\u00f4ne', 'Taille de l\u2019ic\u00f4ne', 'Configurer...'],
    'de': ['Anwendungen', 'Dateien', 'Fenster %d', 'Panel-Verkn\u00fcpfung',
           'Anwendungsschaltfl\u00e4che im Panel anzeigen', 'Benutzerdefiniertes Symbol und benutzerdefinierte Gr\u00f6\u00dfe verwenden',
           'Symbol', 'Symbolgr\u00f6\u00dfe', 'Konfigurieren...'],
    'ar': ['\u0627\u0644\u062a\u0637\u0628\u064a\u0642\u0627\u062a', '\u0627\u0644\u0645\u0644\u0641\u0627\u062a', '\u0646\u0627\u0641\u0630\u0629 %d', '\u0627\u062e\u062a\u0635\u0627\u0631 \u0627\u0644\u0644\u0648\u062d\u0629',
           '\u0625\u0638\u0647\u0627\u0631 \u0632\u0631 \u0627\u0644\u062a\u0637\u0628\u064a\u0642\u0627\u062a \u0639\u0644\u0649 \u0627\u0644\u0644\u0648\u062d\u0629', '\u0627\u0633\u062a\u062e\u062f\u0627\u0645 \u0631\u0645\u0632 \u0648\u062d\u062c\u0645 \u0645\u062e\u0635\u0635\u064a\u0646',
           '\u0627\u0644\u0631\u0645\u0632', '\u062d\u062c\u0645 \u0627\u0644\u0631\u0645\u0632', '\u0625\u0639\u062f\u0627\u062f...']
}

for language, values in {
    'pt_BR': ['Diagnóstico', 'Ativar registros de depuração'],
    'pt': ['Diagnóstico', 'Ativar registos de depuração'],
    'es': ['Diagnóstico', 'Activar registros de depuración'],
    'fr': ['Diagnostic', 'Activer les journaux de débogage'],
    'de': ['Diagnose', 'Debug-Protokollierung aktivieren'],
    'ar': ['التشخيص', 'تفعيل سجلات التصحيح']
}.items():
    EXPECTED[language].extend(values)

KEYS.append('Run with dedicated GPU')
for language, translated in {'pt_BR': 'Executar com GPU dedicada', 'pt': 'Executar com GPU dedicada', 'es': 'Ejecutar con GPU dedicada', 'fr': 'Exécuter avec le GPU dédié', 'de': 'Mit dedizierter GPU ausführen', 'ar': 'التشغيل باستخدام وحدة معالجة الرسومات المخصصة'}.items():
    EXPECTED[language].append(translated)

schema = json.loads((ROOT / 'settings-schema.json').read_text())
setting_messages = [value[field] for value in schema.values() for field in ('description', 'tooltip')
                    if isinstance(value, dict) and isinstance(value.get(field), str)]
layout = next(iter(schema.values()))
assert layout['type'] == 'layout'
layout_keys = [key for page in layout['pages'] for section in layout[page]['sections']
               for key in layout[section]['keys']]
visible_keys = {key for key, item in schema.items()
                if item['type'] not in ('layout', 'header', 'generic')}
assert len(layout_keys) == len(set(layout_keys)) and set(layout_keys) == visible_keys
setting_messages.extend(item['title'] for item in layout.values()
                        if isinstance(item, dict) and isinstance(item.get('title'), str))
for required in ['Panel shortcut', 'Show Applications button on the panel',
                 'Use a custom icon and size', 'Icon', 'Icon size']:
    assert required in setting_messages, required

if '--native' in sys.argv:
    native_engine = shutil.which('cjs') or shutil.which('gjs')
    assert native_engine, 'Native gettext test needs cjs/gjs'
    # LANGUAGE chooses the catalog. gettext also needs a valid non-C locale;
    # do not require all six system locales to be generated on the test host.
    available = subprocess.check_output(['locale', '-a'], text=True).splitlines()
    native_locale = next((name for name in available
                          if name.lower().endswith(('utf8', 'utf-8'))
                          and not name.lower().startswith('c.')), None)
    assert native_locale, 'Native gettext test needs one installed non-C UTF-8 locale'

for language, locale_name in LOCALES.items():
    with (ROOT / 'locale' / language / 'LC_MESSAGES/modern-overview@mykesarria.mo').open('rb') as stream:
        catalog = gettext.GNUTranslations(stream)
    actual = [catalog.gettext(key) for key in KEYS]
    assert actual == EXPECTED[language], (language, actual)
    for message in setting_messages:
        translated = catalog.gettext(message)
        assert translated and translated != message, (language, message, translated)
    assert catalog.gettext('Configure...') == EXPECTED[language][KEYS.index('Configure...')]

if '--native' in sys.argv:
    fixture = pathlib.Path(__file__).with_name('gettext-native.js')
    with tempfile.TemporaryDirectory(prefix='cmo-spices-gettext-') as temporary:
        spice_home = pathlib.Path(temporary)
        spice_root = spice_home / '.local/share/cinnamon/extensions/modern-overview@mykesarria'
        spice_root.mkdir(parents=True)
        shutil.copytree(ROOT / 'locale', spice_home / '.local/share/locale')
        for language, expected in EXPECTED.items():
            for installed in (ROOT, spice_root):
                result = subprocess.check_output([native_engine, str(fixture), str(ROOT), str(installed), temporary],
                    env={**os.environ, 'LANGUAGE': language, 'LC_ALL': native_locale}, text=True)
                assert json.loads(result) == expected, (language, installed, result)
print('Packaged gettext catalogs: PASS (6 languages; settings + panel launcher' +
      ('; native lookup for bundled and Spices locations' if '--native' in sys.argv else '') + ')')
