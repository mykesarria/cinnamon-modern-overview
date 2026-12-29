# Panel/settings gettext coverage — alpha38

`0.20.0-alpha38-panel-i18n1` closes the remaining localization gap introduced by the alpha37 panel appearance work. The integrated panel shortcut, its tooltip, its right-click menu and every visible panel-launcher setting now belong to the Modern Overview gettext domain (`modern-overview@lhosty`).

The panel runtime uses the same `_ = constants.translate` helper as the rest of the Overview. **Applications** and **Configure...** are therefore looked up in the extension catalog first. Cinnamon's global gettext domain remains only a defensive fallback in `constants.translate`; the panel shortcut no longer depends on a global Cinnamon translation being present.

The translation inventory also treats every `description` in `settings-schema.json` as a required message. The panel settings currently covered are **Panel shortcut**, **Show Applications button on the panel**, **Use a custom icon and size**, **Icon** and **Icon size**. `Configure...` was added to every project catalog. The European Portuguese panel-button string was also aligned with the existing `Applications -> Aplicações` vocabulary.

Six catalogs are packaged: `pt_BR`, `pt`, `es`, `fr`, `de` and `ar`. Validation loads the generated GNU MO files and checks the panel/settings vocabulary in every language. The panel runtime regression separately injects conflicting Cinnamon-global translations and verifies that the tooltip and right-click action still use the Modern Overview domain.

The extractor now recognizes both the standard `_('...')` form and direct `.translate('...')` literals. This is a publication guard against future user-visible panel strings being added without entering the POT/catalog set. No runtime polling, layout work, panel DND behavior, Overview behavior or new dependency is introduced by this localization pass.
