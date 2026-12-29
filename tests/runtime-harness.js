'use strict';
const assert = require('assert/strict');

const fs = require('fs');
const path = require('path');
const vm = require('vm');

class Emitter {
    constructor() { this._handlers = new Map(); this._nextHandler = 1; }
    connect(name, callback) {
        const id = this._nextHandler++;
        this._handlers.set(id, { name, callback });
        return id;
    }
    disconnect(id) { this._handlers.delete(id); }
    disconnectAll() { this._handlers.clear(); }
    emit(name, ...args) {
        let result;
        for (const { name: signal, callback } of [...this._handlers.values()])
            if (signal === name) result = callback(this, ...args);
        return result;
    }
}

function createRuntime(options = {}) {
    const root = options.root || process.env.CMO_RUNTIME_ROOT || path.resolve(__dirname, '..', 'dist', 'modern-overview@mykesarria');
    const stylesheet = fs.readFileSync(path.join(root, 'stylesheet.css'), 'utf8');
    let now = 0, nextTimer = 1, modalCount = 0;
    const stats = { created: 0, destroyed: 0, styles: 0, eases: 0 };
    // Opt-in: every live actor with the stack that created it (soak leak reports).
    const liveActors = options.trackActors ? new Map() : null;
    const unredirectStats = { disable: 0, enable: 0 };
    const extensionSettingValues = Object.assign({
        'show-panel-apps-launcher': false,
        'debug-logging': false,
        'overview-animations': true,
        'overview-opening-time': 260,
        'overview-closing-time': 240,
        'overview-empty-opening-time': 260,
        'overview-empty-closing-time': 210,
        'overview-opening-delay': 0,
        'overview-privacy': false,
        'overview-blur-level': 4,
        'panel-launcher-custom-icon': false,
        'panel-launcher-icon': 'view-app-grid-symbolic',
        'panel-launcher-icon-size': 32,
        'panel-launcher-panel-id': 0,
        'panel-launcher-zone': 'left',
        'panel-launcher-order': -1
    }, options.extensionSettings || {});
    const extensionSettingsInstances = [];
    const timers = new Map(), io = [], errors = [], spawnCalls = [];
    const schedule = (ms, callback) => {
        const id = nextTimer++;
        timers.set(id, { at: now + ms, callback });
        return id;
    };
    const idlePriorities = [];
    const laterPriorities = [];
    const mainloop = {
        timeout_add: schedule,
        idle_add: (callback, priority) => {
            idlePriorities.push(priority);
            return schedule(0, callback);
        },
        source_remove: id => timers.delete(id)
    };
    function advance(ms) {
        const target = now + ms;
        for (let runs = 0; ; runs++) {
            const next = [...timers].filter(([, timer]) => timer.at <= target)
                .sort((a, b) => a[1].at - b[1].at)[0];
            if (!next) break;
            if (runs > 2000) throw new Error('Runaway main-loop callback');
            const [id, timer] = next;
            now = timer.at;
            timers.delete(id);
            if (timer.callback() === true) timers.set(id, { at: now + 32, callback: timer.callback });
        }
        now = target;
    }

    class Actor extends Emitter {
        constructor(props = {}) {
            super();
            stats.created++;
            liveActors?.set(this, new Error().stack.split('\n').slice(2, 9).join('\n'));
            this.pseudoClasses = new Set();
            Object.assign(this, { x: 0, y: 0, width: 100, height: 30, opacity: 255,
                scale_x: 1, scale_y: 1, translation_x: 0, translation_y: 0,
                visible: true, mapped: true,
                can_focus: true, children: [], parent: null, destroyed: false, transitions: [] }, props);
            if (props.child) this.add_actor(props.child);
            if (props.label) this.add_actor(new Label({ text: props.label }));
        }
        alive() { if (this.destroyed) throw new Error('Actor accessed after destruction'); }
        ensure_style() { this.styleEnsured = (this.styleEnsured || 0) + 1; }
        get_accessible() { return this._accessible ||= { name: '', role: null, set_name(name) { this.name = name; }, set_role(role) { this.role = role; } }; }
        show() { this.alive(); this.visible = true; }
        hide() { this.alive(); this.visible = false; }
        add_actor(actor) {
            this.alive(); actor.alive();
            actor.parent?.remove_actor(actor);
            this.children.push(actor); actor.parent = this;
        }
        add_constraint(constraint) { this.alive(); (this.constraints ||= []).push(constraint); }
        // Recorded, and copied once as SYNC_CREATE does; later changes are not followed.
        bind_property(source, target, property) {
            (this.boundProperties ||= []).push({ source, target, property });
            target[property.replace('-', '_')] = this[source.replace('-', '_')];
        }
        add_effect(effect) { this.alive(); (this.effects ||= []).push(effect); }
        remove_effect(effect) { this.alive(); this.effects = (this.effects || []).filter(item => item !== effect); }
        add(actor, params) { this.add_actor(actor); this.child_set(actor, params); }
        child_set(actor, params) { actor.childParams = {...actor.childParams, ...params}; }
        remove_actor(actor) { this.children = this.children.filter(child => child !== actor); actor.parent = null; }
        set_child(actor) { this.destroy_all_children(); this.add_actor(actor); }
        get_children() { return this.children.slice(); }
        get_n_children() { return this.children.length; }
        get_first_child() { return this.children[0] || null; }
        get_next_sibling() { return this.parent?.children[this.parent.children.indexOf(this) + 1] || null; }
        get_parent() { return this.parent; }
        get_stage() { return this.parent ? stage : null; }
        event(event, capture) {
            return this.emit(capture ? 'captured-event' : 'key-press-event', event);
        }
        contains(actor) { return actor === this || this.children.some(child => child.contains(actor)); }
        set_position(x, y) { this.alive(); this.x = x; this.y = y; }
        set_size(width, height) { this.alive(); this.width = width; this.height = height; }
        set_offscreen_redirect(mode) { this.alive(); this.offscreen_redirect = mode; }
        get_position() { return [this.x, this.y]; }
        get_size() { return [this.width, this.height]; }
        get_height() { return this.height; }
        get_transformed_position() { return [this.x, this.y]; }
        // Positions in this harness are stage positions (see above).
        transform_stage_point(x, y) { return [true, x, y]; }
        get_transformed_size() { return [this.width * this.scale_x, this.height * this.scale_y]; }
        get_preferred_width() { return [this.width, this.width]; }
        get_preferred_size() { return [this.width, this.height, this.width, this.height]; }
        get_preferred_height() { const height = this.height < 0 ? 30 * (options.fontScale || 1) : this.height; return [height, height]; }
        set_width(width) { this.width = width; }
        set_x_align(align) { this.x_align = align; }
        set_height(height) { this.height = height; }
        get style() { return this._style || ''; }
        set style(value) { this._style = value; this.emit('notify::style'); }
        set_style(style) { this.alive(); stats.styles++; this.style = style; }
        get_style() { return this.style; }
        set_scale(x, y) { this.alive(); this.scale_x = x; this.scale_y = y; }
        set_clip(...args) { this.clip = args; } set_pivot_point() {} queue_redraw() {}
        set_child_below_sibling(actor, sibling) {
            this.alive(); actor.alive();
            if (actor.parent !== this || actor === sibling || (sibling && sibling.parent !== this))
                throw new Error('Invalid Clutter sibling reorder');
            this.children.splice(this.children.indexOf(actor), 1);
            this.children.splice(sibling ? this.children.indexOf(sibling) : 0, 0, actor);
        }
        set_child_above_sibling(actor, sibling) {
            this.alive(); actor.alive();
            if (actor.parent !== this || actor === sibling || (sibling && sibling.parent !== this))
                throw new Error('Invalid Clutter sibling reorder');
            this.children.splice(this.children.indexOf(actor), 1);
            this.children.splice(sibling ? this.children.indexOf(sibling) + 1 : this.children.length, 0, actor);
        }
        raise_top() {
            if (!this.parent) return;
            const siblings = this.parent.children;
            siblings.splice(siblings.indexOf(this), 1); siblings.push(this);
        }
        raise() {}
        lower_bottom() {
            if (!this.parent) return;
            const siblings = this.parent.children;
            siblings.splice(siblings.indexOf(this), 1); siblings.unshift(this);
        }
        insert_child_below(actor, sibling) {
            if (actor.parent || (sibling && sibling.parent !== this))
                throw new Error('Clutter insert_child_below requires an unparented child');
            this.add_actor(actor);
            this.children.splice(this.children.indexOf(actor), 1);
            this.children.splice(sibling ? this.children.indexOf(sibling) : 0, 0, actor);
        }
        insert_child_at_index(actor, index) {
            if (actor.parent) actor.parent.remove_actor(actor);
            const position = Math.max(0, Math.min(Math.floor(index), this.children.length));
            this.children.splice(position, 0, actor); actor.parent = this;
        }
        set_child_at_index(actor, index) {
            if (actor.parent !== this) throw new Error('Actor is not a child');
            this.children.splice(this.children.indexOf(actor), 1);
            const position = Math.max(0, Math.min(Math.floor(index), this.children.length));
            this.children.splice(position, 0, actor);
        }
        set_style_class_name(value) { this.style_class = value; }
        add_style_class_name(value) { this.style_class = [...new Set(((this.style_class || '') + ' ' + value).trim().split(/\s+/))].join(' '); }
        remove_style_class_name(value) { this.style_class = (this.style_class || '').split(/\s+/).filter(item => item !== value).join(' '); }
        has_style_class_name(value) { return (this.style_class || '').split(/\s+/).includes(value); }
        set_vertical(value) { this.vertical = !!value; }
        set_important(value) { this.important = !!value; }
        set_x_expand(value) { this.x_expand = !!value; }
        change_style_pseudo_class(value, enabled) { if (enabled) this.add_style_pseudo_class(value); else this.remove_style_pseudo_class(value); }
        add_style_pseudo_class(value) { this.pseudoClasses.add(value); }
        remove_style_pseudo_class(value) { this.pseudoClasses.delete(value); }
        has_style_pseudo_class(value) { return this.pseudoClasses.has(value); }
        // St.Widget marks the key-focus holder with :focus (and restyles its subtree).
        vfunc_key_focus_in() { this.add_style_pseudo_class('focus'); }
        vfunc_key_focus_out() { this.remove_style_pseudo_class('focus'); }
        set_can_focus(value) { this.can_focus = value; }
        grab_key_focus() { this.alive(); stage.set_key_focus(this); }
        navigate_focus() { this.grab_key_focus(); return true; }
        queue_relayout() { this.alive(); }
        get_theme_node() {
            let css = '';
            for (const name of (this.style_class || '').split(/\s+/)) {
                const match = stylesheet.match(new RegExp('\\.' + name + '\\s*\\{([^}]+)\\}'));
                if (match) css += match[1];
            }
            css += this.style || '';
            const length = value => parseFloat(value || '0') * shell.ui_scale * (value?.endsWith('em') ? 16 * (options.fontScale || 1) : 1);
            const padding = css.match(/(?:^|;)\s*padding:\s*([^;]+)/)?.[1].trim().split(/\s+/) || ['0'];
            const sides = [padding[0], padding[2] || padding[0], padding[3] || padding[1] || padding[0], padding[1] || padding[0]];
            return {
                get_font: () => ({ to_string: () => 'Sans ' + 12 * (options.fontScale || 1) }),
                get_length: name => name === 'spacing' ? length(css.match(/(?:^|;)\s*spacing:\s*([^;]+)/)?.[1]) : 0,
                get_padding: side => length(sides[side]),
                get_border_width: () => 0,
                get_background_color: () => {
                    if (options.missingThemeColors) throw new Error('Missing theme color');
                    return (this.style_class || '').includes('selected')
                        ? options.palette?.accent || {red:120,green:174,blue:237,alpha:255}
                        : options.palette?.base || {red:20,green:23,blue:34,alpha:255};
                },
                get_foreground_color: () => options.palette?.text || {red:247,green:248,blue:252,alpha:255}
            };
        }
        is_finalized() { return this.destroyed; }
        get_transition(name) { return this._transitionTimelines?.get(name) || null; }
        remove_transition(name) { this._transitionTimelines?.delete(name); }
        ease(params) {
            this.alive();
            stats.eases++;
            const applyTarget = () => {
                for (const key of ['opacity', 'scale_x', 'scale_y',
                    'translation_x', 'translation_y', 'x', 'y', 'background_color'])
                    if (key in params) this[key] = params[key];
            };
            // Cinnamon's environment.js applies the desktop animation policy
            // inside native actor easing, including a delayed transition start.
            const delay = main.animations_enabled ? (params.delay || 0) * (options.slowDownFactor ?? 1) : 0;
            const duration = main.animations_enabled ? (params.duration || 0) * (options.slowDownFactor ?? 1) : 0;
            const names = Object.keys(params).filter(key => ['opacity', 'scale_x', 'scale_y', 'translation_x', 'translation_y', 'x', 'y', 'background_color'].includes(key))
                .map(key => key.replaceAll('_', '-'));
            const start = now + delay;
            const timeline = {
                get_duration: () => duration,
                get_elapsed_time: () => Math.max(0, Math.min(duration, now - start)),
                set_cubic_bezier_progress: (a,b) => { (this.bezierTransitions ||= []).push({a,b}); }
            };
            this._transitionTimelines ||= new Map();
            if (duration > 0)
                for (const name of names) this._transitionTimelines.set(name, timeline);
            if (delay > 0) {
                const startId = schedule(delay, () => {
                    this.transitions = this.transitions.filter(value => value !== startId);
                    applyTarget();
                    return false;
                });
                this.transitions.push(startId);
            } else {
                applyTarget();
            }
            const id = schedule(delay + duration, () => {
                this.transitions = this.transitions.filter(value => value !== id);
                for (const name of names)
                    if (this._transitionTimelines.get(name) === timeline) this._transitionTimelines.delete(name);
                params.onComplete?.();
                return false;
            });
            this.transitions.push(id);
        }
        remove_all_transitions() {
            for (const id of this.transitions) timers.delete(id);
            this.transitions = [];
            this._transitionTimelines?.clear();
        }
        destroy_all_children() { for (const child of [...this.children]) child.destroy(); }
        destroy() {
            if (this.destroyed || this.destroying) return;
            this.destroying = true;
            if (this.contains(stage.get_key_focus())) stage.set_key_focus(null);
            this.emit('destroy');
            this.remove_all_transitions();
            this.destroy_all_children();
            this.parent?.remove_actor(this);
            this.disconnectAll();
            this.destroyed = true;
            stats.destroyed++;
            liveActors?.delete(this);
        }
    }
    class Text extends Actor {
        constructor(props = {}) { super(props); this.text = props.text || ''; this.cursor_position = 0; this.selection_bound = 0; }
        get_text() { return this.text; }
        // Text an input method is composing: painted, not yet in get_text().
        set_preedit(text) { this.preedit = text; this.emit('cursor-changed'); }
        get_layout() { return { get_text: () => this.text + (this.preedit || '') }; }
        // Clutter.Text: the handlers first, then the input method, then the
        // text itself. A key the input method leaves alone is sent again,
        // flagged, so it does not reach the input method twice.
        event(event, capture) {
            if (super.event(event, capture)) return true;
            if (capture) return false;
            if (this.inputMethod && !((event.get_flags?.() ?? 0) & 2)) { this.inputMethod(event); return true; }
            const character = event.get_key_unicode?.() ?? '';
            if (character < ' ' || character === '\x7f') return false;
            this.insert_unichar(character);
            return true;
        }
        set_text(text) { this.alive(); this.text = text; this.emit('text-changed'); }
        set_ellipsize() {} set_line_wrap() {} set_single_line_mode() {} set_max_length() {}
        set_cursor_visible(value) { this.cursor_visible = value; }
        set_cursor_position(value) { this.cursor_position = value; }
        set_selection_bound(value) { this.selection_bound = value; }
        set_selection(cursor, bound) { this.cursor_position = cursor; this.selection_bound = bound; }
        get_cursor_position() { return this.cursor_position; }
        get_selection_bound() { return this.selection_bound; }
        insert_unichar(value) {
            // GI gunichar arguments are JS strings. Empty strings marshal to
            // U+0000; record that insertion so tests can detect invalid routing.
            if (typeof value !== 'string') throw new TypeError('gunichar expects a string');
            const character = Array.from(value)[0] || '\u0000';
            const chars = Array.from(this.text);
            const position = this.cursor_position < 0 ? chars.length : this.cursor_position;
            chars.splice(position, 0, character);
            this.set_text(chars.join(''));
            for (const key of ['cursor_position', 'selection_bound'])
                if (this[key] >= 0 && position <= this[key]) this[key]++;
        }
    }
    class Label extends Actor {
        constructor(props = {}) { super(props); this.clutter_text = new Text(props); this.add_actor(this.clutter_text); }
        // St.Label's text is a GObject property: setting it notifies, which
        // keeps accessible names bound with nameFromLabel() in sync.
        get text() { return this._text ?? ''; }
        set text(value) {
            const text = value ?? '';
            const changed = text !== this._text;
            this._text = text;
            if (!this.clutter_text) return;
            if (this.clutter_text.get_text() !== text) this.clutter_text.set_text(text);
            if (changed) this.emit('notify::text');
        }
        set_text(text) { this.text = text; }
        get_preferred_height() { const height = 18 * shell.ui_scale * (options.fontScale || 1); return [height, height]; }
        get_preferred_width() { const width = Array.from(this.clutter_text.get_text()).length * 8 * shell.ui_scale * (options.fontScale || 1); return [Math.min(24, width), width]; }
    }
    class Entry extends Label {
        constructor(props) { super(props); this.hint = new Label({text:props.hint_text,style_class:'hint-text'}); this.add_actor(this.hint); }
        get_hint_actor() { return this.hint; }
        get_text() { return this.clutter_text.get_text(); }
        // St.Entry parents its icon actor, so the icon dies with the entry.
        set_primary_icon(icon) {
            if (this._primaryIcon && this._primaryIcon !== icon && !this._primaryIcon.destroyed) this._primaryIcon.destroy();
            this._primaryIcon = icon;
            if (icon && !this._primaryIconDestroyId)
                this._primaryIconDestroyId = this.connect('destroy', () => { if (this._primaryIcon && !this._primaryIcon.destroyed) this._primaryIcon.destroy(); });
        }
    }
    class Adjustment extends Emitter {
        constructor(props) { super(); Object.assign(this, props); }
        ease(target, params) {
            if (typeof target !== 'number' || !Number.isFinite(target) || !params)
                throw Error('Adjustment.ease requires a numeric target and options');
            this.remove_transition('value');
            const duration = main.animations_enabled ? (params.duration || 0) * (options.slowDownFactor ?? 1) : 0;
            const complete = () => {
                this._valueTransitionId = 0;
                this.value = target;
                params.onComplete?.();
                return false;
            };
            if (duration === 0) complete();
            else this._valueTransitionId = schedule(duration, complete);
        }
        get_transition(name) { return name === 'value' && this._valueTransitionId ? { stop: () => this.remove_transition(name) } : null; }
        remove_transition(name) {
            if (name === 'value' && this._valueTransitionId) timers.delete(this._valueTransitionId);
            if (name === 'value') this._valueTransitionId = 0;
        }
        run_dispose() { this.remove_transition('value'); }
    }
    class Icon extends Actor {
        get_gicon() { return this.gicon || null; }
        set_icon_name(value) { this.icon_name = value; }
        set_icon_type(value) { this.icon_type = value; }
        get_icon_type() { return this.icon_type ?? 0; }
        set_icon_size(value) { this.icon_size = Number(value) || 16; }
        get_preferred_width() { const size = (this.icon_size || 16) * shell.ui_scale; return [size, size]; }
        get_preferred_height() { return this.get_preferred_width(); }
    }
    class ScrollView extends Actor {
        constructor(props) { super(props); this.adjustment = new Adjustment({ value: 0, lower: 0, upper: 100, page_size: 50 }); }
        set_policy() {}
        get_vscroll_bar() { return {
            get_adjustment: () => this.adjustment,
            get_preferred_width: () => [12 * shell.ui_scale, 12 * shell.ui_scale]
        }; }
    }
    class Popup extends Emitter {
        constructor(actor) { super(); this._init(actor); }
        _init(actor) {
            this._handlers = new Map(); this._nextHandler = 1;
            this.sourceActor = actor; this.actor = new Actor(); this.box = new Actor(); this.items = []; this.isOpen = false;
        }
        addMenuItem(item) {
            this.items.push(item); this.box.add_actor(item.actor);
            if (item.menu) this.box.add_actor(item.menu.actor);
        }
        isChildMenu() { return false; }
        setActiveItem() {}
        open() { this.isOpen = true; this.emit('open-state-changed', true); }
        close() { if (!this.isOpen) return; this.isOpen = false; this.emit('open-state-changed', false); }
        toggle() { if (this.isOpen) this.close(); else this.open(); }
        destroy() { this.close(); this.emit('destroy'); for (const item of this.items) { item.menu?.destroy(); item.disconnectAll(); } this.actor.destroy(); this.box.destroy(); this.disconnectAll(); }
    }
    // Cinnamon 6.6 PopupMenu takes two arguments; PopupSubMenu/ComboMenu do
    // not inherit its orientation or setCustomStyleClass API. Geometry below
    // models the native TOP branch using a transformed source rectangle.
    // Reference: cinnamon/6.6.9/js/ui/popupMenu.js, _calculatePosition().
    class TopPopup extends Popup {
        constructor(actor, orientation, ...extra) {
            super(actor);
            if (extra.length || !Object.values(imports.gi.St.Side).includes(orientation))
                throw Error('Invalid Cinnamon PopupMenu orientation/signature');
            this._orientation = orientation;
            this._slidePosition = -1;
            this.actor.set_style_class_name('menu menu-top');
            this.actor.add_actor(this.box);
            this.actor.connect('key-press-event', (_actor, event) => {
                if (event.get_key_symbol() !== Clutter.KEY_Escape) return false;
                this.close();
                return true;
            });
        }
        setCustomStyleClass(name) { this.actor.add_style_class_name(name); }
        close(animate) {
            if (!this.isOpen) return;
            super.close(animate);
            this.emit('menu-animated-closed');
        }
        // Native TOP branch: center on the source, or on _slidePosition (stage
        // x) when set, clamp to the work area, flip above when no room below.
        _calculatePosition() {
            const [x,y] = this.sourceActor.get_transformed_position();
            const [width,height] = this.sourceActor.get_transformed_size();
            const {left,right,top,bottom} = this._workArea();
            const [menuWidth, menuHeight] = [this.actor.width, this.actor.height];
            const center = this._slidePosition === -1 ? x + width / 2 : this._slidePosition;
            this.sideFlipped = bottom - (y + height) < menuHeight;
            return [Math.round(Math.max(left,Math.min(center-menuWidth/2,right-menuWidth))),
                Math.round(this.sideFlipped ? bottom-menuHeight : Math.max(y+height,top))];
        }
        _workArea() {
            const [x,y] = this.sourceActor.get_transformed_position();
            const [width,height] = this.sourceActor.get_transformed_size();
            const monitor = main.layoutManager.monitors.find(m => x + width / 2 >= m.x && x + width / 2 < m.x + m.width &&
                y + height / 2 >= m.y && y + height / 2 < m.y + m.height) || main.layoutManager.primaryMonitor;
            const inset = options.menuInsets || {top:0,right:0,bottom:0,left:0};
            return { left: monitor.x + inset.left, right: monitor.x + monitor.width - inset.right,
                top: monitor.y + inset.top, bottom: monitor.y + monitor.height - inset.bottom };
        }
        open(animate) {
            const {left,right,top,bottom} = this._workArea();
            const menuWidth = Math.min(280 * shell.ui_scale,right-left), menuHeight = Math.min(260 * shell.ui_scale,bottom-top);
            // Native setMaxHeight replaces inline CSS before positioning.
            this.actor.style = `max-height: ${Math.floor((bottom-top) / shell.ui_scale)}px; max-width: ${Math.floor((right-left) / shell.ui_scale)}px;`;
            this.actor.set_size(menuWidth,menuHeight);
            this.actor.set_position(...this._calculatePosition());
            this.animated = animate;
            super.open();
        }
    }
    class PopupItem extends Emitter {
        constructor(label = '') {
            super(); this.actor = new Actor(); this.label = new Label({ text: label });
            this.actor.add_actor(this.label);
            this.actor._delegate = this;
            this.actor.connect('key-focus-in', () => this.setActive(true));
            this.actor.connect('key-focus-out', () => this.setActive(false));
            this.actor.connect('notify::hover', () => this.setActive(this.actor.hover));
        }
        setActive(active) {
            if (active !== this.active) {
                this.active = active;
                if (active) this.actor.grab_key_focus();
                this.emit('active-changed',active);
            }
        }
        setSensitive() {} addActor() {}
    }
    class PopupSeparatorItem extends Emitter {
        constructor() {
            super();
            this.actor = new Actor({style_class:'popup-menu-item'});
            this._drawingArea = new Actor({style_class:'popup-separator-menu-item'});
            this.actor.add_actor(this._drawingArea);
        }
        setSensitive() {} addActor() {}
    }
    const keys = ['BackSpace','Down','End','Escape','F10','Home','ISO_Left_Tab','KP_Down','KP_End','KP_Enter','KP_Home','KP_Left','KP_Page_Down','KP_Page_Up','KP_Right','KP_Up','Left','M','Menu','Page_Down','Page_Up','Return','Right','Tab','Up','m','space','w',
        'Alt_L','Alt_R','Shift_L','Shift_R','Control_L','Control_R','Super_L','Super_R','Caps_Lock','ISO_Level3_Shift','F1','Delete'];
    const Clutter = {
        Actor, Group: Actor, Rectangle: Actor, Text, BinLayout: class {},
        BindCoordinate: { X: 0, Y: 1, WIDTH: 2, HEIGHT: 3 },
        BindConstraint: class { constructor(properties) { Object.assign(this, { offset: 0 }, properties); } set_offset(value) { this.offset = value; } },
        Color: class { constructor(properties = {}) { Object.assign(this, properties); } }, EVENT_STOP: true,
        ActorAlign: { CENTER: 0, FILL: 1, START: 2 },
        AnimationMode: { EASE_IN_OUT_QUAD: 0, EASE_IN_OUT_SINE: 4, EASE_IN_QUAD: 1, EASE_OUT_CUBIC: 2, EASE_OUT_EXPO: 5, EASE_OUT_QUAD: 3 },
        OffscreenRedirect: { AUTOMATIC_FOR_OPACITY: 1, ALWAYS: 2, ON_IDLE: 4 },
        EventFlags: { NONE: 0, FLAG_SYNTHETIC: 1, FLAG_INPUT_METHOD: 2, FLAG_REPEATED: 4 },
        EventType: { KEY_PRESS: 1, MOTION: 2, BUTTON_RELEASE: 3, ENTER: 4, LEAVE: 5, BUTTON_PRESS: 6, SCROLL: 7, KEY_RELEASE: 8 },
        ModifierType: { SHIFT_MASK: 1, CONTROL_MASK: 2, MOD1_MASK: 4, MOD4_MASK: 8, SUPER_MASK: 32, BUTTON1_MASK: 16, MOD5_MASK: 64 },
        ScrollDirection: { UP: 0, DOWN: 1 }, get_current_event: () => null
    };
    // Opt-in GNOME-style wallpaper primitives (Meta.Background + shader dim).
    const dimStats = { timelines: 0, wallpapers: [] };
    class Timeline extends Emitter {
        constructor({ duration }) { super(); this.duration = duration; this.progress = 0; this.id = 0; dimStats.timelines++; }
        set_progress_mode(mode) { this.mode = mode; }
        get_progress() { return this.progress; }
        start() {
            const half = schedule(Math.max(1, this.duration / 2), () => { this.progress = 0.5; this.emit('new-frame'); return false; });
            this.id = schedule(this.duration, () => {
                this.id = 0; timers.delete(half); this.progress = 1; this.emit('new-frame'); this.emit('completed'); return false;
            });
            this.halfId = half;
        }
        stop() { if (this.id) timers.delete(this.id); if (this.halfId) timers.delete(this.halfId); this.id = 0; this.halfId = 0; }
    }
    if (options.dimmableBackground || options.monitorBackgroundApi) Clutter.Timeline = Timeline;
    keys.forEach((key, i) => { Clutter['KEY_' + key] = 100 + i; });
    Clutter.KEY_dead_acute = 0xfe51;
    Clutter.KEY_dead_tilde = 0xfe53;
    Clutter.KEY_Multi_key = 0xff20;
    const stage = new Actor();
    Object.defineProperty(stage, 'key_focus', {get: () => stage.get_key_focus()});
    const focusHistory = [];
    stage.get_key_focus = () => stage.focus || null;
    stage.set_key_focus = actor => {
        const previous = stage.get_key_focus();
        if (previous === actor) return;
        stage.focus = actor;
        focusHistory.push(actor);
        previous?.vfunc_key_focus_out?.();
        previous?.emit('key-focus-out');
        if (stage.focus === actor) actor?.vfunc_key_focus_in?.();
        if (stage.focus === actor) actor?.emit('key-focus-in');
        stage.emit('notify::key-focus');
    };
    const cinnamonSettings = Object.assign(new Emitter(), {
        _strv: { 'enabled-applets': Array.from(options.enabledApplets || ['panel1:left:0:menu@cinnamon.org:0']) },
        _int: { 'next-applet-id': Number.isFinite(options.nextAppletId) ? options.nextAppletId : 10 },
        _bool: { 'panel-edit-mode': !!options.panelEditMode },
        get_strv(key) { return Array.from(this._strv[key] || []); },
        set_strv(key, value) { this._strv[key] = Array.from(value); this.emit('changed::' + key); return true; },
        get_int(key) { return Number(this._int[key] || 0); },
        set_int(key, value) { this._int[key] = Number(value); this.emit('changed::' + key); return true; },
        get_boolean(key) { return !!this._bool[key]; },
        set_boolean(key, value) { this._bool[key] = !!value; this.emit('changed::' + key); return true; }
    });
    class ExtensionSettings extends Emitter {
        constructor(bindObject, uuid) {
            super(); this.bindObject = bindObject; this.uuid = uuid; this.isReady = true; this.finalized = false;
            extensionSettingsInstances.push(this);
        }
        getValue(key) { return extensionSettingValues[key]; }
        setValue(key, value) { extensionSettingValues[key] = value; }
        changeValue(key, value) {
            const previous = this.getValue(key);
            this.setValue(key, value);
            if (previous !== value) {
                this.emit('changed::' + key, key, previous, value);
                this.emit('settings-changed');
            }
        }
        finalize() { this.finalized = true; this.disconnectAll(); }
    }
    const workspace = Object.assign(new Emitter(), { index: () => 0, list_windows: () => [], activate() {}, get_neighbor: () => workspace });
    const overview = Object.assign(new Emitter(), { visible: false, animationInProgress: false, toggle() {}, hide() {}, show() {}, setScrollAdjustment() {} });
    const layoutManager = Object.assign(new Emitter(), {
        monitors: [{ x: 0, y: 0, width: 1366, height: 768 }], primaryIndex: 0,
        findMonitorIndexAt: () => 0, updateChrome() {}, _chrome: { updateRegions() {} }
    });
    layoutManager.primaryMonitor = layoutManager.monitors[0];
    const panelManager = Object.assign(new Emitter(), {
        panels: [], resetDndCalls: 0,
        resetPanelDND() { this.resetDndCalls++; }
    });
    const main = {
        overview, expo: { visible: false }, layoutManager, panelManager, uiGroup: new Actor(),
        animations_enabled: true, xdndHandler: {}, gpu_offload_supported: false,
        placesManager: Object.assign(new Emitter(), { getBookmarks: () => [], getMounts: () => [] }),
        virtualKeyboardManager: {shouldTakeEvent: () => false},
        get modalCount() { return modalCount; },
        pushModal() { modalCount++; return true; }, popModal() { modalCount--; },
        activateWindow() {}, notify() {}, isInteresting: () => true,
        isWindowActorDisplayedOnWorkspace: () => true, moveWindowToNewWorkspace() {},
        wm: { actionMoveWorkspaceDown() {}, actionMoveWorkspaceUp() {}, showWorkspaceOSD() {} }
    };
    if (options.fullScreenBackgroundApi) {
        main.createFullScreenBackground = () => {
            const container = new Actor();
            for (const monitor of layoutManager.monitors) {
                const actor = new Actor();
                actor.set_position(monitor.x, monitor.y);
                actor.set_size(monitor.width, monitor.height);
                container.add_actor(actor);
            }
            return container;
        };
    }
    const display = Object.assign(new Emitter(), {
        get_keybinding_action() { return 0; }
    });
    const shell = {
        stage, display, window_manager: new Emitter(), overlay_group: new Actor(), window_group: new Actor(), settings: cinnamonSettings,
        stage_input_mode: 0,
        workspace_manager: Object.assign(new Emitter(), { n_workspaces: 1, get_active_workspace_index: () => 0, get_active_workspace: () => workspace, get_workspace_by_index: () => workspace }),
        screen_width: 1366, screen_height: 768, ui_scale: 1,
        get_current_time: () => now, get_pointer: () => [0, 0, 0], get_window_actors: () => [],
        create_app_launch_context: () => ({}), sync_pointer() {}, reparentActor(actor, parent) { parent.add_actor(actor); },
        log() {}, logWarning(message) { errors.push(message); },
        logError(message, error) {
            const isError = value => value && typeof value === 'object' && 'message' in value && 'stack' in value;
            const detail = isError(error) ? error : isError(message) ? message : null;
            const records = detail ? [detail.message, detail.stack] : [];
            if (isError(error) || !detail) records.push(String(message));
            errors.push(records.join('\n'));
        }
    };
    class MockDraggable extends Emitter {
        constructor(actor) { super(); this.actor = actor; this.inhibit = true; }
    }
    const dndModule = {
        makeDraggable(actor) { return new MockDraggable(actor); },
        isDragging: () => false, addDragMonitor() {}, removeDragMonitor() {}, get_actor_at_pos: () => null,
        DragMotionResult: { CONTINUE: 0, MOVE_DROP: 1, NO_DROP: 2, COPY_DROP: 3 }
    };
    class CoreApplet extends Emitter {
        constructor(orientation, panelHeight, instanceId) {
            super();
            this.actor = new Actor({style_class:'applet-box', reactive:true, track_hover:true});
            this.actor._applet = this; this.actor._delegate = this;
            this.panel = null; this._order = 0; this._newOrder = null; this._panelLocation = null;
            this.locationLabel = 'right'; this._newPanelId = null; this._newPanelLocation = null; this._zoneString = null;
            this._orientation = orientation; this.instance_id = instanceId; this._uuid = null; this._meta = null;
            this._allowedLayout = 'horizontal'; this._draggable = dndModule.makeDraggable(this.actor);
            this._applet_tooltip = {preventShow:false, text:'', hide() {}, set_text(value) { this.text = value; }, destroy() { this.destroyed = true; }};
            this._applet_context_menu = new Popup(this.actor);
            this._draggable.connect('drag-begin', (_d, ...args) => this._onDragBegin(...args));
            this._draggable.connect('drag-cancelled', (_d, ...args) => this._onDragCancelled(...args));
            this._draggable.connect('drag-end', (d, ...args) => this._onDragEnd(d, ...args));
            this._setAppletReactivity();
            this._panelEditModeChangedId = cinnamonSettings.connect('changed::panel-edit-mode', () => this._setAppletReactivity());
            this.setOrientationInternal(orientation);
            this.panelHeight = panelHeight;
            if (instanceId) this._getPanelInfo(instanceId);
        }
        _getPanelInfo() {}
        _setAppletReactivity() { this._draggable.inhibit = !cinnamonSettings.get_boolean('panel-edit-mode'); }
        _onDragBegin() { this._dragging = true; this._applet_tooltip.preventShow = true; panelManager.resetPanelDND(); }
        _onDragEnd() { this._dragging = false; this._applet_tooltip.preventShow = false; }
        _onDragCancelled() { this._dragging = false; this._applet_tooltip.preventShow = false; }
        setAllowedLayout(value) { this._allowedLayout = value; }
        getAllowedLayout() { return this._allowedLayout; }
        setOrientationInternal(orientation) {
            if (orientation === 2 || orientation === 3) { this.actor.add_style_class_name('vertical'); this.actor.set_vertical(true); }
            else { this.actor.remove_style_class_name('vertical'); this.actor.set_vertical(false); }
        }
        setOrientation(orientation) { this._orientation = orientation; this.setOrientationInternal(orientation); this.finalizeContextMenu(); if (this.panel) this.on_panel_icon_size_changed_internal(); }
        finalizeContextMenu() {}
        on_applet_clicked() {}
        set_applet_tooltip(value) { this._applet_tooltip.set_text(value); }
        getPanelIconSize(iconType=0) { this._lastIconType = iconType; this._iconSize = this.panel?.getPanelZoneIconSize?.(this.locationLabel, iconType) || 22; return this._iconSize; }
        on_panel_height_changed_internal() { if (this._applet_icon) this._setStyle?.(); this.on_panel_height_changed?.(); }
        on_panel_icon_size_changed_internal() { const size = this.panel?.getPanelZoneIconSize?.(this.locationLabel, this._lastIconType) || 22; this._iconSize = size; if (this._applet_icon) this._applet_icon.set_icon_size(size); this.on_panel_icon_size_changed?.(size); }
        on_panel_icon_size_changed() {}
    }
    class IconApplet extends CoreApplet {
        _ensureAppletIcon(styleClass='applet-icon') {
            if (!this._applet_icon) { this._applet_icon = new Icon({style_class:styleClass}); this.actor.add_actor(this._applet_icon); }
        }
        set_applet_icon_name(value) {
            this._ensureAppletIcon('applet-icon');
            this._applet_icon.set_icon_name(value); this._applet_icon.set_icon_type(1); this._setStyle();
        }
        set_applet_icon_symbolic_name(value) {
            this._ensureAppletIcon('system-status-icon');
            this._applet_icon.set_icon_name(value); this._applet_icon.set_icon_type(0); this._setStyle();
        }
        set_applet_icon_path(value) {
            this._ensureAppletIcon('applet-icon');
            this._applet_icon.icon_path = value; this._applet_icon.icon_name = null; this._applet_icon.set_icon_type(1); this._setStyle();
        }
        set_applet_icon_symbolic_path(value) {
            this._ensureAppletIcon('system-status-icon');
            this._applet_icon.icon_path = value; this._applet_icon.icon_name = null; this._applet_icon.set_icon_type(0); this._setStyle();
        }
        _setStyle() { if (this._applet_icon) this._applet_icon.set_icon_size(this.getPanelIconSize(this._applet_icon.get_icon_type())); }
    }
    class TextIconApplet extends IconApplet {}
    const appletModule = { Applet: CoreApplet, IconApplet, TextIconApplet, AllowedLayout: {HORIZONTAL:'horizontal',VERTICAL:'vertical',BOTH:'both'} };
    function makePanel(panelId, panelPosition=1) {
        const panel = Object.assign(new Emitter(), {
            panelId, panelPosition, height: 40, heightForZones: 40, _destroyed:false, _disabled:false, is_vertical: panelPosition === 2 || panelPosition === 3,
            getPanelZoneIconSize() { return 22; }
        });
        panel.actor = new Actor({style_class:'panel'}); panel.actor._delegate = panel;
        panel._leftBox = new Actor({style_class:'panelLeft'});
        panel._centerBox = new Actor({style_class:'panelCenter'});
        panel._rightBox = new Actor({style_class:'panelRight'});
        panel.actor.add_actor(panel._leftBox); panel.actor.add_actor(panel._centerBox); panel.actor.add_actor(panel._rightBox);
        return panel;
    }
    const appSystem = Object.assign(new Emitter(), {
        get_tree: () => ({ get_root_directory: () => ({ get_is_nodisplay: () => false, iter: () => ({ next: () => 0 }) }) }), lookup_app: () => null
    });
    class Cancellable { cancel() { this.cancelled = true; } is_cancelled() { return !!this.cancelled; } }
    class Enumerator {
        constructor() { this.closed = false; }
        close() { this.closed = true; }
        close_async(priority, cancellable, callback) {
            io.push(() => { this.closed = true; callback?.(this, {}); });
        }
        close_finish() { return true; }
        has_pending() { return false; }
        next_files_async(count, priority, cancellable, callback) { io.push(() => callback(this, {})); }
        next_files_finish() { return []; }
    }
    class File {
        constructor(filePath) { this.path = filePath; }
        get_path() { return this.path; }
        get_uri() { return 'file://' + this.path; }
        get_child(name) { return new File(this.path + '/' + name); }
        query_info_async(attributes, flags, priority, cancellable, callback) {
            io.push(() => callback(this, {cancellable}));
        }
        query_info_finish(result) {
            if (result.cancellable.is_cancelled()) throw new Error('cancelled');
            return {get_file_type: () => 0};
        }
        enumerate_children_async(attributes, flags, priority, cancellable, callback) { io.push(() => callback(this, {})); }
        enumerate_children_finish() { this.lastEnumerator = new Enumerator(); return this.lastEnumerator; }
    }
    const themeContext = new Emitter();
    const gtkSettings = Object.assign(new Emitter(), {gtk_dnd_drag_threshold:8});
    const gtkContexts = [], gtkStats = {lookups:0, iconLookups:0};
    const iconTheme = Object.assign(new Emitter(), {
        has_icon(name) { return !!options.availableIcons?.includes(name); },
        lookup_icon(name) {
            gtkStats.iconLookups++;
            return options.availableIcons?.includes(name) ? { name } : null;
        }
    });
    class GtkWidgetPath {
        append_type(type) { this.type = type; return 0; }
        iter_set_object_name(_index,name) { this.name = name; }
        iter_add_class() {}
    }
    const gtkColor = value => value ? {red:value[0]/255,green:value[1]/255,blue:value[2]/255,alpha:value[3] ?? 1} : {red:0,green:0,blue:0,alpha:0};
    class GtkContext extends Emitter {
        constructor() { super(); gtkContexts.push(this); }
        set_path(value) { this.path = value; }
        set_parent(value) { this.parent = value; }
        set_state(value) { this.state = value; }
        add_class() {}
        lookup_color(name) { gtkStats.lookups++; const value = options.gtkPalette?.[name]; return [!!value,gtkColor(value)]; }
        get_background_color(state) { return gtkColor(options.gtkFallback?.[state === 4 ? 'selected' : this.path.name]); }
        get_color(state) { return gtkColor(options.gtkFallback?.[state === 4 ? 'selectedText' : 'text']); }
    }
    class GLSLEffect {
        _init() { this.uniforms = new Map(); this.snippets = []; this.uniformWrites = 0; }
        get_uniform_location(name) { return name; }
        set_uniform_float(location,components,values) {
            if (arguments.length !== 3 || values.length !== components || components < 1)
                throw Error('invalid GI shader uniform signature');
            this.uniformWrites++;
            this.uniforms.set(location,values.slice());
        }
        add_glsl_snippet(hook,declarations,code,replace) {
            this.snippets.push({hook,declarations,code,replace});
        }
    }
    const GObject={BindingFlags: { SYNC_CREATE: 2 }, registerClass: (metadata, klass = metadata) => class extends klass {
        // GJS runs _init for classes that define it; St widgets need nothing more here.
        constructor(...args) { super(...args); if (typeof this._init === 'function') this._init(...args); }
    }};
    const modules = {};
    const imports = {
        gettext: {
            bindtextdomain() {},
            dgettext: (domain, message) => options.translations?.[message] || message,
            gettext: message => options.coreTranslations?.[message] || message
        },
        gi: {
            Graphene: {Point: class { constructor({ x = 0, y = 0 } = {}) { this.init(x, y); } init(x,y) {this.x=x;this.y=y;return this;} }},
            GObject,
            Atk: { Role: { PUSH_BUTTON: 42 } },
            Clutter, St: { ThemeContext: { get_for_stage: () => themeContext }, Widget: Actor, Bin: Actor, BoxLayout: Actor, Button: Actor, Icon, Label, Entry, ScrollView, Adjustment,
                Side: { TOP: 0, BOTTOM: 1, LEFT: 2, RIGHT: 3 }, Align: { START: 0, MIDDLE: 1, END: 2 }, IconType: { SYMBOLIC: 0, FULLCOLOR: 1 },
                ClipboardType: { CLIPBOARD: 0 }, Clipboard: { get_default: () => ({ set_text() {} }) }, TextDirection: { RTL: 1 } },
            Gtk: { PolicyType: { NEVER: 0, AUTOMATIC: 1 }, DirectionType: { DOWN: 0, UP: 1 }, IconTheme: { get_default: () => iconTheme }, Settings: { get_default: () => gtkSettings },
                WidgetPath: options.gtkPalette ? GtkWidgetPath : undefined, StyleContext: GtkContext,
                Window: {$gtype:'window'}, Entry: {$gtype:'entry'}, TreeView: {$gtype:'treeview'}, StateFlags: {NORMAL:0,SELECTED:4} },
            Pango: { EllipsizeMode: { END: 0, NONE: 1, START: 2 }, WrapMode: { WORD_CHAR: 2 } },
            Meta: { LaterType: { BEFORE_REDRAW: 1 },
                later_add(type, callback) { laterPriorities.push(type); return schedule(0, callback); },
                later_remove: id => timers.delete(id), is_wayland_compositor: () => !!options.wayland, X11BackgroundActor: { new_for_display: () => new Actor() },
                ...(options.dimmableBackground ? {
                    Background: class { constructor() { this.calls = []; dimStats.wallpapers.push(this); }
                        set_color(c) { this.calls.push(['color', c]); } set_gradient(...a) { this.calls.push(['gradient', ...a]); }
                        set_file(f, style) { this.calls.push(['file', f, style]); } },
                    BackgroundActor: class extends Actor { constructor(p) { super(); this.monitor = p.monitor; this.brightness = 1; this.vignette_sharpness = 0; this.vignette = false; }
                        set_background(b) { this.background = b; } set_vignette(e, b, s) { this.vignette = e; this.brightness = b; this.vignette_sharpness = s; } }
                } : {}),
                create_background_for_monitor: options.monitorBackgroundApi
                    ? (_display, monitorIndex) => {
                        const monitor = layoutManager.monitors[monitorIndex];
                        return monitor ? new Actor() : null;
                    }
                    : undefined,
                disable_unredirect_for_display() { unredirectStats.disable++; },
                enable_unredirect_for_display() { unredirectStats.enable++; },
                prefs_get_workspaces_only_on_primary: () => false,
                MotionDirection: { LEFT: -1, RIGHT: 1 }, KeyBindingAction: { WORKSPACE_DOWN: 1, CLOSE: 2 }, MaximizeFlags: { HORIZONTAL: 1, VERTICAL: 2 }, ButtonFunction: { CLOSE: 0 }, prefs_get_button_layout: () => ({ left_buttons: [], right_buttons: [0] }) },
            Cinnamon: { GLSLEffect, SnippetHook: { FRAGMENT: 1 }, AppSystem: { get_default: () => appSystem }, WindowTracker: { get_default: () => ({ get_window_app: () => null }) }, DocSystem: { get_default: () => ({ get_all: () => [] }) }, get_event_state: event => event.get_state?.() || 0,
                StageInputMode: { NORMAL: 0, FULLSCREEN: 1 } },
            GLib: { get_monotonic_time: () => now * 1000, get_home_dir: () => '/test-home', get_user_special_dir: () => null, path_get_basename: value => path.basename(value), path_is_absolute: value => path.isAbsolute(value), file_test: value => !!options.existingFiles?.includes(value), FileTest: { EXISTS: 1 }, find_program_in_path: () => null, PRIORITY_HIGH: -100, PRIORITY_LOW: 300, PRIORITY_DEFAULT: 0, PRIORITY_DEFAULT_IDLE: 200, idle_add: (priority, callback) => mainloop.idle_add(callback), UserDirectory: {} },
            Gio: { Cancellable, Settings: class extends Emitter {
                constructor({ schema_id }) { super(); this.schema_id = schema_id; }
                get_string(key) { return (options.wallpaper || {})[key] ?? ''; }
            }, File: { new_for_path: value => new File(value), new_for_uri: value => new File(decodeURI(value.replace(/^file:\/\//, ''))) }, FileQueryInfoFlags: { NOFOLLOW_SYMLINKS: 1 }, FileType: { DIRECTORY: 2 }, app_info_launch_default_for_uri() {} },
            CMenu: { TreeItemType: { INVALID: 0, DIRECTORY: 1, ENTRY: 2 } }
        },
        byteArray: { toString: bytes => Buffer.from(bytes).toString("utf8"), fromString: text => new Uint8Array(Buffer.from(text, "utf8")) },
        ui: { environment: { adjustAnimationTime(duration) {
            return main.animations_enabled ? duration * (options.slowDownFactor ?? 1) : 0;
        } }, main, settings: { ExtensionSettings }, popupMenu: { PopupMenu: TopPopup, PopupComboMenu: Popup, PopupMenuItem: PopupItem, PopupIconMenuItem: PopupItem, PopupSeparatorMenuItem: PopupSeparatorItem,
            PopupSubMenuMenuItem: class extends PopupItem { constructor(label) { super(label); this.menu = new Popup(this.actor); this.menu.actor.add_actor(this.menu.box); this.menu.actor.add_style_class_name('popup-sub-menu'); } } },
            dnd: dndModule, applet: appletModule, appletManager: {appletsLoaded:true, promises:[]} },
        mainloop, lang: { bind: (owner, fn) => fn.bind(owner) },
        signals: { addSignalMethods(prototype) {
            for (const key of ['connect','disconnect','disconnectAll','emit']) prototype[key] = function(...args) {
                if (!this._handlers) { this._handlers = new Map(); this._nextHandler = 1; }
                return Emitter.prototype[key].apply(this, args);
            };
        } },
        misc: { config: { PACKAGE_VERSION: options.version || '6.6.9' }, util: { spawn(argv) { spawnCalls.push([...argv]); return 123; }, trySpawn(argv) { spawnCalls.push([...argv]); return 123; }, getDesktopActionIcon: () => null }, pointerTracker: { PointerTracker: class { hasMoved() { return false; } } }, gridNavigator: { nextIndex: () => -1 }, windowUtils: {} },
        extensions: { 'modern-overview@mykesarria': modules }
    };
    imports.ui.popupMenu.PopupMenuManager = require('./popup-manager-harness')(imports, shell);
    imports.ui.cinnamonEntry = { addContextMenu(entry) {
        entry._menu = new TopPopup(entry, imports.gi.St.Side.TOP);
        main.uiGroup.add_actor(entry._menu.actor);
        entry._menu.actor.hide();
        entry._menuManager = new imports.ui.popupMenu.PopupMenuManager({actor: entry});
        entry._menuManager.addMenu(entry._menu);
        entry.connect('popup-menu', () => entry._menu.open());
        for (const actor of [entry, entry.clutter_text])
            actor.connect('button-press-event', (_actor, event) => {
                if (event.get_button() !== 3) return false;
                entry._menu.toggle();
                return true;
            });
    } };
    Actor.get_default_direction = () => options.rtl ? 1 : 0;
    // Cinnamon 6.8 gives each xlet its own importer (Extension.imports) and
    // clears it on unload. imports.extensions[UUID] is a second importer for
    // the same folder that it never clears; record every read of it.
    const staleExtensionReads = [];
    if (options.xletImporter) {
        const current = { uuid: options.xletUuid ?? 'modern-overview@mykesarria', imports: modules };
        imports.ui.extension = Object.assign({}, imports.ui.extension, {
            getCurrentExtension: () => current,
            getExtension: uuid => uuid === current.uuid ? current : null
        });
        imports.extensions = { get 'modern-overview@mykesarria'() {
            staleExtensionReads.push(String(new Error().stack).split('\n')[2]?.trim());
            return modules;
        } };
    }
    for (const name of ['constants','lifecycle','theme','activationController','overviewBridge','panelBridge','panelLauncher','windowContextMenu','windowClone','windowOverlay','workspace','workspacesView','appIcons','appUsage','appSearch','appActions','appCatalog','appContextMenu','appGrid','searchFiles','searchActions','searchPlaces','searchCalculator','searchResults','overviewBackdrop','workspaceSwipe','overviewScene','overviewKeyboard','overview','extension']) {
        if (name === 'theme' && !fs.existsSync(path.join(root, 'theme.js'))) continue; // Historical benchmark inputs.
        const context = vm.createContext({ imports, global: shell, _: text => text });
        vm.runInContext("String.prototype.format = function(...args) { let i = 0; return this.replace(/%[ds]/g, () => String(args[i++])); };", context);
        vm.runInContext(fs.readFileSync(path.join(root, name + '.js'), 'utf8'), context, { filename: name + '.js' });
        modules[name] = context;
    }
    return { liveActors, modules, imports, main, shell, stage, themeContext, gtkSettings, iconTheme, gtkContexts, gtkStats, focusHistory, stats, unredirectStats, appSystem, timers, io, errors, idlePriorities, laterPriorities, advance, Actor, Emitter, workspace, Cancellable, cinnamonSettings, extensionSettingValues, extensionSettingsInstances, makePanel, appletModule, dndModule,
        spawnCalls, dimStats, staleExtensionReads, get modalCount() { return modalCount; } };
}

module.exports = { createRuntime, Emitter };
