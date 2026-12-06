# PX13 development and work access

Start with the [minimum PX13 setup](README.md#level-1--minimum-px13-setup), then choose the sections you need. The terminal commands use Fish.

- [Set up OpenVPN](#set-up-openvpn)
- [Connect to Windows with FreeRDP](#connect-to-windows-with-freerdp)
- [Install the VPN Remote Desktop tray](#install-the-vpn-remote-desktop-tray)
- [Install developer tools](#install-developer-tools)
- [Install Zed and add its launcher](#install-zed-and-add-its-launcher)
- [Install Claude and Codex](#install-claude-and-codex)
- [Add local LLM capabilities](#add-local-llm-capabilities)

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

## Add local LLM capabilities

Use this section if you want to run a model on the PX13. The reference setup used the Radeon 8060S with 32 GiB of reserved VRAM, Qwen 4 35B-A3B in Unsloth’s `UD-Q6_K_XL` quantization, and OpenCode Desktop 2.4.5. The model files total about 52 GB on disk. Allow extra space for the build and keep enough system RAM for the model’s CPU-side data. If memory is tight, [try the smaller model](#try-a-smaller-model-first) or start with a 32K context. [PX13 VRAM settings](README.md#change-reserved-vram) · [Qwen 4 GGUF files](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/UD-Q6_K_XL)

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

The download can resume a partial file. Keep both shards in the same directory and pass the first one to llama.cpp. If you already downloaded these exact files, use their existing location. [Unsloth model files](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/tree/main/UD-Q6_K_XL) · [Model layout and CPU embedding table](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/blob/main/engram/README.md)

```fish
set -l qwen_dir ~/models/Qwen4-35B-A3B-Q6
set -l qwen_source https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF/resolve/main/UD-Q6_K_XL
mkdir -p "$qwen_dir"
for shard in 00001 00002
    set -l filename "Qwen4-35B-A3B-UD-Q6_K_XL-$shard-of-00002.gguf"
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
    -m %h/models/Qwen4-35B-A3B-Q6/Qwen4-35B-A3B-UD-Q6_K_XL-00001-of-00002.gguf \
    --device Vulkan0 -ngl 999 -c 131072 -np 1 -fa on --jinja \
    -ot per_layer_token_embd=CPU --reasoning-effort high \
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
          "name": "Qwen 4 35B-A3B (UD-Q6_K_XL)",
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

Start Qwen, then select **Local — Strix Halo → Qwen 4 35B-A3B (UD-Q6_K_XL)** in the model picker. In the CLI, use `/models` or select `local/qwen4` directly. OpenCode can keep the model in the picker while the service is stopped. Start the service and check `/health` if the model is listed but a request fails. [OpenCode CLI](https://opencode.ai/docs/cli/) · [OpenCode model selection](https://opencode.ai/docs/models/)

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

### Try a smaller model first

The earlier PX13 setup used Qwen3.8 27B in `Q4_K_M` with a 32K context. This is a smaller on-demand download at about 19 GB. Stop `qwen4.service` first if it is using port 8080. This example starts a loopback-only browser chat and stops when you press **Ctrl+C**. [Qwen3.8 model file](https://huggingface.co/ggml-org/Qwen3.8-27B-GGUF/tree/main) · [llama.cpp Vulkan backend](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md#vulkan)

```fish
sudo pacman -Syu --needed llama-cpp ggml-vulkan vulkan-radeon vulkan-tools
llama-server --list-devices
llama-server -hf ggml-org/Qwen3.8-27B-GGUF:Q4_K_M \
    -ngl 999 -c 32768 -fa on --host 127.0.0.1 --port 8080
```

Open [the local chat](http://127.0.0.1:8080) when the model finishes loading.
