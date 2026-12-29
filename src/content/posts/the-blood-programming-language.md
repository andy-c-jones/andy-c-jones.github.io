---
title: "Blood: A Language That Puts Correctness and Testability First"
date: '2026-12-29'
author: "Andrew 'AJ' Jones"
description: "A tour of the Blood programming language through a small multiplayer game, compared with Rust and C#."

tags: ['Blood', 'Rust', 'C#', 'Programming Languages', 'Testing']
categories: ['Software Development']

image:
    url: '/images/abstract-hero-05.svg'
    alt: 'abstract geometric gradient artwork'

---

I have been building a small browser-based multiplayer platformer in [Blood](https://github.com/anomalyco/blood), a pre-alpha systems language. What makes Blood interesting to me is that it **prioritises correctness and testability over compile time**. Integer overflow is checked in every build mode, including release. Every function declares the failures it can raise and the outside-world services it touches. A package has to say which capabilities, like the network or the file system, it and each of its dependencies may use. Tests sit next to the code as first-class syntax. All of that is extra work for the compiler. The toolchain responds by caching what it has already checked and running only the tests a change can affect, rather than by cutting the checks. I haven't benchmarked Blood's compiler against `rustc` or `dotnet build`, so I can't give you numbers. But reading the language reference, it's clear where the trade-off sits.

The two languages I use most are Rust and C#, so I'll compare each feature with them as I go. Every Blood snippet below comes from the game, trimmed for length. The game is a private project, so I'm quoting it inline rather than linking to it. Blood is changing almost daily and has no backwards compatibility before 1.0, so treat the syntax as a snapshot of toolchain `0.0.26`.

The game has a deterministic integer simulation (`game.sim`), a binary wire protocol (`game.protocol`), a WebAssembly client module and a native server (`game.gateway`) that talks to Postgres. The same simulation and protocol source compiles into both the browser and the server.

### Workspaces, packages and namespaces

A workspace lists its member packages and pins the toolchain version:

```blood
Workspace {
    toolchain: "0.0.26"
    members: ["src/shared/sim", "src/shared/protocol", "src/client", "src/server/accounts", "src/server/gateway", ...]
}
```

Each package has a `package.blood` manifest, written in Blood's own struct syntax rather than TOML, JSON or XML:

```blood
/// `game.protocol`: the binary messages between the browser client and the game server.
Package {
    name: "game.protocol"
    caps: []
    deps: [
        Dep { name: "game.sim", caps: [] }
    ]
}
```

Source files start with a `namespace` line, and there are no imports. You refer to anything outside your namespace by its full dotted path, so the protocol code writes `game.sim.Player` and `game.sim.EnemyKind` every time:

```blood
namespace game.protocol

@derive(Copy, Eq, Show)
pub struct PlayerSnap {
    pub id: u16,
    pub p: game.sim.Player,
    pub progression: game.sim.Progression,
    pub respawn_tick: u32,
}
```

**Rust** has the same pieces in a different form. A Cargo workspace lists its members, `rust-toolchain.toml` pins the compiler, and each crate has a `Cargo.toml`. Rust has `use` imports, though, so nobody types full paths everywhere.

**C#** spreads this across a solution file, a `.csproj` per project with `ProjectReference`s, and `global.json` to pin the SDK. Like Rust, it relies on `using` directives.

Without imports, Blood code is wordier, and I did find the long paths noisy at first. In exchange, every line tells you exactly where a name comes from, which helps when reviewing a diff without an IDE.

### Capabilities and grants

This is the feature I haven't seen in either Rust or C#. Each package and dependency declares which host capabilities it may use. The shared simulation and protocol declare `caps: []`, so they are pure: they cannot touch the clock, file system or network, even by accident. That is part of what makes the simulation safe to run identically in the browser and on the server.

The game server is allowed more, and each dependency lists exactly what it may use:

```blood
Package {
    name: "game.gateway"
    entry: "game.gateway.main"
    deps: [
        Dep { name: "game.sim", caps: [] }
        Dep { name: "game.protocol", caps: [] }
        Dep { name: "http", source: .Blood, caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Dep { name: "pg", source: .Blood, caps: [.Clock, .Fs, .Net, .Random] }
    ]
}
```

The workspace also has `grants`, which give capabilities to *transitive* dependencies:

```blood
grants: [
    Grant { via: ["http", "schedule"], caps: [.Clock] }
    Grant { via: ["http", "tls"], caps: [.Fs] }
    Grant { via: ["http", "tls.io"], caps: [.Fs, .Net] }
]
```

From the docs and the manifest, my reading is that `via` is the dependency path, so the first grant lets `schedule` (pulled in by `http`) use the clock. When a new package needs grants like these, `blood pkg add` prints the `Grant` lines for you to add yourself, rather than adding them silently. I haven't dug into the exact rules for how `via` paths are matched, so take that interpretation with some caution.

**Rust** has no equivalent. Any crate in your dependency tree can call `std::fs` or open a socket. The closest tools are `#![forbid(unsafe_code)]` and supply-chain audits such as `cargo-vet` or `cargo-deny`, which check *who* published a crate, not *what* it is allowed to do.

**C#** had Code Access Security in the .NET Framework, but it isn't supported in .NET Core or later. A NuGet package can do anything your process can.

Blood's approach has costs. It's another manifest to maintain, and the first time I added `http` I had to understand why a scheduling library needed the clock. Even so, I'd rather the dependency tree had to declare that up front.

### Services: `needs` and `provide`

Capabilities say what a *package* may use. Services say what a *function* uses. Anything outside the program, such as the clock, environment variables, the network or the database socket, is a service, and a function lists the services it touches in a `needs` clause. Here is the server's account set-up:

```blood
priv fn env_or(name: str, fallback: str) -> str needs { std.sys.Env } {
    std.sys.Env.var(name) ?? fallback
}

priv fn init_accounts(cfg: pg.Config)
    needs { std.sys.Net, std.sys.Dns, std.sys.Poll, std.sys.Clock, std.sys.Random, std.sys.TlsRoots }
    fails { pg.Error } {
    let db = game.accounts.open(cfg)?
    defer pg.Conn.close(move db)
    game.accounts.migrate(mut db)?
}
```

Something has to supply those services. In `main`, `provide { std.sys.Host }` wires in the real operating system:

```blood
pub fn main() -> u8 {
    provide { std.sys.Host } {
        let port_text = env_or("PORT", "8080")
        let web_dir = env_or("WEB_DIR", "/app/web")
        // ...
    }
}
```

You can define your own services too. The game's smallest server declares one with two operations, gives it a `layer` (an implementation), and lets `@derive(http.Api)` generate the HTTP routing:

```blood
@derive(http.Api)
pub service Smoke {
    @http.get(path: "/")
    fn greet() -> str

    @http.get(path: "/health")
    fn health() -> str
}

priv layer Smoke.Live: Smoke {
    fn greet() -> str { "hello from Blood" }
    fn health() -> str { "ok" }
}

pub fn main() fails { std.sys.IoError, http.RouteConflict } {
    provide { std.sys.Host, Smoke.Live, Smoke.Http.App } {
        let listener = http.listen_on(http.ANY_ADDR, 8080)?
        // ...
    }
}
```

The testability payoff is that a test can `provide` a different layer for the same service. The standard library ships deterministic ones, such as a fixed clock and an in-memory file system. The game doesn't use them yet: I've kept the simulation pure so its tests don't need any services. This example is from Blood's language reference, not from the game:

```blood
test "fixed clock starts at zero" {
    provide { std.sys.Clock.Fixed } {
        assert std.sys.Clock.now() == 0
    }
}
```

**C#** gets the same testability through constructor injection. You'd take a `TimeProvider` (or your own `IClock` interface), register it with the DI container, and pass a fake in tests:

```csharp
public sealed class AccountStore(TimeProvider clock, NpgsqlDataSource db)
{
    public async Task MigrateAsync() { /* ... */ }
}
```

That works well, and `TimeProvider` is now in the base library. But it's a convention. Nothing stops a method from calling `DateTime.UtcNow` or `File.ReadAllText` directly, and the type system won't tell you it did.

**Rust** usually does this with traits and generics (`fn init<C: Clock>(clock: &C)`) or by passing `Arc<dyn Clock>`. It's checked by the compiler, but it's opt-in per dependency and spreads generic parameters through your signatures.

In Blood, the compiler enforces it: a function that calls `std.sys.Env.var` without `needs { std.sys.Env }` doesn't compile. The downside is that a function deep in the call stack has to repeat all of its callees' services. You can see that in the long `needs` list on `init_accounts`, and the function that runs the server's socket loop lists nine services.

### Failures: `fails`, `fail`, `?` and `catch`

A function lists what it can fail with in a `fails` row, and `fail` raises one. When a player switches channels on the server:

```blood
@derive(Copy, Eq, Show)
pub enum SwitchError {
    Unavailable
    Full
}

pub fn Layers.change(mut d: Layers, from: InstanceKey, id: u16, channel: u8) -> InstanceKey fails { SwitchError } {
    if channel == from.channel || channel == 0 || channel.to_u64() > game.protocol.MAX_CHANNELS {
        fail .Unavailable
    }
    let to = InstanceKey { map: from.map, channel }
    d.relocate(from, to, id, game.sim.spawn_x(), true)?
    to
}
```

The return type stays `InstanceKey`, not a wrapped result. `?` passes a failure up, `??` swaps a failure or `.None` for a default, and `try ... catch` handles failures by type. Inside the account store, a parse failure is turned into a database protocol error:

```blood
let n = try { std.num.parse_i64(s)? } catch {
    std.Malformed { .. } => fail .Protocol("invalid character coordinate"),
    std.Overflow {} => fail .Protocol("invalid character coordinate"),
}
```

A `catch` has to cover every failure the body can raise, or explicitly re-raise the rest with `_ => ?`.

**Rust** is the closest match. You'd return `Result<InstanceKey, SwitchError>`, use `?` in the same way, and `match` on the error. The difference is that Blood keeps the success type unwrapped and lists failures separately, a bit like Java's checked exceptions without the class hierarchy:

```rust
pub fn change(&mut self, from: InstanceKey, id: u16, channel: u8) -> Result<InstanceKey, SwitchError> {
    if channel == from.channel || channel == 0 || u64::from(channel) > MAX_CHANNELS {
        return Err(SwitchError::Unavailable);
    }
    let to = InstanceKey { map: from.map, channel };
    self.relocate(from, to, id, spawn_x(), true)?;
    Ok(to)
}
```

**C#** would throw an exception, or return a hand-rolled result type. Exceptions don't appear in the signature, so a caller has no compile-time reminder that `Change` can fail with "channel full". This is one of the things I miss most in C# after writing Rust, and Blood has it too.

### Tests next to the code

A test is a `test` block with a sentence for a name and plain `assert` statements. By convention, tests live in a sibling `*_tests.blood` file in the same namespace, so they can see private helpers. Here's one of the knockback tests from the simulation:

```blood
test "a contact hit hops the player up and just clear of the enemy, overriding held input" {
    let fhs = MapId.PondMeadow.footholds()
    let duck = Enemy.spawn(.Duck, 480, 480, 1000)
    let p = Player { x: 500 * FP, y: GROUND_Y, combo: 2, atk_t: 4 }
    assert p.body().overlaps(duck.body())
    p.knock_from(duck.x, duck.def().half_w)
    assert p.vx > 0 && p.vy == KNOCK_VY && !p.on_ground
    for _ in 0..KNOCK_LOCK_TICKS {
        p.step(BTN_LEFT | BTN_ATTACK, fhs)
    }
    assert !p.body().overlaps(duck.body())
}
```

A failing `assert` reports the concrete values on each side, so there's no need for an assertion library. Tests can use `?` without declaring a `fails` row, because the test infers it. That keeps tests of fallible code short:

```blood
test "a garbled request line is malformed" {
    let bad = try { parse_request("HELLO")?; false } catch { std.Malformed { .. } => true }
    assert bad
}
```

The protocol tests show what "correctness first" looks like in practice. Every possible truncation of a snapshot must decode as `Malformed`, never crash, and two thousand random byte strings must never trap either decoder:

```blood
test "every truncation of a snapshot is malformed, never a trap" {
    let out = std.bytes.Bytes.new()
    encode_snapshot(sample_snapshot(), mut out)
    let whole = out.view_of()
    for n in 0..whole.len() {
        let bad = try { decode_server(whole[0..n])?; false } catch { std.Malformed { .. } => true }
        assert bad
    }
}
```

`blood test` doesn't just run everything. Given a source file, it runs that file's sibling tests plus tests for its direct callers, and it skips tests whose results can't have changed since the last run. Most of my edit loop is `blood test`, with `blood check` and `blood lint` saved for the end.

**Rust**'s `#[test]` functions in a `#[cfg(test)] mod tests` are similar in spirit, sitting beside the code with access to private items. The differences are test names (Rust uses identifiers), `assert_eq!` versus plain `assert`, and that `cargo test` reruns everything in the crate.

**C#** usually puts tests in a separate project with xUnit, NUnit or MSTest. That means test-only `InternalsVisibleTo`, an assertion library for good failure messages, and `dotnet test` running the whole project unless you filter it. Its tooling, such as IDE test explorers, coverage and mature mocking libraries, is far ahead of Blood's.

### Ownership without a garbage collector

Blood checks ownership at compile time, so there's no garbage collector. `let` bindings are mutable by default. A parameter is a read-only borrow unless it is declared `mut` (exclusive) or `move` (takes ownership), and the call site has to say so too:

```blood
pub fn to_slots(p: game.sim.Player, mut out: [i32], at: u64) {
    out[at] = p.x
    out[at + 1] = p.y
    // ...
}

// at a call site
to_slots(p, mut s, 0)
```

Moving an avatar from one channel to another is explicit:

```blood
let a = d.active[src].game.detach(id) catch { std.NotFound { .. } => fail .Unavailable }
// ...
d.active[dst].game.avatars.push(move a)
```

A type opts into bitwise copying with `@derive(Copy)`. Anything else is moved or explicitly `.clone()`d. A method is a function whose first parameter is the type, written `Type.name`, and dot calls supply `mut` for you:

```blood
pub fn Progression.take_damage(mut p: Progression, damage: u8) -> bool {
    if damage >= p.hp {
        p.hp = 0
        return true
    }
    p.hp -= damage
    false
}
```

**Rust** is the obvious comparison: `&`, `&mut` and moves, with the same call-site `&mut s`. Blood's `let` is mutable by default, and in the game code I haven't had to write a lifetime annotation. I can't yet say whether that's because Blood's model is simpler or because my game hasn't hit the cases where Rust would need them. Rust's borrow checker is far more battle-tested.

**C#** has a garbage collector, `ref`/`in`/`out` parameters and value-type `struct`s, but no ownership checking. That's far less to think about day to day. For a game server's tick loop, though, I like knowing there will be no GC pauses.

### Enums, pattern matching and `is`

Enums carry data, `match` must be exhaustive, and `is` tests a pattern and binds what it finds. The game's channel code uses three forms constantly:

```blood
// early exit if absent
let .Some(at) = d.find(key) else { return }

// test and bind in an if
if d.find(key) is .Some(at) {
    d.active[at].game.input(id, seq, buttons)
}

// exhaustive match
let at = match d.find(key) {
    .Some(i) => i,
    .None => d.activate(key),
}
```

The leading dot (`.Some`, `.Duck`) means the enum is inferred from the expected type.

**Rust** has the same three forms: `let Some(at) = ... else { return };`, `if let Some(at) = ...`, and `match`. Coming from Rust, this part of Blood felt familiar straight away.

**C#** has come a long way with switch expressions and `is` patterns (`if (layers.Find(key) is int at)`). C# 15 adds `union` types and closed hierarchies with exhaustive matching, which closes much of the gap. Until then, I've modelled these with records and an abstract base class, and accepted a default arm the compiler insists on.

### Derives

`@derive` generates implementations from a type's shape. In the game, `@derive(Copy, Eq, Show)` appears on most simulation and protocol types, `@derive(std.Json)` gives the account endpoints JSON encoding, and `@derive(http.Api)` turns a service into a router, as shown above:

```blood
@derive(std.Json)
priv struct Credentials {
    login: str,
    password: str,
}
```

**Rust**'s `#[derive(Clone, Copy, PartialEq, Eq, Debug)]` and serde's `#[derive(Serialize, Deserialize)]` are the direct equivalents. **C#** gets equality and `ToString` from `record` types, and JSON from `System.Text.Json`, optionally with a source generator.

### Checked arithmetic and explicit conversions

Overflow on `+`, `-` and `*`, division by zero, and out-of-range indexing trap in *every* build mode, not just debug. There is no `as` cast either: conversions are methods such as `.to_u8()` and `.to_u32()`. This is why the simulation's damage code checks before it subtracts (see `take_damage` above), and why `Progression.award` widens before adding:

```blood
pub fn Progression.award(mut p: Progression, xp: u16) {
    let remaining = p.xp + xp.to_u32()
    // ...
}
```

A trap ends the whole process, so code that handles untrusted client data must use recoverable operations. That's why the decoders are tested so heavily.

To be fair, Blood's narrowing conversions aren't checked. According to the reference, `.to_u8()` on a larger integer keeps the low bits without trapping, just like Rust's `as`. You still have to range-check before narrowing, as the client does with `map_code > 255`.

**Rust** panics on overflow in debug builds but wraps in release unless you set `overflow-checks = true` in your profile. Blood makes the safer choice the default.

**C#** is unchecked by default and wraps silently unless you use `checked` blocks or turn on `CheckForOverflowUnderflow`. In both languages, I've seen release-only bugs that Blood's default would have caught in testing.

### Loops that carry state, and `for ... else`

A `loop` can declare typed state and pass the next state to `continue(...)`. The server's socket flush loop:

```blood
let sent: Step = loop (at: u64 = 0) {
    if at == c.outbox.len() {
        break .Moved(at)
    }
    match write_some(fd, c.outbox, at) {
        .Moved(n) => continue(at + n),
        .Blocked => break .Moved(at),
        _ => break .Failed,
    }
}
```

A `for` can have an `else` for when it finishes without `break`, and both are expressions:

```blood
let used = for inst in d.active {
    if inst.game.contains(id) { break true }
} else { false }
```

**Rust** has `loop` with `break value` but no loop state or `for ... else`. You'd write `let used = d.active.iter().any(|inst| inst.game.contains(id));`, which I think reads better here. **C#** would use `d.Active.Any(inst => inst.Game.Contains(id))` with LINQ. Blood's version is more general, but for simple searches the iterator style is clearer.

### `defer`

`defer` schedules clean-up for when the block exits:

```blood
let db = game.accounts.open(cfg)?
defer pg.Conn.close(move db)
game.accounts.migrate(mut db)?
```

**Rust** would close the connection in its `Drop` implementation, so you'd write nothing. **C#** would use `await using var db = ...`. Blood's version is explicit, which I like for resources like sockets, but you have to remember to write it. The reference also warns that `defer` runs on structured exits, not traps, which fits with "a trap ends the process".

### One codebase for native and WebAssembly

The simulation uses only integers ("subpixels") so native and wasm builds compute identical results. The client package compiles the same `game.sim` and `game.protocol` packages to WebAssembly, and lists the symbols it exports in its manifest:

```blood
Package {
    name: "game.client"
    caps: []
    ffi: Ffi { symbols: ["player_step", "encode_input", "decode_server", ...] }
    deps: [
        Dep { name: "game.sim", caps: [] }
        Dep { name: "game.protocol", caps: [] }
    ]
}
```

An `@export` function is what the JavaScript host calls every tick for client-side prediction:

```blood
@export("player_step")
pub fn player_step(mut st: [i32], buttons: u32, map_code: u32) -> i32 {
    if st.len() < PLAYER_SLOTS || map_code > 255 {
        return -1
    }
    let .Some(map_id) = game.sim.map_id(map_code.to_u8()) else { return -1 }
    let p = from_slots(st)
    p.step((buttons & game.sim.BUTTON_MASK.to_u32()).to_u8(), map_id.footholds())
    to_slots(p, mut st, 0)
    0
}
```

The client test then checks that the exported function and the native simulation agree, tick for tick:

```blood
for i in 0..90 {
    let b: u8 = if i < 10 { game.sim.BTN_RIGHT | game.sim.BTN_PORTAL } else { 0 }
    p.step(b, fhs)
    assert player_step(mut s, b.to_u32(), game.sim.MapId.DuckTown.code().to_u32()) == 0
}
assert from_slots(s) == p && p.y == 415 * game.sim.FP
```

**Rust** is excellent at this. With `wasm-bindgen` you'd write `#[wasm_bindgen] pub fn player_step(st: &mut [i32], buttons: u32, map_code: u32) -> i32` and share the crate in the same way, and the ecosystem is far more mature.

**C#** can run in the browser through Blazor WebAssembly and `[JSExport]`, but that ships the .NET runtime, so the download is much bigger. It's a better fit for whole applications than for a small prediction module.

### The trade-offs

Blood isn't a free lunch:

- **It's pre-alpha.** Syntax changes between releases, and some of the crypto and TLS packages are explicitly unaudited. I pin the toolchain and upgrade on purpose.
- **Windows support is experimental**, so I build and test in Linux containers.
- **The checks have a cost.** Overflow checks in release, enforced service and capability rows, and fail-closed privacy rules all give the compiler more work and give you more to write. The toolchain's answer is caching and running only affected tests, not fewer checks. If fast cold builds are your top priority, Rust and Blood both make you wait for the checking, and C# will feel quicker.
- **The ecosystem is small.** Blood ships a surprising number of first-party packages, including `http`, `pg`, JSON and property testing. But you won't find the depth of crates.io or NuGet, or the IDE support of Rust Analyzer or Rider.

What keeps me writing Blood for this project is that the language makes the things I already value structural. In C#, I *choose* to inject the clock and write the tests. In Rust, I *choose* to turn on overflow checks. In Blood, the default is the careful option, and the compiler won't let me forget it.
