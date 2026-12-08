# Keyboard shortcuts on CachyOS GNOME 51

| Shortcut | Action |
| --- | --- |
| **Super+C / Super+V** | Copy and paste in the focused app. Release Super to complete the shortcut in apps that use Ctrl+C and Ctrl+V. |
| **Super+A** in Ptyxis | Select all in the terminal. |
| **Alt+V**, then **Enter** | Open clipboard history and paste the most recent item while the search box is empty. |
| **Alt+Space**, then **C** | Close the window through its GNOME window menu. |
| **Alt+Space**, then **X** | Maximize the window through the same menu. |

## Set up the shortcuts

Build and install the PX13 Keyboard Shortcuts extension from this repository in your GNOME user session. Run these commands from the repository root. If you have an older copy installed, use `gnome-extensions install --force` when you install the new bundle.

```fish
set -l bundle_dir (mktemp -d)
if test -n "$bundle_dir"
    gnome-extensions pack --out-dir "$bundle_dir" keyboard-shortcuts
    and gnome-extensions install "$bundle_dir/px13-keyboard-shortcuts@local.shell-extension.zip"
end
```

Enable **PX13 Keyboard Shortcuts** in the Extensions app or run `gnome-extensions enable px13-keyboard-shortcuts@local`. On a new installation, sign out and back in first if the extension is missing from the list. To undo the desktop changes, switch it off or run `gnome-extensions disable px13-keyboard-shortcuts@local`.

In **Ptyxis → Preferences → Shortcuts**, set **Copy to Clipboard** to **Super+C**, **Paste from Clipboard** to **Super+V**, and **Select All** to **Super+A**. The GNOME extension lets Ptyxis handle these directly. If GNOME's notification list uses **Super+V**, go to **Settings → Keyboard → View and Customize Shortcuts → System**, find **Show the notification list**, and move it to **Super+M** or another free shortcut. [GNOME keyboard settings](https://help.gnome.org/gnome-help/keyboard-shortcuts-set.html)

## Set up clipboard history

Install **Clipboard History with Images**. In its preferences, enable keyboard shortcuts, set **Open the clipboard history** to **Alt+V**, and enable **Save images copied to the clipboard** and **Paste on selection**. The extension records PNG images and shows thumbnails. [Clipboard History with Images](https://gitlab.com/linuxitos/clipboard-history-with-images)

Use **Alt+V → Enter** for the most recent item or pick an older item in the popup. Use **Super+V** to paste whatever is already on the clipboard without opening the history. To test image paste, copy a screenshot to the clipboard and paste it into an app that accepts inline images. If an app ignores the history popup's automatic paste, select the image and use **Super+V** to paste it from the clipboard. The history is stored locally. Turn on **Private mode** to pause recording.
