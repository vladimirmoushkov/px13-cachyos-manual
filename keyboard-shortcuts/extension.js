import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension, InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {WindowMenu} from 'resource:///org/gnome/shell/ui/windowMenu.js';

const HISTORY_UUID = 'clipboard-history-with-images@linuxitos.dev';
const BINDINGS = [['px13-copy', 46], ['px13-paste', 47]];
const CTRL_KEYCODE = 29;
const MODIFIERS = Clutter.ModifierType.SHIFT_MASK | Clutter.ModifierType.CONTROL_MASK |
    Clutter.ModifierType.MOD1_MASK | Clutter.ModifierType.MOD4_MASK |
    Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.META_MASK;

export default class Px13KeyboardShortcuts extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._tracker = Shell.WindowTracker.get_default();
        this._keyboard = global.stage.get_context().get_backend().get_default_seat()
            .create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        this._bindings = [];
        for (const [name, keycode] of BINDINGS) {
            const action = Main.wm.addKeybinding(name, this._settings,
                Meta.KeyBindingFlags.IGNORE_AUTOREPEAT, Shell.ActionMode.NORMAL,
                () => this._queueClipboardShortcut(keycode));
            if (action !== Meta.KeyBindingAction.NONE)
                this._bindings.push(name);
            else
                console.warn(`${this.uuid}: could not register ${name}`);
        }
        this._focusId = global.display.connect('notify::focus-window',
            () => this._updateClipboardBindings());
        this._updateClipboardBindings();

        this._injections = new InjectionManager();
        const injections = this._injections;
        const owner = this;
        this._injections.overrideMethod(WindowMenu.prototype, '_buildMenu', original => {
            return function (window) {
                original.call(this, window);
                this.actor.connect('captured-event', (_actor, event) => {
                    if (owner._injections !== injections || !this.isOpen)
                        return Clutter.EVENT_PROPAGATE;
                    return owner._onWindowMenuKey(this, window, event);
                });
            };
        });

        this._historyStateId = Main.extensionManager.connect('extension-state-changed',
            (_manager, extension) => {
                if (extension.uuid === HISTORY_UUID)
                    this._updateHistoryMenu();
            });
        this._updateHistoryMenu();
    }

    disable() {
        this._cancelClipboardShortcut();
        this._disconnectHistoryMenu();
        Main.extensionManager.disconnect(this._historyStateId);
        global.display.disconnect(this._focusId);
        for (const name of this._bindings)
            Main.wm.removeKeybinding(name);
        this._injections.clear();
        this._injections = null;
        this._bindings = null;
        this._keyboard = null;
        this._tracker = null;
        this._settings = null;
    }

    _updateClipboardBindings() {
        // Mutter forwards a filtered keybinding to Ptyxis and its native shortcuts.
        const window = global.display.focus_window;
        const appId = window && this._tracker.get_window_app(window)?.get_id();
        const isPtyxis = appId === 'org.gnome.Ptyxis.desktop' ||
            window?.get_gtk_application_id() === 'org.gnome.Ptyxis' ||
            window?.get_wm_class() === 'org.gnome.Ptyxis';
        for (const name of this._bindings)
            Main.wm.allowKeybinding(name, isPtyxis ? Shell.ActionMode.NONE : Shell.ActionMode.NORMAL);
    }

    _queueClipboardShortcut(keycode) {
        this._cancelClipboardShortcut();
        const target = global.display.focus_window;
        if (!target)
            return;

        // The real Super key is still down when Mutter fires the binding.
        const deadline = GLib.get_monotonic_time() + 2_000_000;
        this._clipboardSourceId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 12, () => {
            if (global.display.focus_window !== target || Main.actionMode !== Shell.ActionMode.NORMAL ||
                GLib.get_monotonic_time() >= deadline) {
                this._clipboardSourceId = 0;
                return GLib.SOURCE_REMOVE;
            }
            if (global.get_pointer()[2] & MODIFIERS)
                return GLib.SOURCE_CONTINUE;

            this._clipboardSourceId = 0;
            const time = GLib.get_monotonic_time();
            this._keyboard.notify_key(time, CTRL_KEYCODE, Clutter.KeyState.PRESSED);
            this._keyboard.notify_key(time, keycode, Clutter.KeyState.PRESSED);
            this._keyboard.notify_key(time, keycode, Clutter.KeyState.RELEASED);
            this._keyboard.notify_key(time, CTRL_KEYCODE, Clutter.KeyState.RELEASED);
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelClipboardShortcut() {
        if (this._clipboardSourceId)
            GLib.Source.remove(this._clipboardSourceId);
        this._clipboardSourceId = 0;
    }

    _onWindowMenuKey(menu, window, event) {
        if (event.type() !== Clutter.EventType.KEY_PRESS ||
            event.get_state() & (Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD4_MASK |
                Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.META_MASK))
            return Clutter.EVENT_PROPAGATE;

        const key = event.get_key_symbol();
        if ((key === Clutter.KEY_c || key === Clutter.KEY_C ||
            key === Clutter.KEY_Cyrillic_tse || key === Clutter.KEY_Cyrillic_TSE) && window.can_close()) {
            menu.close();
            window.delete(event.get_time());
            return Clutter.EVENT_STOP;
        }
        if ((key === Clutter.KEY_x || key === Clutter.KEY_X ||
            key === Clutter.KEY_Cyrillic_softsign || event.get_key_unicode() === 'ѝ') &&
            window.can_maximize()) {
            menu.close();
            window.maximize();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _updateHistoryMenu() {
        const indicator = Main.extensionManager.lookup(HISTORY_UUID)?.stateObj?.clipboardIndicator;
        if (this._history?.indicator === indicator)
            return;
        this._disconnectHistoryMenu();
        const actor = indicator?.menu?.actor;
        if (!actor || typeof indicator._onMenuItemSelectedAndMenuClose !== 'function')
            return;

        const eventId = actor.connect('captured-event', (_actor, event) => {
            if (event.type() !== Clutter.EventType.KEY_PRESS || event.get_state() & MODIFIERS ||
                !indicator.menu.isOpen || indicator.settings.get_boolean('private-mode'))
                return Clutter.EVENT_PROPAGATE;
            const key = event.get_key_symbol();
            const focus = global.stage.get_key_focus();
            if ((key !== Clutter.KEY_Return && key !== Clutter.KEY_KP_Enter) ||
                indicator.searchEntry.get_text() ||
                (focus !== actor && focus !== indicator.searchEntry &&
                    (!focus || !indicator.searchEntry.contains(focus))))
                return Clutter.EVENT_PROPAGATE;

            const entry = indicator.currentlySelectedEntry ?? indicator.entries?.last();
            if (!entry?.menuItem)
                return Clutter.EVENT_PROPAGATE;
            indicator._onMenuItemSelectedAndMenuClose(entry.menuItem);
            return Clutter.EVENT_STOP;
        });
        const destroyId = actor.connect('destroy', () => {
            this._history = null;
        });
        this._history = {indicator, actor, eventId, destroyId};
    }

    _disconnectHistoryMenu() {
        if (!this._history)
            return;
        const {actor, eventId, destroyId} = this._history;
        this._history = null;
        actor.disconnect(eventId);
        actor.disconnect(destroyId);
    }
}
