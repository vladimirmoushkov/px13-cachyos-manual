# ASUS ProArt PX13 on CachyOS

This is the rebuild guide for the **ASUS ProArt PX13 HN7306EA** with **Ryzen AI Max+ 395 and Radeon 8060S**. The reference setup uses BIOS **314**, kernel **7.3.6-3-cachyos**, and **GNOME 51** alongside Windows. Use the sections you need to restore hardware features, work access, and developer tools. The terminal commands use Fish.

- [Windows dual boot and CachyOS baseline](#windows-dual-boot-and-cachyos-baseline)
- [Change reserved VRAM](#change-reserved-vram)
- [Restore the built-in speakers](#restore-the-built-in-speakers)
- [Enable infrared face login at GDM](#enable-infrared-face-login-at-gdm)
- [Set up OpenVPN](#set-up-openvpn)
- [Connect to Windows with FreeRDP](#connect-to-windows-with-freerdp)
- [Install the VPN Remote Desktop tray](#install-the-vpn-remote-desktop-tray)
- [Install Claude and Codex](#install-claude-and-codex)
- [Install developer tools and local AI](#install-developer-tools-and-local-ai)
- [Install Zed and add its launcher](#install-zed-and-add-its-launcher)

## Windows dual boot and CachyOS baseline

The reference installation uses **Limine**, a dedicated **4 GiB CachyOS EFI system partition** at `/boot`, a **Btrfs** root with Snapper, and a separate swap partition. Windows has its own EFI, Windows, and recovery partitions. If reinstalling from scratch, back up both systems, shrink Windows from Windows Disk Management, and use the freed space for CachyOS. Follow the CachyOS manual partitioning instructions for the drive you actually see, then boot each OS once before continuing. [CachyOS installation and dual boot](https://wiki.cachyos.org/installation/installation_on_root/) · [Limine and Windows](https://wiki.cachyos.org/installation/boot_managers/)

Check the model and software versions before following the hardware-specific steps.

```fish
cat /sys/class/dmi/id/{product_name,bios_version}
uname -r
gnome-shell --version
lsblk -e7 -o NAME,SIZE,FSTYPE,PARTLABEL,MOUNTPOINTS
```

## Change reserved VRAM

AMDGPU exposes the PX13’s firmware reservation under `uma/carveout`. The selected size takes effect at the next boot. A larger reservation leaves less RAM available to the rest of the system. [AMDGPU UMA documentation](https://docs.kernel.org/gpu/amdgpu/driver-misc.html#uma-carveout)

### Choose and apply a preset

1. Read the preset list and the selected index.

   ```fish
   cat /sys/bus/pci/devices/0000:c4:00.0/uma/carveout_options
   cat /sys/bus/pci/devices/0000:c4:00.0/uma/carveout
   ```

   | Index | Reserved VRAM on this PX13 |
   | ---: | ---: |
   | 0 | 512 MiB |
   | 1 | 1 GiB |
   | 2 | 2 GiB |
   | 3 | 4 GiB |
   | 4 | 8 GiB |
   | 5 | 16 GiB |
   | 6 | 32 GiB |
   | 7 | 64 GiB |

   Use the list your own machine returns. If its PCI address differs, find the AMDGPU path with this command and use the corresponding `device` directory for the steps below.

   ```fish
   for px13_options in /sys/class/drm/card*/device/uma/carveout_options
       printf '%s\n' "$px13_options"
       cat "$px13_options"
   end
   ```

2. Write the **index** for your chosen size. This example selects **32 GiB**.

   ```fish
   printf '6\n' | sudo tee /sys/bus/pci/devices/0000:c4:00.0/uma/carveout
   ```

3. Save your work, restart, then read the active allocation. The reference PX13 returned `32GiB` after this change. To return to 64 GiB on this BIOS, write `7` and restart again.

   ```fish
   numfmt --to=iec-i --suffix=B < /sys/bus/pci/devices/0000:c4:00.0/mem_info_vram_total
   ```

### Add the VRAM panel control to GNOME

**PX13 VRAM** shows the active reservation in the top bar. Its menu lists the firmware presets, and its check mark shows the selection for the next boot. Choosing a different size sends the request to `fwupd`, which handles administrator authorization. Save your work and restart when you are ready to apply the change.

On a fresh install, get `fwupd` with `sudo pacman -S --needed fwupd`. Download `px13-vram-gnome-51.zip` from the widget repository and open a terminal in the download folder. Install the extension, then sign out and back in so GNOME discovers it. [PX13 VRAM widget downloads](https://github.com/vladimirmoushkov/px13-vram-gnome#install)

```fish
gnome-extensions install ./px13-vram-gnome-51.zip
```

```fish
gnome-extensions enable px13-vram@local
gnome-extensions info px13-vram@local
```

Look for `State: ACTIVE` and **VRAM 32 GiB**, or your current size, in the top bar. If choosing a preset fails, verify that the firmware service lists **Dedicated Video Memory**. The terminal commands above can also set the reservation. To hide the panel control, run `gnome-extensions disable px13-vram@local`. [fwupd AMD backend](https://chromium.googlesource.com/external/github.com/fwupd/fwupd/%2B/7ccc18a1cd17509d3a611f7b4c1297b2af8db4e4) · [GNOME extension installation](https://gjs.guide/extensions/development/creating.html)

```fish
fwupdmgr --no-authenticate get-bios-settings com.amd-gpu.uma_carveout
```

## Restore the built-in speakers

**Фиктивен изход** is **Dummy Output**. On this PX13, Linux detected the SoundWire card, but a TAS2783 amp timed out during firmware transfer and the installed ALSA configuration lacked its speaker profile. The PX13 audio fix installs a patched driver through DKMS, adds the speaker profile, and configures the RT721 headset codec to stay awake. ALSA’s profile controls which devices PipeWire can use. [CachyOS issue #737](https://github.com/CachyOS/linux-cachyos/issues/737) · [PX13 audio fix](https://github.com/ftoleedo/px13-audio-fix) · [Upstream ALSA profile](https://github.com/alsa-project/alsa-ucm-conf/pull/812)

### Check the card and build requirements

Run these commands from a regular GNOME terminal. Look for `amd-soundwire`, both `1714` firmware files, and `Matching headers found`. The header check uses the currently running kernel.

```fish
cat /proc/asound/cards
ls /usr/lib/firmware/ti/audio/tas2783/1714-1-0x*.bin*
set -l px13_kernel (uname -r)
test -r "/usr/lib/modules/$px13_kernel/build/Makefile"
and echo 'Matching headers found'
```

For the stock `linux-cachyos` kernel, the matching package is `linux-cachyos-headers`. If you need to bring the kernel and headers up to date, update them together with `sudo pacman -Syu --needed linux-cachyos linux-cachyos-headers`, restart, and check the PX13 project’s compatibility notes for the kernel you now run. If the firmware is missing, check that `linux-firmware-other` is installed and current. [PX13 kernel compatibility and firmware notes](https://github.com/ftoleedo/px13-audio-fix)

### Install the fix and restart

1. Install DKMS and the build tools if needed. CachyOS uses the LLVM toolchain for this kernel build.

   ```fish
   sudo pacman -S --needed git dkms base-devel clang llvm lld
   ```

2. Check out the pinned PX13 audio fix and run its installer. The installer and DKMS module at this revision were inspected for the reference kernel. For a newer kernel, check the project’s compatibility notes and review any replacement revision before installing it. Use a fresh checkout so local edits cannot change the code you run. [Pinned PX13 audio source](https://github.com/ftoleedo/px13-audio-fix/tree/67afeea8c6e398769e7b3b8f3789867505d3c846)

   ```fish
   cd ~
   and git clone https://github.com/ftoleedo/px13-audio-fix.git px13-audio-fix
   and cd ~/px13-audio-fix
   and git switch --detach 67afeea8c6e398769e7b3b8f3789867505d3c846
   and bash ./install-durable.sh
   ```

   The installer asks for `sudo` where it needs it. A successful build prints `OK via DKMS`, and ALSA should list a `Speaker` device. If the installer reports `could not reload live`, save your work and restart. The speaker profile can appear while the old driver is still loaded.

3. After restarting into the usual CachyOS kernel, check the installed fix and play a left/right test through your current default output. In **Settings → Sound**, select **Speaker** and set a comfortable volume before running the test.

   ```fish
   bash ~/px13-audio-fix/check-audio.sh
   wpctl status
   speaker-test -D pulse -c 2 -l 1 -t wav
   ```

   The health check should report the patched module, stereo channel assignment, and a speaker sink. Listen for the left and right announcements on the corresponding speakers.

### Diagnose any remaining audio problem

- **The check says the old module is still in memory.** Run `uptime -s` to confirm the restart happened after the install. Compare the two `srcversion` values below. On this PX13 they matched after a full restart. If they still differ on a fresh boot, include these outputs with the health check so the driver loaded at boot can be traced.

  ```fish
  uname -r
  cat /sys/module/snd_soc_tas2783_sdw/srcversion
  modinfo -F srcversion snd_soc_tas2783_sdw
  modinfo -n snd_soc_tas2783_sdw
  ```

- **Dummy Output persists with the patched module loaded.** Check the current boot for the original SoundWire timeout. An error such as `FW download failed: -110` means the transfer timed out. Capture those lines and the health check for the existing issue, along with the model and kernel version. [CachyOS issue #737](https://github.com/CachyOS/linux-cachyos/issues/737)

  ```fish
  journalctl -k -b --no-pager -o cat -g 'FW download failed|trf on Slave.*failed|error playback without fw download'
  ```

- **Sound works after boot and drops after suspend.** If this recurs, the project has a separate recovery hook. Run `bash ~/px13-audio-fix/install-resume-recovery.sh` from your desktop terminal, then verify playback again after suspend and wake. [Suspend recovery instructions](https://github.com/ftoleedo/px13-audio-fix#suspendresume-s2idle-recovery)

Run `bash ~/px13-audio-fix/check-audio.sh` after kernel or ALSA updates. To undo the driver and speaker profile installation, run `bash ~/px13-audio-fix/uninstall-durable.sh` and restart. Follow the repository’s removal instructions separately if you also installed the suspend hook. [PX13 audio fix installation and removal](https://github.com/ftoleedo/px13-audio-fix#quick-install)

## Enable infrared face login at GDM

Gaze adds a face authentication option alongside the password prompt. Its GNOME extension supports GNOME 51 and has a separate switch for the boot login screen. The PX13 exposes the regular camera at `/dev/video0` and the infrared capture device at `/dev/video2`. [Gaze GNOME integration](https://gaze.gundulabs.com/main/guide/gnome.html)

### Install Gaze and enroll your face

1. In **CachyOS Package Installer**, enable AUR support and install `gaze-bin`, `gaze-gui-bin`, and `gaze-gnome-extension-bin`. Version **0.5.3** was used on the reference machine. [CachyOS Package Installer](https://blog.cachyos.org/blog/2611-november-release/) · [Gaze installation](https://gaze.gundulabs.com/main/guide/installation.html)
2. Check that the `gazed` service is running. If it is inactive, run `sudo systemctl enable --now gazed`.

   ```fish
   systemctl status gazed --no-pager
   cat /sys/class/video4linux/video2/name
   ```

3. Open **Gaze** and select **ASUS IR camera** as the infrared source. If both entries show the ASUS webcam name, use the capture device at `/dev/video2` for IR and `/dev/video0` for RGB. The reference setup uses both sources. Configure them before enrolling, so enrollment captures both. Enroll your face using the app or `gaze add-face default` in your desktop terminal. Keep liveness enabled and confirm recognition before changing GDM. [Gaze infrared camera setup](https://gaze.gundulabs.com/main/guide/configuration.html#infrared-ir-camera)

   ```fish
   gaze test
   ```

### Enable GDM login and verify it

Open **Gaze extension preferences → Behavior → GDM login screen → Enable face authentication at GDM login**, then approve the administrator prompt. If the extension is new and GNOME has yet to load its preferences, use the terminal method below. [Gaze GDM setup](https://gaze.gundulabs.com/main/guide/gnome.html#optional-enable-face-at-gdm-login)

For a fresh override, use this Fish command. If `/etc/dconf/db/gdm.d/99-gaze` already contains other settings, edit just `enable-face-authentication` under `[org/gnome/shell/extensions/gaze]` with `sudoedit`, then run `sudo dconf update`. The `printf` form also avoids Fish’s redirection error with Bash’s `<<'EOF'` syntax.

```fish
printf '%s\n' '[org/gnome/shell/extensions/gaze]' 'enable-face-authentication=true' |
    sudo tee /etc/dconf/db/gdm.d/99-gaze >/dev/null
and sudo dconf update
```

Save your work and restart. At the login screen, select your account and let Gaze match your face. After a successful face login, the journal should have a `gdm-face:session` entry for that boot.

```fish
journalctl -b --no-pager -o cat -g 'gdm-face:session'
```

If `gaze test` works but GDM only offers the password prompt, run `gaze doctor` in the desktop session and check that the GDM switch is enabled. Keep the account password available for fallback and for GNOME Keyring prompts after face login. To turn off face login at GDM, flip the same switch off or change the override to `false`, run `sudo dconf update`, and restart. [GDM troubleshooting and keyring behavior](https://gaze.gundulabs.com/main/guide/gnome.html)

### Enable face unlock in a locked session

The GDM login screen and `sudo` can use Gaze while the desktop’s lock-screen option is off. From your signed-in GNOME session, enable the extension for your user and turn on face unlock. Run these commands as your desktop user. [Gaze lock-screen setup](https://gaze.gundulabs.com/main/guide/gnome.html#enable-the-extension)

```fish
gnome-extensions enable gaze@gundulabs.com
and gsettings set org.gnome.shell.extensions.gaze enable-face-authentication true
gnome-extensions info gaze@gundulabs.com
gsettings get org.gnome.shell.extensions.gaze enable-face-authentication
```

Look for `State: ACTIVE` and `true`. Press **Super+L**, then wake the lock screen and bring up the unlock prompt to test your face. The change applies to your running GNOME session. After a fresh extension install, sign out and back in first if `gnome-extensions` cannot find Gaze.

## Set up OpenVPN

Install the OpenVPN integration for NetworkManager. Download a fresh `.ovpn` export from your VPN administrator or portal. Keep the profile private. A self-contained export can include the client certificate and private key.

```fish
sudo pacman -S --needed openvpn networkmanager-openvpn
```

### Import the OpenVPN profile

1. Try `nmcli connection import type openvpn file /path/to/profile.ovpn` with your own export. Use the connection name that `nmcli` prints. Some exports, including Sophos profiles, use `route remote_host`, which NetworkManager's OpenVPN importer cannot represent. Ask your administrator to confirm the route can be omitted for this connection before using the workaround. [OpenVPN route directives](https://openvpn.net/community-docs/community-articles/openvpn-2-7-manual/) · [NetworkManager nmcli commands](https://networkmanager.dev/docs/api/latest/nmcli.html)
2. For a self-contained export, replace `YOUR-EXPORT.ovpn` with the actual filename and run this block from Fish. It uses a private temporary directory and removes the working copy when the import succeeds, fails, or is interrupted. If the export references separate certificate or key files, ask for a NetworkManager-compatible export so their paths remain valid.

   ```fish
   set -l vpn_export (xdg-user-dir DOWNLOAD)'/YOUR-EXPORT.ovpn'
   bash -c '
       set -eu
       umask 077
       work=$(mktemp -d "${XDG_RUNTIME_DIR:-${TMPDIR:-/tmp}}/openvpn-import.XXXXXXXX")
       profile="$work/${work##*/}.ovpn"
       cleanup() {
           rm -f -- "$profile"
           rmdir -- "$work"
       }
       trap cleanup EXIT
       trap "exit 129" HUP
       trap "exit 130" INT
       trap "exit 143" TERM
       sed -E "/^[[:space:]]*route[[:space:]]+remote_host([[:space:]]|$)/s/^/# /" \
           "$1" > "$profile"
       nmcli connection import type openvpn file "$profile"
   ' bash "$vpn_export"
   ```

3. Set the VPN username and connect. Set `vpn_connection` to the name printed by `nmcli`. The workaround gives each imported profile a distinct name so its extracted key files have distinct names. Enter your password and the current code when prompted, using a separate authenticator for a company account.

   ```fish
   set -l vpn_connection 'YOUR_CONNECTION_NAME'
   set -l vpn_user 'YOUR_VPN_USERNAME'
   nmcli connection modify "$vpn_connection" \
       vpn.user-name "$vpn_user" \
       +vpn.data "username=$vpn_user"
   and nmcli --ask connection up "$vpn_connection"
   ```

### Manage the imported key

NetworkManager's OpenVPN importer extracts inline certificates and keys as separate files. Current releases use `~/.local/share/networkmanagement/certificates/nm-openvpn/` by default and honor `XDG_DATA_HOME` or `NM_CERT_PATH`. Older releases can use `~/.cert/nm-openvpn/`. Run `nmcli -g vpn.data connection show 'YOUR_CONNECTION_NAME'` locally to find the actual `ca`, `cert`, and `key` paths. Keep the client private key readable only to its owner. The imported connection needs those files for later sign-ins. [NetworkManager OpenVPN importer](https://github.com/NetworkManager/NetworkManager-openvpn/blob/main/properties/import-export.c) · [Certificate directory selection](https://github.com/NetworkManager/NetworkManager-openvpn/blob/main/shared/nm-utils/nm-vpn-plugin-utils.c)

Keep the original export in private storage or remove it after a successful connection if you can obtain a fresh export. When retiring a connection, record its imported key paths locally, disconnect it, and delete the connection. Remove only the files you confirmed belong exclusively to that retired profile. If an earlier import left a temporary export, remove the exact copy you created after verifying the active profile uses the extracted files. Keep exports, keys, and VPN metadata out of public logs and repositories.

### Configure an approved split tunnel

Use these settings only when the VPN administrator provides a split-tunnel policy that permits local default routing and DNS. Disconnect the profile if it is active. Replace `YOUR_APPROVED_SUBNET/CIDR` with the approved network and use the administrator's DNS settings if the connection needs internal DNS. [NetworkManager route and DNS settings](https://networkmanager.dev/docs/api/latest/nm-settings-nmcli.html)

```fish
set -l vpn_connection 'YOUR_CONNECTION_NAME'
set -l vpn_subnet 'YOUR_APPROVED_SUBNET/CIDR'
nmcli connection modify "$vpn_connection" \
    ipv4.never-default yes \
    ipv4.ignore-auto-routes yes \
    ipv4.ignore-auto-dns yes \
    ipv4.routes "$vpn_subnet" \
    ipv6.never-default yes \
    ipv6.ignore-auto-routes yes \
    ipv6.ignore-auto-dns yes \
    ipv6.routes ''
and nmcli --ask connection up "$vpn_connection"
```

Check that the VPN is active and that route lookups match the approved policy. With the split tunnel above, the approved host should use the VPN interface and the public IP should use your normal network.

```fish
nmcli -f NAME,TYPE,DEVICE connection show --active
ip route get YOUR_APPROVED_HOST_IP
ip route get 1.1.1.1
```

## Connect to Windows with FreeRDP

Install FreeRDP 3.33.1 or a later security-updated build. Connect the VPN first if the Windows host is reachable only through it. Install and start PC/SC only if an approved workflow needs smart cards. [FreeRDP certificate fix](https://github.com/FreeRDP/FreeRDP/security/advisories/GHSA-jq25-3374-4262) · [FreeRDP WebAuthn fix](https://github.com/FreeRDP/FreeRDP/security/advisories/GHSA-52rf-pppx-qm55)

```fish
sudo pacman -Syu --needed freerdp remmina python xdg-utils
sdl-freerdp3 /version
```

### Restore the browser sign-in helper and launcher

For an approved Entra ID login, use the browser helper supplied by your FreeRDP package or administrator. If you already have reviewed local copies of `freerdp-xdg-aad-helper` and `freerdp-aad-handler`, restore them to `~/.local/libexec/freerdp` and restore `~/.local/share/applications/freerdp-aad-handler.desktop`. Make the scripts executable and ensure the desktop file’s `Exec=` points to the absolute path of the restored handler followed by `%u`. Register the handler from your desktop session. [FreeRDP authentication documentation](https://github.com/FreeRDP/FreeRDP/wiki/FAQ#connect-to-azure-virtual-desktop-avd)

```fish
chmod 700 ~/.local/libexec/freerdp/freerdp-{xdg-aad-helper,aad-handler}
xdg-mime default freerdp-aad-handler.desktop x-scheme-handler/ms-appx-web
xdg-mime query default x-scheme-handler/ms-appx-web
```

Test with the approved DNS hostname, account, and a server certificate trusted by your system. `/cert:deny` aborts when verification fails. If the administrator supplies the exact SHA-256 server certificate fingerprint through a separate trusted channel, use `/cert:deny,fingerprint:sha256:YOUR_VERIFIED_SHA256_HEX` in both examples. Use 64 hex digits. Ask the administrator to verify a new fingerprint after certificate rotation. Complete the browser sign-in and let it hand the callback back to FreeRDP. [FreeRDP command-line options](https://github.com/FreeRDP/FreeRDP/wiki/CommandLineInterface)

If you used the earlier trust-on-first-use example, move its cached certificate for this host and port out of FreeRDP's trust store before reconnecting. The default FreeRDP 3 location is `~/.config/freerdp/server/YOUR_WINDOWS_HOST_3389.pem`. Use the actual hostname and port, and check `$XDG_CONFIG_HOME/freerdp/server/` if you set a custom configuration directory. Move only the entry you need to reverify. [FreeRDP certificate store](https://github.com/FreeRDP/FreeRDP/blob/3.33.1/libfreerdp/crypto/certificate_store.c)

```fish
sdl-freerdp3 \
    /v:YOUR_WINDOWS_HOST \
    /u:YOUR_ENTRA_ACCOUNT \
    /sec:aad \
    /azure:auth-helper:$HOME/.local/libexec/freerdp/freerdp-xdg-aad-helper \
    /cert:deny /dynamic-resolution -clipboard
```

For a GNOME shortcut, save this template as `~/.local/share/applications/remote-desktop.desktop`. If you already have `work-rdp.desktop` from an earlier version of this guide, use this template to update that file. Replace the host, account, and helper path and keep `Exec=` on one line. The example opens fullscreen at the PX13 display scale.

```ini
[Desktop Entry]
Type=Application
Name=Remote Desktop
Exec=/usr/bin/sdl-freerdp3 /v:YOUR_WINDOWS_HOST /u:YOUR_ENTRA_ACCOUNT /sec:aad /azure:auth-helper:/home/YOUR_USER/.local/libexec/freerdp/freerdp-xdg-aad-helper /cert:deny /dynamic-resolution /scale-desktop:175 /scale-device:180 -clipboard /f
Icon=org.remmina.Remmina
Terminal=false
```

Press **Super** and search for **Remote Desktop** to launch it. To check the file, run `desktop-file-validate ~/.local/share/applications/remote-desktop.desktop` if `desktop-file-utils` is installed.

Enable redirection individually when your administrator approves it and the session needs it. Use `+clipboard` in place of `-clipboard` to allow clipboard sharing. Use `/smartcard` or `/tune:FreeRDP_RedirectWebAuthN:TRUE` only when the remote session needs that device or channel. Local keys used by the browser for initial Entra sign-in can stay local.

### Check Windows drive redirection policy

If an approved shared folder fails to appear, check this registry value inside the remote Windows session. A value of `0x1` indicates administrator policy blocks drive redirection. Ask the Windows administrator for an approved transfer method. [Microsoft drive redirection policy](https://learn.microsoft.com/en-us/windows/client-management/mdm/policy-csp-remotedesktopservices#donotallowdriveredirection)

```powershell
reg query "HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" /v fDisableCdm
```

## Install the VPN Remote Desktop tray

**VPN Remote Desktop** puts **Connect VPN** and **Connect RDP** in the GNOME 51 top bar. Its split tunnel routes traffic to the configured Windows desktop. Use the NetworkManager profile above when you need approved access to additional hosts. [VPN Remote Desktop for GNOME](https://github.com/vladimirmoushkov/vpn-rdp-gnome)

1. Download the CachyOS and Arch `x86_64.pkg.tar.zst` asset from v0.5.3 or newer and verify its signed build attestation using the release's instructions. Use the downloaded file’s exact name in the command below. The package includes the extension and Entra browser helper. [CachyOS and Arch package](https://github.com/vladimirmoushkov/vpn-rdp-gnome/releases)

   ```fish
   cd (xdg-user-dir DOWNLOAD)
   sudo pacman -U ./vpn-rdp-gnome-0.5.3-1-x86_64.pkg.tar.zst
   ```

2. Enable the extension from your GNOME desktop terminal. If GNOME has yet to discover it, sign out and back in, then run the commands again. Look for `State: ACTIVE` and the VPN icon in the top bar.

   ```fish
   gnome-extensions enable vpn-rdp-gnome@vladimirmoushkov.github.io
   gnome-extensions info vpn-rdp-gnome@vladimirmoushkov.github.io
   ```

3. Open **VPN Remote Desktop** from the app grid or choose **Preferences** in the tray. In **General**, save the Windows hostname or VPN IP. Enter the registered hostname for Microsoft Entra. Saving both fields can prompt for administrator authorization to add the mapping to `/etc/hosts`. [Host and VPN setup](https://github.com/vladimirmoushkov/vpn-rdp-gnome#connect)
4. In **VPN**, select the original `.ovpn` export and enter your VPN username. The tray imports the profile and sets up the route. Use the NetworkManager prompt for your password and the current code from your separate authenticator. [VPN sign-in options](https://github.com/vladimirmoushkov/vpn-rdp-gnome#connect)
5. In **Remote Desktop**, choose **Classic Windows** or **Microsoft Entra** and set the account and port. Choose **Connect VPN** first. Once the desktop is reachable, choose **Connect RDP** and complete any browser sign-in. The two buttons also let you verify which stage is failing. [RDP connection flow](https://github.com/vladimirmoushkov/vpn-rdp-gnome#connect)

## Install Claude and Codex

### Claude Code in the terminal

Install the `claude-code` package from the CachyOS repository. Verify the binary, open a project directory, then run `claude` and sign in when prompted. [Claude Code setup](https://code.claude.com/docs/en/setup)

```fish
sudo pacman -Syu --needed claude-code
claude --version
```

### Claude Desktop with Extra

In **CachyOS Package Installer**, enable AUR support and install `claude-desktop-extra`. This is the community package of Claude Desktop with the Linux **Settings → Extra** features. Press **Super**, search for **Claude**, and open it. The installed launcher already uses `claude-desktop`. [Claude Desktop Extra installation](https://github.com/patrickjaja/claude-desktop-extra#quick-install)

```fish
pacman -Q claude-desktop-extra
```

### ChatGPT Desktop and Codex

The CachyOS package used here is `chatgpt-desktop-bin`. Install it, then open **ChatGPT** in GNOME and sign in to use Codex. The package also ships a Codex binary at `/usr/lib/chatgpt/resources/codex`. For a separate terminal installation that provides `codex` on your regular shell path, use the official Codex CLI installation instructions. [CachyOS desktop package](https://dashboard.cachyos.org/package/cachyos/x86_64/chatgpt-desktop-bin) · [ChatGPT on Linux](https://learn.chatgpt.com/docs/linux/linux-app) · [Codex CLI](https://learn.chatgpt.com/docs/codex/cli)

```fish
sudo pacman -Syu --needed chatgpt-desktop-bin
pacman -Q chatgpt-desktop-bin
/usr/lib/chatgpt/resources/codex --version
```

## Install developer tools and local AI

### Node.js and terminal utilities

The setup added Node.js, `htop` for process monitoring, and Midnight Commander (`mc`) for terminal file browsing.

```fish
sudo pacman -S --needed nodejs htop mc
node --version
command -v htop mc
```

### Docker Compose and Buildx

Install Docker Engine and both plugins, start the service, and test it. The test downloads a small image. [Docker Engine Linux setup](https://docs.docker.com/engine/install/linux-postinstall/)

```fish
sudo pacman -Syu --needed docker docker-compose docker-buildx
sudo systemctl enable --now docker.service
sudo docker run --rm hello-world
docker compose version
docker buildx version
```

To reproduce the passwordless setup, add your user to the `docker` group. Membership gives root-equivalent control of the host. Sign out and back in, then rerun `docker run --rm hello-world` as your user. [Docker group permissions](https://docs.docker.com/engine/install/linux-postinstall/#manage-docker-as-a-non-root-user)

```fish
sudo usermod -aG docker "$USER"
```

### .NET and ASP.NET Core

Install the SDK, ASP.NET Core runtime, and targeting pack. The reference machine reported SDK **10.0.114** and runtime **10.0.14**. [Arch .NET packages](https://archlinux.org/packages/extra/x86_64/dotnet-core/)

```fish
sudo pacman -Syu --needed dotnet-sdk aspnet-runtime aspnet-targeting-pack
dotnet --list-sdks
dotnet --list-runtimes
```

### llama.cpp with Vulkan

Install `llama-cpp`, the Vulkan backend, and Mesa’s Radeon Vulkan driver. Check that `llama-cli` lists the Radeon device from a desktop terminal. [llama.cpp build backends](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md#vulkan)

```fish
sudo pacman -Syu --needed llama-cpp ggml-vulkan vulkan-radeon vulkan-tools
llama-cli --list-devices
```

The local server command used the **Qwen3.8 27B Q4_K_M** model and listened on loopback. Run it on demand. The first start downloads the model. If allocation fails, reduce the context size with `-c` or the number of offloaded layers with `-ngl`. [Model files](https://huggingface.co/ggml-org/Qwen3.8-27B-GGUF) · [llama.cpp server options](https://github.com/ggml-org/llama.cpp/tree/master/tools/server)

```fish
llama-server \
    -hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M \
    -ngl 999 -c 32768 -fa on \
    --host 127.0.0.1 --port 8080
```

Once the model loads, open `http://127.0.0.1:8080` locally or check it from another terminal.

```fish
curl -fsS http://127.0.0.1:8080/health
```

The upstream `llama.app` installer is another way to get the unified `llama` command. The Vulkan setup above uses the CachyOS packages and their `llama-cli` and `llama-server` commands. [Upstream llama.cpp installation](https://llama.app/docs/installation)

## Install Zed and add its launcher

Run the official installer as your normal user. It installs the editor and creates the FreeDesktop launcher at `~/.local/share/applications/dev.zed.Zed.desktop`. [Zed installation](https://zed.dev/docs/installation) · [Zed launcher setup](https://zed.dev/docs/linux)

```fish
curl -f https://zed.dev/install.sh | sh
```

### Open Zed from GNOME

Press **Super**, search for **Zed**, and open it. To pin it, right-click **Zed** and choose **Pin to Dash** (**Добавяне в „Любими“**). If search has trouble finding it, check that the installed file points to the executable and PNG icon in `~/.local/zed.app`. The launcher uses absolute paths, so GNOME can open Zed before you add it to Fish’s `PATH`. [GNOME application launcher](https://help.gnome.org/gnome-help/shell-apps-open.html)

```fish
rg '^(Name|TryExec|Exec|Icon)=' ~/.local/share/applications/dev.zed.Zed.desktop
```

### Run Zed from Fish

Add the installer’s bin directory to your Fish path if you want the `zed` command in the terminal.

```fish
fish_add_path -U ~/.local/bin
zed --version
```

### Put a shortcut on the desktop

Install and enable **Desktop Icons NG (DING)** if you want an icon on the wallpaper. Then copy the existing launcher into the desktop directory. `xdg-user-dir` handles localized paths such as `~/Плот`. Right-click the copied icon and choose **Allow Launching**. [Desktop Icons NG for GNOME](https://extensions.gnome.org/extension/2087/desktop-icons-ng-ding/)

```fish
set -l zed_desktop (xdg-user-dir DESKTOP)
install -m 755 ~/.local/share/applications/dev.zed.Zed.desktop "$zed_desktop/Zed.desktop"
```
