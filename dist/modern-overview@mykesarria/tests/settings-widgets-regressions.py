"""Check native settings validation without opening GTK or changing preferences."""
import importlib.util
import json
import os
from pathlib import Path
import sys
from types import SimpleNamespace

ROOT = Path(os.environ.get('CMO_RUNTIME_ROOT', Path(__file__).resolve().parents[1] / 'dist/modern-overview@mykesarria'))
sys.path.insert(0, '/usr/share/cinnamon/cinnamon-settings')
sys.path.insert(0, '/usr/share/cinnamon/cinnamon-settings/bin')
# Initialize the same module environment as Cinnamon's settings editor.
spec = importlib.util.spec_from_file_location('xlet_settings', '/usr/share/cinnamon/cinnamon-settings/xlet-settings.py')
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)
spec = importlib.util.spec_from_file_location('cmo_widgets', ROOT / 'settingsWidgets.py')
widgets = importlib.util.module_from_spec(spec)
spec.loader.exec_module(widgets)
schema = json.loads((ROOT / 'settings-schema.json').read_text())
invalid = [None, 0, 1, '', 'false', [], [1], {}, {'value': True}, float('nan'), float('inf')]
switches = [key for key, properties in schema.items() if properties.get('widget') == 'ScrollableSwitch']
assert 'overview-live-previews' in switches
assert schema['overview-live-previews']['dependency'] == 'overview-lightweight'
assert schema['overview-live-previews']['default'] is True
for key in switches:
    values = {key: {'value': None}}
    control = SimpleNamespace(key=key, settings=SimpleNamespace(
        settings=values, get_property=lambda name, field: schema[name][field]))
    for value in [False, True] + invalid:
        values[key]['value'] = value
        expected = value if type(value) is bool else schema[key]['default']
        assert widgets.ScrollableSwitch.map_get(control, value) is expected, (key, value)
        assert values[key]['value'] is expected, (key, value)

properties = schema['panel-launcher-icon']
assert properties['widget'] == 'ValidatedIconChooser'
control = SimpleNamespace(settings=SimpleNamespace(get_property=lambda key, field: properties[field]),
                          key='panel-launcher-icon')
for value in [None, False, True, 0, 1, [], [1], {}, {'value': True}, float('nan'), float('inf'), '', '  ']:
    assert widgets.ValidatedIconChooser.map_get(control, value) == properties['default'], value
for value in ['view-app-grid-symbolic', 'false', '/tmp/an icon.svg']:
    assert widgets.ValidatedIconChooser.map_get(control, value) == value
for value in [None, 0, [], '']:
    control.get_value = lambda: value
    control.map_get = lambda candidate: widgets.ValidatedIconChooser.map_get(control, candidate)
    assert widgets.ValidatedIconChooser.map_set(control, properties['default']) is value
    assert widgets.ValidatedIconChooser.map_set(control, 'folder-symbolic') == 'folder-symbolic'

# GTK writes the number when the value changes: one that starts at 0 stayed blank.
class BlankSpin:
    text = ''
    def get_value(self): return 0.0
    def set_value(self, value): self.text = '%g' % value
native_init = widgets.JSONSettingsSpinButton.__init__
widgets.JSONSettingsSpinButton.__init__ = lambda self, *args: setattr(self, 'content_widget', BlankSpin())
try:
    spin = widgets.InclusiveSpinButton.__new__(widgets.InclusiveSpinButton)
    spin.__init__({}, 'overview-opening-delay', None)
    assert spin.content_widget.text == '0', 'the delay shows its 0'
finally:
    widgets.JSONSettingsSpinButton.__init__ = native_init

for key, properties in schema.items():
    if properties.get('widget') != 'InclusiveSpinButton':
        continue
    settings = SimpleNamespace(get_property=lambda key, field, p=properties: p[field])
    control = SimpleNamespace(settings=settings, key=key)
    for value, expected in [(properties['min'], properties['min']), (properties['max'], properties['max']),
                            (properties['min'] - 1, properties['min']), (properties['max'] + 1, properties['max']),
                            (None, properties['default']), ('invalid', properties['default']),
                            (float('nan'), properties['default']), (float('inf'), properties['default']),
                            (True, properties['default'])]:
        assert widgets.InclusiveSpinButton.map_get(control, value) == expected, (key, value)

    # Loaded/imported values must not schedule a write, including a pending user edit.
    source_value = properties['max'] + 1
    control.content_widget = SimpleNamespace(get_value=lambda: properties['max'])
    control.get_value = lambda: source_value
    control.map_get = lambda value: widgets.InclusiveSpinButton.map_get(control, value)
    timer = control.timer = widgets.GLib.timeout_add(0, lambda: False)
    widgets.InclusiveSpinButton.apply_later(control)
    assert control.timer is None, key
    assert widgets.GLib.MainContext.default().find_source_by_id(timer) is None, key
    widgets.InclusiveSpinButton.apply_later(control)
    # An import can keep the displayed number unchanged while a timer is pending.
    widgets.InclusiveSpinButton.set_value(control, properties['max'])

layout = schema['settings-layout']
appearance = layout['panel-appearance-section']
assert appearance['dependency'] == 'show-panel-apps-launcher'
assert set(appearance['keys']) == {'panel-launcher-custom-icon', 'panel-launcher-icon', 'panel-launcher-icon-size'}
for key in ['panel-launcher-icon', 'panel-launcher-icon-size']:
    assert schema[key]['dependency'] == 'panel-launcher-custom-icon'
print('PASS native settings boolean/icon validation, inclusive numeric bounds and read-only display updates')
