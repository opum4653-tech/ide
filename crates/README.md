# NinIDE Host Core (Rust)

Rust workspace providing the privileged local backend of NinIDE Electron.

Mirrors PI-Desktop's `crates/host-core` design with adaptations for NinIDE
(different scope: secrets/permissions/sessions/workspace/audit —
**5 independent sub-capabilities**).

## Layout

| Crate               | Folder    | Owns                                                |
|---------------------|-----------|-----------------------------------------------------|
| `ninide-host-core`  | `host`    | aggregator: tokio main + NDJSON JSON-RPC dispatcher |
| `ninide-error-codes`| `errors`  | error codes mirroring `@ninide/shared/error-codes`  |
| `ninide-audit-types`| `audit`   | audit entry serde model (cross-crate shared)        |
| `ninide-db`         | `db`      | SQLite schema + migrations                          |
| `ninide-ignore`     | `ignore`  | `.ninideignore` loader                              |

## Quick build

```bash
cargo build --release -p ninide-host-core
cargo test --workspace
```

## Cross-compile matrix (8 targets)

Mirrors the v1 plan §6 binary dispatch matrix. Same artifacts
`electron-builder` consumes via `extraResources: bin/`.

| OS       | Architecture | Triple                          | Cross image                                                | Artifact name                          |
|----------|--------------|----------------------------------|------------------------------------------------------------|----------------------------------------|
| macOS    | arm64        | `aarch64-apple-darwin`           | *(native, run on `macos-latest`)*                          | `ninide-host-core-darwin-arm64`      |
| macOS    | x64          | `x86_64-apple-darwin`            | *(native, run on `macos-latest`)*                          | `ninide-host-core-darwin-x64`        |
| Linux    | x64-gnu      | `x86_64-unknown-linux-gnu`       | `ghcr.io/cross-rs/x86_64-unknown-linux-gnu:main`           | `ninide-host-core-linux-x64`         |
| Linux    | arm64-gnu    | `aarch64-unknown-linux-gnu`      | `ghcr.io/cross-rs/aarch64-unknown-linux-gnu:main`          | `ninide-host-core-linux-arm64`       |
| Linux    | x64-musl     | `x86_64-unknown-linux-musl`      | `ghcr.io/cross-rs/x86_64-unknown-linux-musl:main`          | `ninide-host-core-linux-x64-musl`    |
| Linux    | arm64-musl   | `aarch64-unknown-linux-musl`     | `ghcr.io/cross-rs/aarch64-unknown-linux-musl:main`         | `ninide-host-core-linux-arm64-musl`  |
| Windows  | x64          | `x86_64-pc-windows-msvc`         | `ghcr.io/cross-rs/x86_64-pc-windows-msvc:main`             | `ninide-host-core-windows-x64`       |
| Windows  | arm64        | `aarch64-pc-windows-msvc`        | `ghcr.io/cross-rs/aarch64-pc-windows-msvc:main`            | `ninide-host-core-windows-arm64`     |

### One-off build (local dev)

```bash
# Pick the triple you need (macOS builds need a macOS host):
cargo build --release --target aarch64-apple-darwin   -p ninide-host-core
cargo build --release --target x86_64-apple-darwin    -p ninide-host-core
cargo build --release --target x86_64-unknown-linux-gnu -p ninide-host-core

# For non-host triples, install cross once:
cargo install cross --locked

# Then cross-build (cross handles sysroot + linker):
cross build --release --target aarch64-unknown-linux-gnu  -p ninide-host-core
cross build --release --target x86_64-unknown-linux-musl   -p ninide-host-core
cross build --release --target aarch64-unknown-linux-musl  -p ninide-host-core
cross build --release --target x86_64-pc-windows-msvc      -p ninide-host-core
cross build --release --target aarch64-pc-windows-msvc     -p ninide-host-core
```

### CI

`.github/workflows/rust-host-core.yml` runs the full 8-target release matrix
plus `cargo test` on 3 native platforms plus `cargo clippy -D warnings`.
Artifacts upload as `ninide-host-core-{os}-{arch}{,-musl}` and the
release workflow downloads them when packaging the Electron build.

## Where the binary ends up

The TypeScript side reads the binary path via
`packages/runtime/ninide-host-runtime/src/host-binary.ts::resolveHostBinary()`
(PI-Desktop `resolveHostBinary` clone). The resolver tries, in order:

1. `PI_NINIDE_HOST_BIN` env override
2. `process.resourcesPath/bin/ninide-host-core{,.exe}` (packaged)
3. `target/debug/ninide-host-core{,.exe}` (monorepo dev)
4. `target/release/ninide-host-core{,.exe}` (monorepo build)

If none exist, it throws and the user sees a clear message
("run `cargo build -p ninide-host-core` first"). This mirrors the
PI-Desktop ADR 0011 binary dispatch.

## Adding a new triple

1. Add an `include:` entry under `rust-cross-release.matrix` in
   `.github/workflows/rust-host-core.yml`.
2. Add the row to the table above.
3. Run the new build locally:
   `cross build --release --target <new-triple> -p ninide-host-core`
4. Verify the binary still passes `file` + ldd smoke checks.
