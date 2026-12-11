# Desktop shell for the editor's web build

Research for [#253](https://github.com/Cerclique/wirdigen/issues/253) (map: [#252](https://github.com/Cerclique/wirdigen/issues/252)). Researched 2026-12-11.

**Question:** The desktop app is the same TypeScript/WASM web build as the browser editor, in a native shell. Compare **Tauri v2**, **Electron** and an **installable PWA** (no shell) on rendering consistency across system WebViews, download and install size, native open/save and save-in-place, code signing and notarisation, and building in GitHub Actions for the five release targets. Which fits a small, Rust-centred project?

## Short answer

**Tauri v2.** It is a Rust crate built by Cargo, so it fits the existing toolchain and the existing five-target release matrix almost line for line. Its bundles are megabytes, not the 100+ MiB of an Electron runtime. Its dialog plugin returns real file system paths and grants write access to the path the user picked, so save-in-place works on all three desktop OSs.

The price is three rendering engines instead of one. That is a smaller cost than it looks: the browser editor must run in Chrome, Firefox and Safari anyway, and WebView2, WKWebView and WebKitGTK are close relatives of Chromium and Safari. The real weak spot is **Linux WebKitGTK**, which has known GPU-driver trouble (mostly NVIDIA) and one open, old upstream report of WASM crashes.

- **Electron** gives one Chromium everywhere and the most mature tooling. It costs a ~115–150 MiB runtime per platform, a Node packaging toolchain, and a Chromium security update to ship every 8 weeks. None of that is needed by a UI that is CodeMirror plus a WASM module.
- **An installable PWA alone does not meet the brief.** Save-in-place (File System Access API) and file associations work only in Chromium browsers. Firefox and Safari have no file pickers that write back, and Firefox desktop installs web apps on Windows only. Making the browser editor installable is still cheap and worth doing, but it is not the desktop app.

Code signing costs the same whichever shell is chosen. It is a separate decision (see "For a human to decide").

## Provenance

- **Read, not run.** Nothing below was built or measured on this machine. Sizes are from vendor docs and from Electron's own release assets. Each claim cites its source.
- Versions at the time of writing: Tauri `tauri-v2.13.0` (2026-11-28) and Electron `v45.7.0` (2026-12-09), from the GitHub releases of `tauri-apps/tauri` and `electron/electron`.
- `Cerclique/wirdigen` is a public repository. That matters for the free arm64 Linux runners.

## Summary table

| | Tauri v2 | Electron | Installable PWA |
|---|---|---|---|
| Engine | WebView2 (Windows), WKWebView (macOS), WebKitGTK 4.1 (Linux) | Bundled Chromium, identical on every OS | Whatever browser the user installs it from |
| Size | Minimal app "less than 600KB"; AppImage grows to "70+ MB" because it bundles libraries | Runtime zip alone 115–151 MiB per platform (v45.7.0) | Nothing beyond the site's assets |
| Open/save dialogs | `@tauri-apps/plugin-dialog`, returns paths on desktop | `dialog.showOpenDialog`/`showSaveDialog` in the main process, plus IPC | `showOpenFilePicker`/`showSaveFilePicker` in Chromium only |
| Save-in-place | Yes: the picked path is added to the fs scope at runtime | Yes: Node `fs` in the main process | Chromium only; Firefox and Safari can only download a copy |
| macOS signing/notarisation | Built into `tauri build` via `APPLE_*` env vars | Electron Forge (`@electron/osx-sign`, `@electron/notarize`) | None (browser's job) |
| Windows signing | `signtool` config or `signCommand` (Azure Artifact Signing, Key Vault, …) | `@electron/windows-sign`, same certificate options | None |
| CI, five targets | Official example matrix is the five targets, with a native `ubuntu-22.04-arm` runner | Packaging downloads prebuilt Electron per arch; macOS signing needs a macOS host | Static site build, one job |
| Toolchain added | Tauri CLI (Cargo or npm), Linux system libraries | Node packaging stack (Forge or electron-builder), Electron upgrades every 8 weeks | Service worker and manifest |

## 1. Rendering consistency (CodeMirror UI + WASM)

**Tauri uses the system WebView on each OS** ([WebView versions](https://v2.tauri.app/reference/webview-versions/)):

- **Windows: WebView2**, Chromium-based and self-updating, so "you are guaranteed a relatively recent chromium build on all Windows targets". It is preinstalled from Windows 10 1803 onward, and Tauri's installer can fetch the Evergreen bootstrapper otherwise ([prerequisites](https://v2.tauri.app/start/prerequisites/)).
- **macOS: WKWebView**, which updates only with the OS. An unsupported macOS stays on its last WebKit.
- **Linux: WebKitGTK** (`webkit2gtk-4.1`), whatever version the distro ships. Tauri's own docs say "it is very hard to compile accurate information about WebKitGTK on the various distros". In practice Ubuntu ships current WebKitGTK as security updates: 2.50.4 in 22.04 `jammy-updates` and 2.52.6 in 24.04 and 26.04 ([packages.ubuntu.com](https://packages.ubuntu.com/search?keywords=libwebkit2gtk-4.1-0&searchon=names&suite=all&section=all)). The 2.36/2.44 release-pocket versions are older.

**Why this is less risky than it sounds for Wirdigen.** The map already commits to a browser editor that runs anywhere. Its CI has to cover Chromium, Firefox and WebKit regardless. WebView2 is Chromium and WKWebView is Safari's engine, so the only engine Tauri adds that the browser build would not already meet is WebKitGTK. The editor is DOM-based: CodeMirror plus forms, with no WebGL or canvas. That avoids the most fragile WebKitGTK paths, the silent WebGL software fallbacks described in Tauri's [Linux graphics guide](https://v2.tauri.app/develop/debug/linux-graphics/). No CodeMirror source states a browser-support matrix, so treat "works in Safari" as something to test, not something documented.

**Known Linux (WebKitGTK) issues:**

- **GPU driver trouble, mostly NVIDIA.** Symptoms include a blank or white window, flicker or crashes on resize, `AcceleratedSurfaceDMABuf was unable to construct a complete framebuffer`, and Wayland `Error 71` ([Tauri Linux graphics guide](https://v2.tauri.app/develop/debug/linux-graphics/), original report tauri-apps/tauri#9394).
  - Workarounds the guide lists, in order: `nvidia_drm.modeset=1`, `__NV_DISABLE_EXPLICIT_SYNC=1`, `WEBKIT_DISABLE_DMABUF_RENDERER=1` (slower path), and `WEBKIT_DISABLE_COMPOSITING_MODE=1` as a last resort.
  - The guide advises against shipping an unconditional override.
  - WebKit [bug 303811](https://bugs.webkit.org/show_bug.cgi?id=303811) notes that disabling DMABUF also breaks CSS `backdrop-filter: blur()`.
- **WASM reliability.** WebKit [bug 259441](https://bugs.webkit.org/show_bug.cgi?id=259441), "WASM module memory errors", reports random crashes of Rust (Leptos/Yew) WASM apps in WebKitGTK 2.40.4, in both Tauri and GNOME Web. It is still `NEW`, but its last reproduction comment is from 2023-12. Nothing shows it still applies to 2.50/2.52. It is the main thing a spike should rule out.

**Electron** bundles one Chromium version, identical on every OS. That removes this whole section's risk. In exchange you inherit Electron's release train: a new major every 8 weeks, with only the latest three supported ([Electron timelines](https://www.electronjs.org/docs/latest/tutorial/electron-timelines)).

**PWA** runs in whatever browser installed it, so rendering is the same problem as the browser editor.

## 2. Download and install size

- **Tauri:** "a minimal Tauri app can be less than 600KB in size" ([What is Tauri?](https://v2.tauri.app/start/)). There are documented release-profile tweaks (LTO, `opt-level = "s"`, strip, `panic = "abort"`) and `removeUnusedCommands` ([App size](https://v2.tauri.app/concept/size/)). The editor adds its own JS bundle and the `wirdigen-wasm` module on top.
- **Tauri on Linux, AppImage:** grows "from the 2-6 MB range to 70+ MB" because it bundles dependencies ([AppImage](https://v2.tauri.app/distribute/appimage/)). `.deb`/`.rpm` stay small because WebKitGTK comes from the distro.
- **Electron:** the prebuilt runtime archives alone in the v45.7.0 release are 115 MiB (darwin-arm64), 119 MiB (darwin-x64), 118 MiB (linux-x64), 119 MiB (linux-arm64) and 151 MiB (win32-x64). These are the `electron-v45.7.0-*.zip` assets on [electron/electron releases](https://github.com/electron/electron/releases), and every app ships one.
- **PWA:** only the static assets, cached by a service worker.

For scale: the current CLI release archives are a few MB. An Electron desktop build would be one to two orders of magnitude larger than everything else in a Wirdigen release.

## 3. Native open/save and save-in-place

- **Tauri:** `@tauri-apps/plugin-dialog` `open()`/`save()`, with filters. "The file dialog APIs returns file system paths on Linux, Windows and macOS" ([dialog plugin](https://v2.tauri.app/plugin/dialog/)).
  - The fs plugin denies every path by default: "Without an `allow` scope, calls will fail at runtime with a `forbidden path` error" ([fs plugin](https://v2.tauri.app/plugin/file-system/)).
  - But the dialog plugin's command handlers call `fs_scope.allow_file(&path)` / `allow_directory(...)` on the path the user picked ([plugins-workspace `plugins/dialog/src/commands.rs`](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/dialog/src/commands.rs)).
  - So "Open, edit, Save back to the same file" works with a narrow capability. Reopening a recent file after a restart needs either a static scope or the persisted-scope plugin. This last point is inferred from the runtime-only scope grant, not stated in the docs.
- **Electron:** `dialog.showOpenDialog`/`showSaveDialog` live in the main process ([dialog API](https://www.electronjs.org/docs/latest/api/dialog)). The renderer reaches them through a preload/IPC bridge, then writes with Node `fs`. Save-in-place is unrestricted.
- **PWA / browser:**
  - `showOpenFilePicker`/`showSaveFilePicker` are experimental, secure-context only, and not Baseline ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/showSaveFilePicker)). Chrome's article lists support in Chromium (Chrome/Edge 86+) and "not supported" for Firefox and Safari ([File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access)).
  - Mozilla's standards position is **negative** ([mozilla/standards-positions#154](https://github.com/mozilla/standards-positions/issues/154); reconsideration requested in [#738](https://github.com/mozilla/standards-positions/issues/738)). WebKit also opposes it.
  - The fallbacks are `<input type="file">` to open and a download link to save, which "cannot overwrite existing files".
  - In Chromium, file handles can be stored in IndexedDB. Installed apps keep permissions persistently from Chrome 122 ([persistent permissions](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api)).
  - OS file associations (`file_handlers` in the manifest) are experimental, need an installed app, and are not Baseline ([MDN](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest/Reference/file_handlers)).
- **Installing a PWA:**
  - Chromium installs on all desktop OSs.
  - Safari 17+ (macOS Sonoma) has File > Add to Dock.
  - "Firefox does not support installing PWAs using a manifest file" ([MDN, making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)). Since Firefox 143, Firefox has had taskbar "web apps" on **Windows only** ([Firefox 143 release notes](https://www.firefox.com/en-US/firefox/143.0/releasenotes)).

So the PWA's file access is the same as the browser editor's: full in Chromium, open-and-download elsewhere. That is exactly the gap the desktop app exists to close.

## 4. Code signing and notarisation

**Same costs for Tauri and Electron; the shell only changes the tooling.**

**macOS, Tauri** ([macOS signing](https://v2.tauri.app/distribute/sign/macos/)):

- Needs an Apple Developer account. A free account can sign for testing but "you will not be able to notarize your application". Distribution outside the App Store needs a "Developer ID Application" certificate, and notarisation.
- CI uses `APPLE_CERTIFICATE` (base64 `.p12`) and `APPLE_CERTIFICATE_PASSWORD`. Notarisation authenticates either with an App Store Connect API key (`APPLE_API_ISSUER`, `APPLE_API_KEY`, `APPLE_API_KEY_PATH`) or with an Apple ID (`APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`).
- Without an account, ad-hoc signing (`"signingIdentity": "-"`) satisfies Apple silicon's must-be-signed rule. Users still have to allow the app in Privacy & Security.

**macOS, Electron:** the same Apple Developer Program enrolment ("requires an annual fee"), done through Electron Forge, which wraps `@electron/osx-sign` and `@electron/notarize` ([Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)). The `.app` "can only be signed when building on a host macOS platform" ([@electron/packager README](https://github.com/electron/packager/blob/main/README.md)). Squirrel.Mac auto-update requires a signed app.

**Windows, Tauri** ([Windows signing](https://v2.tauri.app/distribute/sign/windows/)):

- Unsigned apps run but trigger SmartScreen. Windows 11 Smart App Control "blocks unknown unsigned apps even if they weren't downloaded from the browser".
- "EV and OV certificates now build SmartScreen reputation the same way". Reputation accrues per certificate across releases.
- Options are a `.pfx` certificate imported in CI, Azure Key Vault via `relic`, Azure Artifact Signing (formerly Trusted Signing), or any tool via `signCommand`.

**Windows, Electron:** the same options through `@electron/windows-sign`. Electron's docs call Azure Trusted Signing "the cheapest option". Availability is limited to certain countries.

**Free option for open source:** [SignPath Foundation](https://signpath.org/) offers free code signing certificates to OSS projects. Its page does not say whether macOS is covered; read it as Windows.

**Linux:** no platform signing requirement. The existing release already attests build provenance, and that would extend to the bundles.

## 5. Building in GitHub Actions for the five targets

Tauri's [official GitHub pipeline](https://v2.tauri.app/distribute/pipelines/github/) example matrix is exactly Wirdigen's five targets:

| Target | Runner | Args |
|---|---|---|
| macOS Apple silicon | `macos-latest` | `--target aarch64-apple-darwin` |
| macOS Intel | `macos-latest` | `--target x86_64-apple-darwin` |
| Linux x86_64 | `ubuntu-22.04` | — |
| Linux aarch64 | `ubuntu-22.04-arm` | — |
| Windows x86_64 | `windows-latest` | — |

- Linux needs `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf xdg-utils` (same page). That is a new apt step, not a new toolchain.
- **Linux aarch64 must build on an arm64 machine.** `linuxdeploy` cannot cross-compile, so "ARM AppImages can only be built on ARM devices or emulators" ([AppImage](https://v2.tauri.app/distribute/appimage/)).
  - The page says the `-arm` runners are "only available in public repos". Wirdigen is public.
  - The emulated fallback (`pguyot/arm-runner-action`) takes about an hour uncached.
  - GitHub lists `ubuntu-22.04-arm`, `ubuntu-24.04-arm` and `ubuntu-26.04-arm` as standard runners for public repos ([GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)).
  - **This differs from the CLI**, which cross-builds `aarch64-unknown-linux-musl` with `cross` on `ubuntu-latest`. The desktop job needs its own runner label.
- **Build on the oldest base you intend to support**, because glibc versions only go up ([AppImage](https://v2.tauri.app/distribute/appimage/)). Tauri's example uses `ubuntu-22.04`. The CLI's musl static binaries never had this constraint.
- **Tests:** `tauri-driver` WebDriver testing works on Windows and Linux only. "macOS has no WKWebView driver tool available" ([WebDriver](https://v2.tauri.app/develop/tests/webdriver/)). A Linux job under Xvfb can smoke-test the real WebKitGTK shell.
- **Electron:** packaging fetches the prebuilt Electron binary for the target platform and arch. `@electron/packager` lists Linux arm64 among its targets ([README](https://github.com/electron/packager/blob/main/README.md)), so the arm64 Linux bundle can be produced on an x64 runner as long as there are no native Node modules. macOS signing still needs a macOS runner.
- **PWA:** a static build, deployable with whatever hosts the web editor.

## 6. Fit for a small, Rust-centred project

- **Tauri:**
  - The shell is a Rust crate (e.g. `crates/wirdigen-desktop` or `editor/src-tauri`) built by Cargo under the pinned `rust-toolchain`. It fits `cargo deny`/Dependabot habits and the existing release matrix.
  - The desktop app stays "the same web build" with only a file-access adapter (Tauri dialog/fs) swapped in for the browser's.
  - Option, not needed: the shell could call the `wirdigen` crate natively through a Tauri command instead of WASM. The map decided WASM everywhere, and WASM keeps the two builds identical.
- **Electron:**
  - Adds a second packaging ecosystem (Node, Forge or electron-builder) plus a security-update obligation every 8 weeks, for consistency benefits the browser build cannot have anyway.
  - It is the better pick only if the WebKitGTK spike fails badly.
- **PWA:** keep it as a property of the browser editor (manifest plus service worker, so it works offline and installs in Chromium). It cannot be the desktop app while Firefox and Safari refuse save-in-place.

## For a human to decide

1. **Signing budget and identity.**
   - Apple Developer Program enrolment (annual fee) for notarised macOS builds, or ship ad-hoc-signed builds with an "allow in Privacy & Security" note.
   - Windows: SignPath Foundation (free for OSS), Azure Artifact Signing (paid, country-limited), or unsigned with SmartScreen warnings.
   - The CLI is unsigned today, so this is a new release-process cost whichever shell wins.
2. **Linux package formats:** `.deb` + `.rpm` (small, distro WebKitGTK) and/or AppImage (70+ MB, portable). Flatpak is another route not researched here.
3. **Oldest Linux supported:** building on `ubuntu-22.04`/`ubuntu-22.04-arm` sets the glibc and WebKitGTK 4.1 floor.
4. **Auto-update or not.** Tauri's updater plugin and Electron's autoUpdater both need signed artifacts. Not researched in depth.

## Open points for a spike

- Build a minimal Tauri v2 app with CodeMirror 6 and a `wasm-bindgen` module. Run it on WebKitGTK 2.50/2.52 (Ubuntu 22.04/24.04 updates, x86_64 and arm64) to confirm WebKit bug 259441 no longer reproduces, and on an NVIDIA machine for the DMABUF issue.
- Measure real bundle sizes per format (`.dmg`, `.msi`/NSIS, `.deb`, `.rpm`, AppImage) with the editor's actual JS and WASM.
- Confirm that dialog-granted fs scope covers "Save" (overwrite) and "Save As" without a broad static scope, and decide how "recent files" survive restarts.
- Check that `WebAssembly.instantiateStreaming` gets `application/wasm` from Tauri's custom protocol on all three platforms, or fall back to `instantiate` on an `ArrayBuffer`. Not verified in any source read here.
