# The desktop app is the web build in Tauri v2, for Linux and Windows only

The desktop app is the editor's web build, the exact bytes of the release's `dist/`, in a **Tauri v2** shell. It has the same features as the browser editor and differs only in file access: save in place, watching the file, native dialogs, a path on the command line, recent paths and one window per file.

It ships for **Linux and Windows only**: NSIS and MSI for Windows x86_64, `.deb`, `.rpm` and AppImage for Linux x86_64 and arm64. There is no macOS desktop build; Mac users use the browser editor.

Its identity is fixed now, because changing it later strands existing installs: identifier `io.github.cerclique.wirdigen.editor` (which names the data folder holding Drafts, recent files and settings), product name Wirdigen Editor, binary and Linux package `wirdigen-editor`, and a pinned MSI `upgradeCode`. Installers update through the Tauri updater, whose signing key must never be lost.

Tauri is a Rust crate built by Cargo, it is a few megabytes instead of Electron's 115–151 MiB runtime, and its dialog plugin gives save in place on every OS. An installable PWA cannot save in place outside Chromium.

## Consequences

- On Linux the app renders with WebKitGTK, the one engine the browser editor isn't otherwise tested on. Known risks (WebKit bug 259441's WASM crashes, DMABUF blank windows or crashes on resize, `application/wasm` over Tauri's custom protocol) were not ruled out by a spike, for lack of NVIDIA and arm64 hardware. If they appear, they are worked around or reported upstream; they are not a reason to switch shells. A Linux-only `tauri-driver` smoke suite is the one place CI runs WebKitGTK.
- Linux bundles are built natively on `ubuntu-22.04` and `ubuntu-22.04-arm` (`linuxdeploy` can't cross-build), giving a glibc 2.35 floor.
- Windows signing goes through SignPath Foundation, unsigned until the project is approved. Nothing runs on Windows in CI; the installers are covered by the manual release pass.
- Pre-releases ship no MSI: Windows Installer versions ignore a fourth field, so a `-rc` can't map to something the final release upgrades.
- Leaving Tauri later would mean rewriting the file access layer and changing installer formats; the identity above would still have to carry over.

## Considered Options

- **Electron**: rejected. Its runtime is 115–151 MiB per platform with a new major every 8 weeks, and it isn't built by Cargo. It was the fallback if the WebKitGTK spike failed; that fallback was dropped when the spike was abandoned.
- **An installable PWA, no shell**: rejected as the desktop app. Firefox and Safari don't implement `showSaveFilePicker`, and Firefox installs web apps on Windows only. The web build is not a PWA either.
- **A macOS build**: rejected for now. Notarising needs the paid Apple Developer Program, and Mac users have Safari and Chromium for the web build.
- **Windows on Arm, Flatpak, and channels besides GitHub Releases** (winget, Flathub, apt/dnf repositories, the AUR): out of scope.
