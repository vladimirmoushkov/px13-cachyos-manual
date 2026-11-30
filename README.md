# ASUS ProArt PX13 on CachyOS

This is the rebuild guide for the **ASUS ProArt PX13 HN7306EA** with **Ryzen AI Max+ 395 and Radeon 8060S**. The reference setup uses BIOS **314**, kernel **7.3.6-3-cachyos**, and **GNOME 51** alongside Windows. Use the sections you need to restore hardware features, work access, and developer tools. The terminal commands use Fish.

- [Windows dual boot and CachyOS baseline](#windows-dual-boot-and-cachyos-baseline)
- [Change reserved VRAM](#change-reserved-vram)
- [Restore the built-in speakers](#restore-the-built-in-speakers)
- [Enable infrared face login at GDM](#enable-infrared-face-login-at-gdm)
- [Set up Sophos OpenVPN](#set-up-sophos-openvpn)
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

2. From your home directory, clone the PX13 fix and run its installer. For the reference kernel, the checkout below reproduces the revision used here. For a newer kernel, check the project’s compatibility notes before choosing a revision. If the folder already exists, open it with `cd ~/px13-audio-fix`.

   ```fish
   cd ~
   git clone https://github.com/ftoleedo/px13-audio-fix.git
   cd ~/px13-audio-fix
   git switch --detach 67afeea8c6e398769e7b3b8f3789867505d3c846
   bash install-durable.sh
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

## Set up Sophos OpenVPN

Install the OpenVPN integration for NetworkManager. Download a fresh `.ovpn` export from your VPN portal and keep it private. The export used here included the certificate and private key inline.

```fish
sudo pacman -S --needed openvpn networkmanager-openvpn
```

### Import the Sophos profile

1. Use `nmcli connection import type openvpn file` with your own export. If importing the original works, use the connection name that `nmcli` prints. The Sophos export on this laptop needed a compatibility change because it used `route remote_host`. A working copy with that directive commented out imported as `sophos-linux`. [OpenVPN route directives](https://openvpn.net/community-docs/community-articles/openvpn-2-7-manual/) · [NetworkManager nmcli commands](https://networkmanager.dev/docs/api/latest/nmcli.html)
2. If you hit that import problem, replace `YOUR-SOPHOS-EXPORT.ovpn` with the actual file name and use this Fish block. It creates a private working copy and imports it under a predictable name.

   ```fish
   set -l px13_export (xdg-user-dir DOWNLOAD)'/YOUR-SOPHOS-EXPORT.ovpn'
   set -l px13_vpn_dir (mktemp -d)
   set -l px13_vpn_copy "$px13_vpn_dir/sophos-linux.ovpn"
   sed -E '/^[[:space:]]*route[[:space:]]+remote_host[[:space:]]/s/^/# /' \
       "$px13_export" > "$px13_vpn_copy"
   and chmod 600 "$px13_vpn_copy"
   and nmcli connection import type openvpn file "$px13_vpn_copy"
   ```

3. Set the VPN username and connect. Put your VPN username where indicated and give `nmcli` your password or OTP when prompted. Use your imported profile’s actual name if it differs from `sophos-linux`.

   ```fish
   set -l px13_vpn_user 'YOUR_VPN_USERNAME'
   nmcli connection modify sophos-linux \
       vpn.user-name "$px13_vpn_user" \
       +vpn.data "username=$px13_vpn_user"
   nmcli --ask connection up sophos-linux
   ```

### Restore the split tunnel

The reference profile sends the approved office subnet through the VPN and keeps the local default route and DNS. Apply these settings when your VPN administrator allows that routing. Replace `YOUR_APPROVED_SUBNET/CIDR` with the network you are allowed to route. Check with your administrator if the office uses internal DNS names. [NetworkManager route and DNS settings](https://networkmanager.dev/docs/api/latest/nm-settings-nmcli.html)

```fish
set -l px13_office_net 'YOUR_APPROVED_SUBNET/CIDR'
nmcli connection modify sophos-linux \
    ipv4.never-default yes \
    ipv4.ignore-auto-routes yes \
    ipv4.ignore-auto-dns yes \
    ipv4.routes "$px13_office_net" \
    ipv6.never-default yes \
    ipv6.ignore-auto-routes yes \
    ipv6.ignore-auto-dns yes \
    ipv6.routes ''
nmcli connection down sophos-linux
nmcli --ask connection up sophos-linux
```

Check that the connection is active and that route lookups use the intended interfaces. Substitute an office IP in the second command. The office IP should use the VPN interface, and the public IP should use your normal network.

```fish
nmcli -f NAME,TYPE,DEVICE connection show --active
ip route get YOUR_OFFICE_HOST_IP
ip route get 1.1.1.1
```

## Connect to Windows with FreeRDP

The setup included Remmina, the FreeRDP SDL client, the PC/SC smart card service, and YubiKey Manager. Connect the VPN first if the Windows host is reachable only from the office network.

```fish
sudo pacman -S --needed freerdp remmina pcsclite ccid libfido2 yubikey-manager python xdg-utils
sudo systemctl enable --now pcscd.socket
sdl-freerdp3 /version
```

### Restore the browser sign-in helper and launcher

For the Entra ID login, this installation used two local helper scripts, `freerdp-xdg-aad-helper` and `freerdp-aad-handler`, under `~/.local/libexec/freerdp`. Preserve both scripts and `~/.local/share/applications/freerdp-aad-handler.desktop` with your backups. On a reinstall, restore them to the same locations, make the scripts executable, and ensure the desktop file’s `Exec=` points to the restored handler’s absolute path followed by `%u`. Register the handler from your desktop session. [FreeRDP authentication documentation](https://github.com/FreeRDP/FreeRDP/wiki/FAQ#connect-to-azure-virtual-desktop-avd)

```fish
chmod 700 ~/.local/libexec/freerdp/freerdp-{xdg-aad-helper,aad-handler}
xdg-mime default freerdp-aad-handler.desktop x-scheme-handler/ms-appx-web
xdg-mime query default x-scheme-handler/ms-appx-web
```

Test the connection with your approved host and account. Complete the sign-in in your browser and return to FreeRDP when the browser hands off the callback.

```fish
sdl-freerdp3 \
    /v:YOUR_WINDOWS_HOST \
    /u:YOUR_ENTRA_ACCOUNT \
    /sec:aad \
    /azure:auth-helper:$HOME/.local/libexec/freerdp/freerdp-xdg-aad-helper \
    /cert:tofu /dynamic-resolution \
    /tune:FreeRDP_RedirectWebAuthN:TRUE /smartcard \
    +clipboard /sound /microphone
```

For a GNOME shortcut, save this template as `~/.local/share/applications/work-rdp.desktop`, replacing the host, account, and helper path. Keep `Exec=` on one line. It restores the fullscreen launcher and the display scaling used on the PX13.

```ini
[Desktop Entry]
Type=Application
Name=Work RDP
Exec=/usr/bin/sdl-freerdp3 /v:YOUR_WINDOWS_HOST /u:YOUR_ENTRA_ACCOUNT /sec:aad /azure:auth-helper:/home/YOUR_USER/.local/libexec/freerdp/freerdp-xdg-aad-helper /cert:tofu /dynamic-resolution /scale-desktop:175 /scale-device:180 /tune:FreeRDP_RedirectWebAuthN:TRUE /smartcard +clipboard /sound /microphone /f
Icon=org.remmina.Remmina
Terminal=false
```

Press **Super** and search for **Work RDP** to launch it. To check the file, run `desktop-file-validate ~/.local/share/applications/work-rdp.desktop` if `desktop-file-utils` is installed.

### Check Windows drive redirection policy

Inside the remote Windows session, check this registry value when a shared Linux folder fails to appear. `0x1` was returned for the reference remote machine. That is an administrator policy blocking drive redirection. Ask the Windows administrator for an approved transfer method or a policy change. [Microsoft drive redirection policy](https://learn.microsoft.com/en-us/windows/client-management/mdm/policy-csp-remotedesktopservices#donotallowdriveredirection)

```powershell
reg query "HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" /v fDisableCdm
```

## Install the VPN Remote Desktop tray

**VPN Remote Desktop** puts **Connect VPN** and **Connect RDP** in the GNOME 51 top bar. Its split tunnel routes traffic to the configured Windows desktop. Use the manual NetworkManager profile above when you need approved access to other hosts on the office subnet. [VPN Remote Desktop for GNOME](https://github.com/vladimirmoushkov/vpn-rdp-gnome)

1. Download the CachyOS and Arch `x86_64.pkg.tar.zst` asset. Use the downloaded file’s exact name in the command below. The package includes the GNOME extension and the Entra browser helper and pulls in the required runtime packages. [CachyOS package for v0.4.1](https://github.com/vladimirmoushkov/vpn-rdp-gnome/releases/tag/v0.4.1)

   ```fish
   cd (xdg-user-dir DOWNLOAD)
   sudo pacman -U ./vpn-rdp-gnome-0.4.1-1-x86_64.pkg.tar.zst
   ```

2. Enable the extension from your GNOME desktop terminal. If GNOME has yet to discover it, sign out and back in, then run the commands again. Look for `State: ACTIVE` and the VPN icon in the top bar.

   ```fish
   gnome-extensions enable vpn-rdp-gnome@vladimirmoushkov.github.io
   gnome-extensions info vpn-rdp-gnome@vladimirmoushkov.github.io
   ```

3. Open **VPN Remote Desktop** from the app grid or choose **Preferences** in the tray. In **General**, save the Windows hostname or VPN IP. Enter the registered hostname for Microsoft Entra. Saving both fields can prompt for administrator authorization to add the mapping to `/etc/hosts`. [Host and VPN setup](https://github.com/vladimirmoushkov/vpn-rdp-gnome#connect)
4. In **VPN**, select the original Sophos `.ovpn` export and enter your VPN username. The tray imports the profile and sets up the route. Use the NetworkManager sign-in prompt for your password and current authenticator code, or use the app’s GNOME Keyring options if your VPN administrator allows storing the password and TOTP seed. [VPN sign-in options](https://github.com/vladimirmoushkov/vpn-rdp-gnome#connect)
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
