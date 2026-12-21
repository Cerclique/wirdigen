# The editor gates 1.0.0, and its UI is outside semver

`1.0.0` is not released until the editor is. The editor ships in the same pre-releases as the library and the CLI (`1.0.0-alpha.N` → `-beta.N` → `-rc.N`, ADR 0003) and in every release after, in lockstep (ADR 0021).

ADR 0001's contract does not grow. The editor's UI is not one of the surfaces it covers: its lenses, commands, shortcuts, layout, house style for the YAML it writes, and quick fixes may change in any release, minor or patch. Neither are `wirdigen-wasm`'s exports and JSON, nor the `unstable-editor` feature of `wirdigen` (ADR 0023). The four covered surfaces stay as they are: the Protocol Description format, the library's Rust API with default features, the CLI, and Dissector behaviour.

The editor is how many users will meet Wirdigen, so a `1.0.0` without it would promise stability to a product that is not finished. But the UI is still being learned from use; freezing it under semver would make every better shortcut or layout a major release.

## Consequences

- This amends the v1 spec: the editor is no longer "after v1" (spec §1 and §14), and ADR 0012's "later WASM surface" is the editor's private crate (ADR 0023).
- What the editor saves is a Protocol Description under the format's contract. A file it writes is read the same way by the CLI of that release, whatever its UI did to produce it.
- `cargo-semver-checks` keeps guarding only the default-feature Rust API; nothing guards the editor's UI across releases.
- The changelog lists editor changes like any others, but none is flagged as breaking for being a UI change.

## Considered Options

- **Ship `1.0.0` first and the editor after**, as the v1 spec planned: rejected. The editor needs library changes (`annotate`, a resolved model before `ValidDescription`, candidate listing per resolver) that are easier to make before the API is frozen, and its users would meet a `1.x` library with a `0.x` editor beside it.
- **Bring the editor's UI under semver**: rejected. No user scripts the UI; what they depend on is the file it writes, and that is already covered.
- **An editor version of its own, outside the `1.0.0` numbering**: rejected by ADR 0021's single version.
