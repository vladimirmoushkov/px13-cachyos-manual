# PX13 development and work access

Start with the [minimum PX13 setup](README.md#level-1--minimum-px13-setup), then choose the sections you need. The terminal commands use Fish unless marked Bash.

- [Set up OpenVPN](#set-up-openvpn)
- [Connect to Windows with FreeRDP](#connect-to-windows-with-freerdp)
- [Install the VPN Remote Desktop tray](#install-the-vpn-remote-desktop-tray)
- [Install developer tools](#install-developer-tools)
- [Install Zed and add its launcher](#install-zed-and-add-its-launcher)
- [Install Claude and Codex](#install-claude-and-codex)
- [Set up local dictation with Hex](#set-up-local-dictation-with-hex)
- [Add local LLM capabilities](#add-local-llm-capabilities)
  - [Add Looped Qwen 4 to OpenCode](#add-looped-qwen-4-to-opencode)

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

## Install developer tools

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

## Set up local dictation with Hex

Install Hex from the AUR and add `wl-clipboard` for GNOME Wayland. The `hex-bin` package lists it as optional, so installing Hex alone can leave `wl-copy` missing. Use your AUR helper or install `hex-bin` through CachyOS Package Installer with AUR support. [Hex Linux installation](https://github.com/anomalyco/hex/blob/v3.7.0/docs/linux.md#aur) · [Wayland paste requirements](https://github.com/anomalyco/hex/blob/v3.7.0/docs/linux.md#native-wayland-requirements)

```fish
sudo pacman -S --needed wl-clipboard
and yay -S hex-bin
and command -v wl-copy wl-paste
```

Open **Hex** in GNOME, download a speech model, and choose your language. For Bulgarian, select **Whisper Large v3 Turbo** and **Bulgarian**. Focus a blank document in GNOME Text Editor, hold the dictation shortcut, speak a short sentence, and release it. New GNOME setups use **Ctrl+Alt+Space** by default. Check **General** in Hex for your assigned shortcut. Approve GNOME’s keyboard-control request when Hex first pastes. [Hex shortcuts on GNOME](https://github.com/anomalyco/hex/blob/v3.7.0/docs/linux.md#shortcuts)

If the recording animation moves but no text appears, check **History** in Hex and run `command -v wl-copy`. In the PX13 test with Hex 3.7.0, recording and transcription completed while the paste failed with `wl-copy is not installed`. After installing `wl-clipboard`, the next dictation appeared in History and Hex reported sending the paste. Some models show the final text only after you stop recording.

If dictation works in Text Editor and you need it in a terminal that accepts **Ctrl+Shift+V**, enable **Labs → Terminal paste shortcut** in Hex and assign a separate dictation key. For Ptyxis with custom shortcuts, check its configured paste key in the [keyboard shortcuts guide](keyboard-shortcuts/README.md). [Hex clipboard and terminal paste](https://github.com/anomalyco/hex/blob/v3.7.0/docs/linux.md#L651-L658)

## Add local LLM capabilities

The reference setup uses the Ryzen AI Max+ 395, Radeon 8060S with 32 GiB of reserved VRAM, Unsloth’s Qwen 4 35B-A3B `UD-Q8_K_XL`, and OpenCode Desktop 2.4.5. The Q8 model shards total about 62 GB on disk. Allow extra disk space for the build and system RAM for the CPU-side tensors. If you already have the plain Q8 service on port 8080, go directly to [Add Looped Qwen 4 to OpenCode](#add-looped-qwen-4-to-opencode). If memory is tight, [try a smaller model](#try-a-smaller-model-first) or bring up the plain service at a 32K context. [PX13 VRAM settings](README.md#change-reserved-vram) · [Unsloth Q8 GGUF files](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/UD-Q8_K_XL)

### Build llama.cpp with Vulkan

The Qwen 4 example uses a Vulkan build of llama.cpp that supports the Qwen 4 model format. The commands pin the reference revision. If you already built that revision or have a newer compatible build, use your existing binary and adjust the path in the service. Run the clone command in a fresh directory. [Qwen 4 support in llama.cpp](https://github.com/ggml-org/llama.cpp/pull/33626) · [Reference revision](https://github.com/ggml-org/llama.cpp/commit/489b7443e8611f256bef3bdd0d3344ec4510060d) · [Vulkan build instructions](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md#vulkan)

```fish
sudo pacman -Syu --needed base-devel git cmake ninja curl jq openssl \
    vulkan-headers vulkan-icd-loader vulkan-radeon vulkan-tools shaderc spirv-headers

mkdir -p ~/src
git clone https://github.com/ggml-org/llama.cpp.git ~/src/llama.cpp
and git -C ~/src/llama.cpp switch --detach 489b7443e8611f256bef3bdd0d3344ec4510060d
and cmake -S ~/src/llama.cpp -B ~/src/llama.cpp/build -G Ninja \
    -DCMAKE_BUILD_TYPE=Release -DGGML_VULKAN=ON
and cmake --build ~/src/llama.cpp/build --parallel 8 --target llama-server
and ~/src/llama.cpp/build/bin/llama-server --list-devices
```

Look for the Radeon 8060S in the Vulkan device list. The service example uses `Vulkan0`. Use the device ID from your own output if it differs.

### Download both Qwen 4 model files

The download can resume a partial file. Keep both shards in the same directory and pass the first one to llama.cpp. If you already downloaded these exact files, use their existing location. The earlier plain setup also works with `UD-Q6_K_XL` if you keep its matching model path. [Unsloth Q8 files](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/UD-Q8_K_XL) · [Unsloth Q6 files](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/UD-Q6_K_XL) · [CPU embedding table](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/blob/main/engram/README.md)

```fish
set -l qwen_dir ~/models/Qwen4-35B-A3B-Q8
set -l qwen_source https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q8_K_XL
mkdir -p "$qwen_dir"
for shard in 00001 00002
    set -l filename "Qwen4-35B-A3B-UD-Q8_K_XL-$shard-of-00002.gguf"
    curl -fL -C - --retry 5 -o "$qwen_dir/$filename" "$qwen_source/$filename"
    or break
end
```

### Run Qwen 4 as an on-demand user service

Create the service directory and a private API key file. The examples share this file between llama.cpp and OpenCode. If you already have a key file at this path, the command keeps it.

```fish
mkdir -p ~/.config/systemd/user
install -d -m 700 ~/.config/qwen4
and bash -c 'umask 077; set -o noclobber
    if [ ! -e "$1" ]; then
        key=$(openssl rand -hex 32) && printf "%s\n" "$key" > "$1"
    fi' \
    bash "$HOME/.config/qwen4/api-key"
```

Save the following as `~/.config/systemd/user/qwen4.service`. Stop an existing server on port 8080 before starting this one. The example uses one inference slot and a 131,072-token context. The tensor override keeps Qwen 4’s large embedding table on the CPU side. If startup runs out of memory, try `-c 32768` and set the OpenCode model’s context limit to match. [llama.cpp server options](https://github.com/ggml-org/llama.cpp/tree/master/tools/server) · [Qwen 4 embedding table](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/blob/main/engram/README.md)

```ini
[Unit]
Description=Qwen 4 Local Inference Server

[Service]
Type=simple
ExecStart=%h/src/llama.cpp/build/bin/llama-server \
    -m %h/models/Qwen4-35B-A3B-Q8/Qwen4-35B-A3B-UD-Q8_K_XL-00001-of-00002.gguf \
    --device Vulkan0 -ngl 999 -c 131072 -np 1 -fa on --jinja \
    -ot per_layer_token_embd=CPU --load-mode mmap --lazy-mode on \
    -b 2048 -ub 2048 --reasoning-effort high \
    --temp 1.0 --top-p 0.95 --top-k 20 --min-p 0 \
    --host 127.0.0.1 --port 8080 --alias qwen4 \
    --api-key-file %h/.config/qwen4/api-key
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
```

Start the service on demand. Wait for the health check to return `{"status":"ok"}`. The second request checks that the authenticated API lists the `qwen4` alias. The endpoint stays on the loopback interface. [llama.cpp health endpoint](https://github.com/ggml-org/llama.cpp/tree/master/tools/server#get-health-returns-health-check-result)

```fish
systemctl --user daemon-reload
systemctl --user start qwen4.service
curl --noproxy '*' -fsS http://127.0.0.1:8080/health
printf 'Authorization: Bearer %s\n' (string trim < ~/.config/qwen4/api-key) |
    curl --noproxy '*' -fsS -H @- http://127.0.0.1:8080/v1/models |
    jq -r '.data[].id'
```

Use `systemctl --user stop qwen4.service` to unload the model when you finish. Use `systemctl --user restart qwen4.service` after changing its settings or key. If startup fails, run `journalctl --user -u qwen4.service -n 50 --no-pager` and check for a missing shard, a Vulkan device mismatch, a memory allocation failure, or another listener on port 8080. Run `systemctl --user enable qwen4.service` only if you want the model to load at every login.

### Add a GNOME launcher

Create `~/.local/share/applications` if needed and save the following as `qwen4.desktop` in that directory. Find **Qwen 4 Local Server** in GNOME’s app grid. Right-click its icon to stop the server, restart it, or open the local web UI after the model has loaded. The web UI can ask for the API key. [GNOME application launchers](https://help.gnome.org/gnome-help/shell-apps-open.html)

```ini
[Desktop Entry]
Type=Application
Name=Qwen 4 Local Server
Comment=Start the local Qwen 4 inference service
Exec=/usr/bin/systemctl --user start qwen4.service
Icon=applications-development
Terminal=false
Categories=Development;
Actions=Stop;Restart;Chat;

[Desktop Action Stop]
Name=Stop Qwen 4
Exec=/usr/bin/systemctl --user stop qwen4.service

[Desktop Action Restart]
Name=Restart Qwen 4
Exec=/usr/bin/systemctl --user restart qwen4.service

[Desktop Action Chat]
Name=Open Web Chat
Exec=/usr/bin/xdg-open http://127.0.0.1:8080
```

### Connect OpenCode Desktop or CLI

Install OpenCode **2.x**. The official download page provides a Linux x64 Desktop AppImage and separate CLI installation options. Desktop and CLI can share your global config. Merge the `local` provider into the top-level `providers` object of your existing `~/.config/opencode/opencode.json` or `opencode.jsonc`. This model entry supports text and tool calls. If you already have a provider named `local`, merge the model or pick a distinct provider ID. [OpenCode downloads](https://opencode.ai/docs/) · [OpenCode model configuration](https://opencode.ai/docs/models/) · [Reading keys from files](https://opencode.ai/docs/config/#files)

```json
{
  "$schema": "https://opencode.ai/config.json",
  "providers": {
    "local": {
      "name": "Local — Strix Halo",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "http://127.0.0.1:8080/v1",
        "apiKey": "{file:~/.config/qwen4/api-key}"
      },
      "models": {
        "qwen4": {
          "modelID": "qwen4",
          "name": "Qwen 4 35B-A3B (UD-Q8_K_XL)",
          "capabilities": {
            "tools": true,
            "input": ["text"],
            "output": ["text"]
          },
          "limit": {
            "context": 131072,
            "output": 16384
          }
        }
      }
    }
  }
}
```

Start Qwen, then select **Local — Strix Halo → Qwen 4 35B-A3B (UD-Q8_K_XL)** in the model picker. In the CLI, use `/models` or select `local/qwen4` directly. OpenCode can keep the model in the picker while the service is stopped. Start the service and check `/health` if the model is listed but a request fails. [OpenCode CLI](https://opencode.ai/docs/cli/) · [OpenCode model selection](https://opencode.ai/docs/models/)

```fish
opencode --model local/qwen4
```

Test both generation and tool calling in a scratch directory with a synthetic file. The reference setup was verified with a plain reply and a successful OpenCode file read.

```fish
set -l qwen_check (mktemp -d)
test -n "$qwen_check"
and printf '%s\n' PX13_LOCAL_OK > "$qwen_check/verification.txt"
and cd "$qwen_check"
and opencode run --model local/qwen4 \
    'Use the read tool on verification.txt and return its only line. Keep the file unchanged.'
```

Look for OpenCode’s read-tool event and the reply `PX13_LOCAL_OK`. On the CachyOS `opencode-desktop-bin` 2.4.5 package, the bundled CLI is also available as `/usr/lib/opencode-desktop/opencode-cli`. Use that path with `--standalone` before `run` if you installed only that Desktop package.

### Add Looped Qwen 4 to OpenCode

Keep `qwen4.service` on `127.0.0.1:8080` as the plain Q8 fallback. The optional `qwen4-loop.service` uses the same two Unsloth shards and serves alias `qwen4` on `127.0.0.1:8081` with its own API key. The looped build is experimental. This setup uses three passes, LoopCD `0`, and standard decoding with MTP disabled. [Pinned release](https://github.com/internet-projects/looped-qwen4/releases/tag/llama-4066b9d-loop5) · [GGUF options and limits](https://github.com/internet-projects/looped-qwen4/blob/llama-4066b9d-loop5/README-gguf.md)

#### Install the pinned Vulkan build

In Bash, run the following block with `curl`, `unzip`, and `sha256sum` installed. It checks the Linux x64 Vulkan archive and its bundled v2.2 adapter, revision `bdabe89e`. The release binary identifies itself as `1.1.1-dev`, commit `4066b9d`. [Release asset checksums](https://github.com/internet-projects/looped-qwen4/releases/expanded_assets/llama-4066b9d-loop5)

```bash
(
    set -eu
    release=llama-4066b9d-loop5
    loop_dir="$HOME/.local/opt/looped-qwen4/$release"
    archive=looped-qwen4-llama-linux-x64-vulkan.zip
    download_dir=$(mktemp -d)
    trap 'rm -r -- "$download_dir"' EXIT
    cd "$download_dir"
    curl -fL --retry 3 -o "$archive" \
        "https://github.com/internet-projects/looped-qwen4/releases/download/$release/$archive"
    printf '%s  %s\n' 4c4032ea06cc61fc002e9b10eeec2743957c96d70c96c2f3aaf48576e5b4f168 "$archive" |
        sha256sum --check
    mkdir -p "$loop_dir"
    unzip -oq "$archive" -d "$loop_dir"
    cd "$loop_dir"
    printf '%s  %s\n' a9388bb7be806a0546b0605c7af93645a4a04b32b22c8593b1c96d9e37136dd0 looped-qwen4-loop.gguf |
        sha256sum --check
    ./llama-server --version
    ./llama-server --list-devices
)
```

Look for the Radeon 8060S and use its device ID in the looped unit. Compare the existing service and the pinned binary’s help on your machine. The pinned release supports Vulkan offload, the tensor override, memory mapping and lazy loading, batch and microbatch size, and the loop and reasoning flags below. If you have additional flags in the plain service, check them before copying them over. Check that both Q8 shards are in the same directory and pass only `00001-of-00002.gguf` to `-m`.

```fish
systemctl --user cat qwen4.service |
    sed -E 's/(--api-key([[:space:]]+|=))[^[:space:]]+/\1[redacted]/g'
~/.local/opt/looped-qwen4/llama-4066b9d-loop5/llama-server --help
ls -lh ~/models/Qwen4-35B-A3B-Q8/*.gguf
```

#### Install the on-demand unit and switch command

Create a separate key and the directories for the user units. The Bash block keeps an existing loop key. Keep both services on loopback and use the key files locally.

```bash
install -d -m 700 ~/.config/qwen4
mkdir -p ~/.config/systemd/user/qwen4.service.d ~/.local/bin
(
    set -e -o noclobber
    umask 077
    key_file="$HOME/.config/qwen4/loop-api-key"
    if [[ ! -e $key_file ]]; then
        key=$(openssl rand -hex 32)
        printf '%s\n' "$key" > "$key_file"
    fi
)
```

Save this as `~/.config/systemd/user/qwen4-loop.service`. Start with a 65,536-token context for the smoke test. The engram override keeps `per_layer_token_embd` on the CPU side. The two batch values come from the plain Q8 setup. Use `Vulkan0` if it is the Radeon 8060S in your device list.

```ini
[Unit]
Description=Looped Qwen 4 Local Inference Server
After=qwen4.service

[Service]
Type=simple
ExecCondition=%h/.local/bin/qwen4-switch --guard qwen4.service
ExecStart=%h/.local/opt/looped-qwen4/llama-4066b9d-loop5/llama-server \
    -m %h/models/Qwen4-35B-A3B-Q8/Qwen4-35B-A3B-UD-Q8_K_XL-00001-of-00002.gguf \
    --loop-file %h/.local/opt/looped-qwen4/llama-4066b9d-loop5/looped-qwen4-loop.gguf \
    --loop 3 --loop-cd 0 --spec-type none \
    --device Vulkan0 -ngl 999 -c 65536 -np 1 -fa on --jinja \
    -ot per_layer_token_embd=CPU --load-mode mmap --lazy-mode on -b 2048 -ub 2048 \
    --reasoning-effort xhigh --reasoning-budget 24576 -n 32768 \
    --temp 1.0 --top-p 0.95 --top-k 20 --min-p 0 \
    --host 127.0.0.1 --port 8081 --alias qwen4 --slots \
    --api-key-file %h/.config/qwen4/loop-api-key
```

Save this drop-in as `~/.config/systemd/user/qwen4.service.d/10-single-model.conf`. The plain service keeps its existing binary, model, settings, and port. The start guards let a direct start, including the GNOME launcher, proceed only when the other unit is inactive or failed. Use the switch command below to stop the outgoing server after an idle check. [systemd service conditions](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html#ExecCondition=) · [llama.cpp slot monitoring](https://github.com/ggml-org/llama.cpp/blob/4066b9d/tools/server/README.md#get-slots-returns-current-slots-processing-status)

```ini
[Service]
ExecCondition=%h/.local/bin/qwen4-switch --guard qwen4-loop.service
```

Save this script as `~/.local/bin/qwen4-switch`. It serializes switches and checks `/slots` on the outgoing service using its API key. If the plain service uses an inline key and has no key file, enter the current plain key at the hidden prompt. If it uses a key file at another path, adjust `key_file` in the script.

```bash
#!/usr/bin/env bash
set -euo pipefail

active_state() {
    systemctl --user show --property=ActiveState --value "$1"
}

if [[ ${1:-} == --guard && $# == 2 ]]; then
    case $(active_state "$2") in
        inactive|failed) exit 0 ;;
        *) printf 'Wait for %s to stop before starting this server.\n' "$2" >&2; exit 1 ;;
    esac
fi

case ${1:-} in
    loop) target=qwen4-loop.service; outgoing=qwen4.service; port=8080; key_name=api-key ;;
    plain) target=qwen4.service; outgoing=qwen4-loop.service; port=8081; key_name=loop-api-key ;;
    *) printf 'Usage: %s loop|plain\n' "$0" >&2; exit 2 ;;
esac

exec 9>"${XDG_RUNTIME_DIR:?}/qwen4-switch.lock"
flock --exclusive 9
case $(active_state "$outgoing") in
    inactive|failed) ;;
    active)
        key_file="$HOME/.config/qwen4/$key_name"
        if [[ -r $key_file ]]; then
            key=$(<"$key_file")
        else
            read -rsp "API key for $outgoing: " key
            printf '\n' >&2
        fi
        if ! printf 'Authorization: Bearer %s\n' "$key" |
            curl --noproxy '*' -fsS --max-time 5 -H @- "http://127.0.0.1:$port/slots" |
            jq -e 'type == "array" and length > 0 and all(.[]; .is_processing == false)' >/dev/null
        then
            printf '%s is busy or its idle state could not be verified.\n' "$outgoing" >&2
            exit 1
        fi
        systemctl --user stop "$outgoing"
        ;;
    *) printf 'Wait for %s to finish changing state.\n' "$outgoing" >&2; exit 1 ;;
esac

systemctl --user start "$target"
systemctl --user is-active "$target"
```

Before switching, let active requests finish and pause new requests until the switch completes. Keep the looped service on demand by starting it through the switch command. If the plain service is enabled at login and you want both on demand, use `systemctl --user disable qwen4.service` once. The initial switch can take time while the target loads. [systemd unit ordering](https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html#Before=)

```fish
chmod 700 ~/.local/bin/qwen4-switch
systemctl --user daemon-reload
~/.local/bin/qwen4-switch loop  # Start looped Q8 on port 8081
# When finished with the looped model
~/.local/bin/qwen4-switch plain  # Restore plain Q8 on port 8080
```

#### Verify the server and context

Switch to the looped service. Wait for `/health` to report `ok`. The journal should report `qwen4exp loop: 3 passes`, `LoopCD omega 0.000`, the Radeon device, and a slot context of `65536`. Verify that the authenticated API lists `qwen4`, reports the same slot context, and lists `xhigh` as a supported effort. The unauthenticated models request should return `401`. Run both verification blocks in the same Bash session.

```bash
loop_url=http://127.0.0.1:8081
loop_api() {
    curl --noproxy '*' -fsS \
        -H @<(printf 'Authorization: Bearer %s\n' "$(<"$HOME/.config/qwen4/loop-api-key")") "$@"
}

curl --noproxy '*' -fsS "$loop_url/health"
curl --noproxy '*' -sS -o /dev/null -w '%{http_code}\n' "$loop_url/v1/models"
loop_api "$loop_url/v1/models" | jq -e '.data[] | select(.id == "qwen4") | .id'
loop_api "$loop_url/props" | jq '{model_alias, build_info,
    context: .default_generation_settings.n_ctx,
    efforts: .chat_template_caps.reasoning_effort_levels}'
journalctl --user -u qwen4-loop.service -n 100 --no-pager |
    rg 'qwen4exp loop:|Vulkan|n_ctx_slot'
```

Use `/apply-template` to confirm that the request-level `xhigh` setting reaches the Qwen template. The rendered system message should contain `Reasoning effort is set to xhigh.` Then run the same generation prompt with a small and a larger thinking budget to check that the sampler respects the request override. Compare the reasoning and final answer, using a prompt that would otherwise think beyond the small budget. The smaller budget should end the reasoning earlier. If both probes finish naturally before the lower cap, repeat with a harder prompt before recording a pass. The server applies the budget through the Qwen thinking-end tags. [Request handling in llama.cpp 4066b9d](https://github.com/ggml-org/llama.cpp/blob/4066b9d/tools/server/server-common.cpp#L1747-L1793)

```bash
loop_api "$loop_url/apply-template" -H 'Content-Type: application/json' --json \
    '{"model":"qwen4","messages":[{"role":"user","content":"Say hello."}],"reasoning_effort":"xhigh"}' |
    jq -er '.prompt | select(contains("Reasoning effort is set to xhigh."))'

for budget in 16 128; do
    jq -n --argjson budget "$budget" '{model:"qwen4",
        messages:[{role:"user",content:"How many integers from 1 to 9999 inclusive are divisible by 4 and contain exactly two 7s? Return only the integer."}],
        reasoning_effort:"xhigh", reasoning_budget_tokens:$budget, seed:42,
        max_tokens:512, max_completion_tokens:512}' |
        loop_api "$loop_url/v1/chat/completions" --json @- |
        jq '{reasoning: .choices[0].message.reasoning_content,
            answer: .choices[0].message.content, finish: .choices[0].finish_reason, usage}'
done
```

After the smoke test, let requests finish, change `-c 65536` to `-c 131072`, then run `systemctl --user daemon-reload` and `systemctl --user restart qwen4-loop.service`. Repeat the log, API, and generation checks. Watch system RAM and VRAM while running inference. If 131,072 tokens fail to load or run reliably, restore 65,536 and use that context in OpenCode. A 32,768-token output cap leaves at most 32,768 tokens for the prompt at that smaller context, including history, tools, and template tokens. Keep some margin. If the server can only run at a still smaller context, reduce `-n` and `--reasoning-budget` in the unit and the corresponding caps in OpenCode so the prompt and answer fit.

#### Add the OpenCode Max preset and test a request

Merge `local-loop` into `providers` in `~/.config/opencode/opencode.json`. Keep the existing `local` provider for port 8080. OpenCode 2.4.5 sends the variant’s `body` fields as top-level fields on the chat completions request. Set `limit.context` to the verified server slot context and keep `limit.output`, `max_tokens`, and `max_completion_tokens` at the same value. With the settings below, the 32,768-token output cap includes up to 24,576 thinking tokens and leaves 8,192 output tokens for the final answer if the full thinking budget is used. [OpenCode model settings](https://opencode.ai/docs/models/) · [OpenCode file substitutions](https://opencode.ai/docs/config/#files)

```json
{
  "providers": {
    "local-loop": {
      "name": "Local Loop — Strix Halo",
      "package": "@opencode/ai/providers/openai-compatible",
      "settings": {
        "baseURL": "http://127.0.0.1:8081/v1",
        "apiKey": "{file:~/.config/qwen4/loop-api-key}"
      },
      "models": {
        "qwen4": {
          "modelID": "qwen4",
          "name": "Qwen 4 35B-A3B (Looped Q8)",
          "family": "qwen4",
          "capabilities": {
            "tools": true,
            "input": ["text"],
            "output": ["text"],
            "reasoning": { "supported": true }
          },
          "limit": { "context": 131072, "output": 32768 },
          "body": { "max_tokens": 32768, "max_completion_tokens": 32768 },
          "variants": [
            {
              "id": "max",
              "body": {
                "reasoning_effort": "xhigh",
                "reasoning_budget_tokens": 24576,
                "max_tokens": 32768,
                "max_completion_tokens": 32768
              }
            }
          ]
        }
      }
    }
  }
}
```

Reload OpenCode Desktop and choose **Local Loop — Strix Halo → Qwen 4 35B-A3B (Looped Q8) → Max**. Test a real request and tool call using the bundled OpenCode 2.4.5 CLI. If you installed the CLI separately, substitute `opencode` for the binary path.

```bash
(
    set -e
    qwen_check=$(mktemp -d)
    cd "$qwen_check"
    printf '%s\n' PX13_LOOP_OK > verification.txt
    /usr/lib/opencode-desktop/opencode-cli --standalone run --model 'local-loop/qwen4#max' \
        'Use the read tool on verification.txt and return its only line.'
)
```

Check for the read-tool event and `PX13_LOOP_OK` in the reply. Record the version from `llama-server --version`, the pass count from the startup log, the context and alias from `/props`, the effort and budget probe results, and the working OpenCode model ID. Use `~/.local/bin/qwen4-switch plain` and select `local/qwen4` in OpenCode to return to the plain Q8 model.

### Try a smaller model first

The earlier PX13 setup used Qwen3.8 27B in `Q4_K_M` with a 32K context. This is a smaller on-demand download at about 19 GB. Stop `qwen4.service` first if it is using port 8080. This example starts a loopback-only browser chat and stops when you press **Ctrl+C**. [Qwen3.8 model file](https://huggingface.co/ggml-org/Qwen3.8-27B-GGUF/tree/main) · [llama.cpp Vulkan backend](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md#vulkan)

```fish
sudo pacman -Syu --needed llama-cpp ggml-vulkan vulkan-radeon vulkan-tools
llama-server --list-devices
llama-server -hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M \
    -ngl 999 -c 32768 -fa on --host 127.0.0.1 --port 8080
```

Open [the local chat](http://127.0.0.1:8080) when the model finishes loading.
