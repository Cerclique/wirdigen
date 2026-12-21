# The editor lives in this repository and ships from the same tags

The Wirdigen editor is part of this repository, not a project of its own. Its TypeScript UI lives in a top-level `editor/` folder, and its WASM wrapper is a workspace crate, `crates/wirdigen-wasm` (ADR 0023). `release.yml` builds and releases the editor from the same `vX.Y.Z` tags as the library and the CLI, with one version: `verify` fails a release unless the tag, the Cargo manifest and `editor/package.json` agree.

The editor depends on things that change with the library in the same commit: Diagnostic names and messages, the JSON Schema, and the `annotate` facts behind the `unstable-editor` feature, which is pinned exactly and outside semver. In one repository, a library change that moves any of them fails the editor's CI on the same PR, and each tag holds a library and an editor known to work together.

## Consequences

- The repository has a second language and toolchain: Node, npm and Vite beside Cargo. `editor/` carries its own `package.json` and lockfile, and Dependabot gets npm and `docker` entries for it.
- CI gains the editor's jobs (`editor`, `editor-e2e`, `wasm`, `desktop-e2e`), gated by a `changes` job so they can be required checks without running on every Rust-only PR. Any change to `crates/wirdigen/**` runs them, since it can move `annotate` or the Diagnostics.
- A release ships the CLI, the editor's web build (zip and container image) and the desktop installers together. A failed editor or desktop job blocks publishing.
- The editor's Docker files live in `editor/docker/`, apart from the top-level `docker/` that holds the CI Wireshark images.
- The book stays the one documentation site; the editor links to it.

## Considered Options

- **A separate repository for the editor**: rejected. It would consume `wirdigen` through a published, stable API, but the editor needs facts that ADR 0012 keeps private; an exact pin across two repositories means a release in one for every library change in the other, and a broken pairing is found only after both are released.
- **An independent editor version and release cadence**: rejected. The editor and `wirdigen-wasm` pin the library exactly, so an editor release always names one library version anyway; one version keeps "which library does this editor run" answerable from the About panel.
- **The UI inside `crates/`**: rejected. It is not a Rust crate, and Cargo and npm tooling are easier to keep apart with a top-level folder.
