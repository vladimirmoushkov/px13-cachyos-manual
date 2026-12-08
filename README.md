# ASUS ProArt PX13 on CachyOS

This guide covers the **ASUS ProArt PX13 HN7306EA** with **Ryzen AI Max+ 395 and Radeon 8060S**. The reference setup uses BIOS **314**, kernel **7.3.6-3-cachyos**, and **GNOME 51** alongside Windows. The terminal commands use Fish.

## Level 1 — Minimum PX13 setup

- [Set up dual boot and check the CachyOS baseline](#windows-dual-boot-and-cachyos-baseline).
- [Restore the built-in speakers](#restore-the-built-in-speakers) if GNOME only shows Dummy Output.

Once CachyOS boots and the built-in speakers work, the minimum setup is complete. Use these hardware options if you need them.

- [Change reserved VRAM and add the panel control](#change-reserved-vram).
- [Set up infrared face unlock in GNOME](#set-up-infrared-face-unlock-in-gnome).

## Level 2 — Development and work access

Open the [development manual](DEVELOPMENT.md) for VPN and Remote Desktop, developer tools, editors, and coding assistants. To run models on the PX13, see [Add local LLM capabilities](DEVELOPMENT.md#add-local-llm-capabilities) for plain Qwen 4, the optional three-pass Vulkan build, and OpenCode.

See [Keyboard shortcuts and clipboard history](keyboard-shortcuts/README.md) to set up Super+C and Super+V, clipboard history with images, and the window-menu keys.

## Windows dual boot and CachyOS baseline

The reference installation uses **Limine**, a dedicated **4 GiB CachyOS EFI system partition** at `/boot`, a **Btrfs** root with Snapper, and a separate swap partition. Windows has its own EFI, Windows, and recovery partitions. If reinstalling from scratch, back up both systems, shrink Windows from Windows Disk Management, and use the freed space for CachyOS. Follow the CachyOS manual partitioning instructions for the drive you actually see, then boot each OS once before continuing. [CachyOS installation and dual boot](https://wiki.cachyos.org/installation/installation_on_root/) · [Limine and Windows](https://wiki.cachyos.org/installation/boot_managers/)

Check the model and software versions before following the hardware-specific steps.

```fish
cat /sys/class/dmi/id/{product_name,bios_version}
uname -r
gnome-shell --version
lsblk -e7 -o NAME,SIZE,FSTYPE,PARTLABEL,MOUNTPOINTS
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

## Set up infrared face unlock in GNOME

Use your account password to sign in at GDM after a restart. Use Gaze to unlock the screen once you have signed in. GNOME Keyring can unlock the **Login** keyring during password sign-in when the two passwords match. Face sign-in supplies no password, so the first app that needs a saved secret may prompt you to unlock the keyring. [Gaze GNOME integration](https://gaze.gundulabs.com/v0.5.3/guide/gnome.html#login-warning-gnome-keyring) · [GNOME Keyring automatic unlock](https://wiki.gnome.org/Projects/GnomeKeyring/Pam)

### Install Gaze and enroll your face

1. In **CachyOS Package Installer**, enable AUR support and install `gaze-bin`, `gaze-gui-bin`, and `gaze-gnome-extension-bin`. Version **0.5.3** was used on the reference machine. [CachyOS Package Installer](https://blog.cachyos.org/blog/2611-november-release/) · [Gaze installation](https://gaze.gundulabs.com/main/guide/installation.html)
2. Check that the `gazed` service is running. If it is inactive, run `sudo systemctl enable --now gazed`.

   ```fish
   systemctl status gazed --no-pager
   cat /sys/class/video4linux/video2/name
   ```

3. Open **Gaze** and select **ASUS IR camera** as the infrared source. If both entries show the ASUS webcam name, use the capture device at `/dev/video2` for IR and `/dev/video0` for RGB. The reference setup uses both sources. Configure them before enrolling, so enrollment captures both. Enroll your face using the app or `gaze add-face default` in your desktop terminal. Keep liveness enabled and verify recognition. [Gaze infrared camera setup](https://gaze.gundulabs.com/main/guide/configuration.html#infrared-ir-camera)

   ```fish
   gaze test
   ```

### Use your password at the GDM login screen

On a fresh install, leave **Enable face authentication at GDM login** off. If you previously enabled it, open **Gaze extension preferences → Behavior → GDM login screen**, turn the switch off, and approve the administrator prompt. [Gaze GDM settings](https://gaze.gundulabs.com/v0.5.3/guide/gnome.html#optional-enable-face-at-gdm-login)

If you previously enabled it in an override file, open `/etc/dconf/db/gdm.d/99-gaze` with `sudoedit`. Under `[org/gnome/shell/extensions/gaze]`, set `enable-face-authentication=false`. Apply the change with the following command.

```fish
sudo dconf update
```

Save your work, restart, and sign in with your account password. Try an app that uses a saved secret to verify that the keyring opens without a separate prompt.

### Troubleshoot a keyring prompt after restart

Check which authentication method opened your session and whether the keyring received a password.

```fish
journalctl -b --no-pager -o cat -g 'gdm-face:session|gdm-password:session|gkr-pam:'
```

A session opened by `gdm-face` with `gkr-pam: no password is available for user` confirms that face sign-in left the keyring locked. If **Login** still prompts after password sign-in, its password may differ from your current account password. You can change the Login keyring password in **Passwords and Keys** using its existing password. Set the new keyring password to your current account password. [GNOME Keyring automatic unlock](https://wiki.gnome.org/Projects/GnomeKeyring/Pam) · [Change a keyring password](https://help.gnome.org/seahorse/keyring-update-password.html)

Leave Gaze’s optional TPM-backed keyring unlock off on an unencrypted system. Gaze stores a recoverable copy of the enrolled password, and root on the same machine can recover it, including from an alternate boot that can access the Gaze data. [Gaze keyring security notes](https://gaze.gundulabs.com/v0.5.3/guide/gnome.html#what-this-changes-about-your-security)

### Enable face unlock in a locked session

From your signed-in GNOME session, enable the extension for your user and turn on face unlock. Run these commands as your desktop user. This setting applies to your lock screen. [Gaze lock-screen setup](https://gaze.gundulabs.com/v0.5.3/guide/gnome.html#enable-the-extension)

```fish
gnome-extensions enable gaze@gundulabs.com
and gsettings set org.gnome.shell.extensions.gaze enable-face-authentication true
gnome-extensions info gaze@gundulabs.com
gsettings get org.gnome.shell.extensions.gaze enable-face-authentication
```

Look for `State: ACTIVE` and `true`. Press **Super+L**, then wake the lock screen and bring up the unlock prompt to test your face. The change applies to your running GNOME session. After a fresh extension install, sign out and back in first if `gnome-extensions` cannot find Gaze.
