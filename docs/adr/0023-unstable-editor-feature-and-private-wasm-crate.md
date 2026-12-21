# The editor reaches the private model through an `unstable-editor` feature and a private wasm crate

The editor's structured view needs facts that only the library knows: each node's kind, its bit width and offset, where every Field Path, Type name and Enum name resolves, and which Field Paths can be reached from each Expression. ADR 0012 keeps the description model private, and the editor must not grow a second copy of the three resolvers (ADR 0016) or of bit sizing.

So `wirdigen` gets an **`unstable-editor`** Cargo feature, off by default. It adds a `#[doc(hidden)]` module with `annotate(&Source) -> Vec<Fact>` in plain Rust types, documented as outside ADR 0001. `annotate` takes any text and gives facts whenever the description deserializes, even with Expression or semantic errors, for whatever resolved. With default features the public API is what ADR 0012 has.

The only consumer is **`crates/wirdigen-wasm`**, which is private: `publish = false` on crates.io and not published to npm. It turns `unstable-editor` on, pins `wirdigen = "=x.y.z"`, and owns the JSON the editor reads: Diagnostics and facts with UTF-16 spans, TypeScript types generated with `tsify`. It exports `analyze`, `generate`, `jsonSchema`, `version` and `diagnosticNames`. Its exports and JSON belong to the editor and may change in any release.

## Consequences

- This amends ADR 0012. The "later WASM surface" is this private crate, and the model stays private to every tool but the editor. ADR 0012's "no serialization" holds: serde stays out of `wirdigen`, and `wirdigen-wasm` maps `Fact` into its own structs.
- This amends ADR 0002: `wirdigen-wasm` is `publish = false`, like examples and test helpers. No published crate depends on it.
- The library's earlier stages keep the resolved model that today exists only on the way to `ValidDescription`, and each resolver gets a candidate-listing function next to it. Tests keep them honest: the TypeScript skeleton's kinds must match `annotate`'s on every example and test description, and every candidate a resolver lists must resolve with that resolver.
- Tools other than the editor that need a stable machine interface use the CLI's `--message-format json` (ADR 0013). Publishing `wirdigen-wasm` to npm later, with a stable shape, would be a minor addition.
- The generated `.d.ts` is committed, and CI fails when it drifts, so every change to the editor's contract is a reviewed diff.

## Considered Options

- **A stable accessor on `ValidDescription`**: rejected. It would freeze the fact shape under semver and work only on valid descriptions, while the editor needs facts most when a description has errors.
- **wasm-bindgen bindings inside `wirdigen`**: rejected. ADR 0012 keeps the WASM surface in a crate of its own, and the library stays free of wasm and serde dependencies.
- **A TypeScript copy of the resolvers and bit sizing**: rejected. It would be a fourth resolver, and it would drift from the library's rules (ADR 0016).
- **Publishing `wirdigen-wasm` to npm for v1**: rejected. A public package would need a stable JSON shape before anyone but the editor has asked for one.
- **A `complete()` export for completion**: rejected. Keys and values come from the JSON Schema in TypeScript, and Field Paths from the `scopes` facts `analyze` already returns.
