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

I have been building a small browser-based multiplayer platformer in [Blood](https://github.com/anomalyco/blood), a pre-alpha systems language. What makes Blood interesting to me is that it **prioritises correctness and testability which makes sense but my fear has always been that this must impact compile time**. Integer overflow is checked in every build mode, including release. Effects are typed: every function declares the outside-world services it uses and the failures it can raise, and a test can swap in different handlers. A package has to say which capabilities, like the network or the file system, it and each of its dependencies may use. Tests sit next to the code as first-class syntax, and verification is built in, through refinement types, `requires` and `ensures` contracts, allocation budgets and a fuzzing test runner. All of that is extra work for the compiler. The toolchain's answer is to avoid repeating work via caching.

The people building Blood (the folks at Anomaly
) have also been clear about the kind of ecosystem they want. Dax (@thdxr) put it like this:

> to spell this out clearly, we are going to do everything for blood. everything you need will have a first party option
>
> this will all get tightly vertically integrated into hosting as well
>
> there are so many optimizations that become possible when you have this much control
>
> — [dax (@thdxr), 26 December 2026](https://x.com/thdxr/status/2136891712886972585)

With .NET, Microsoft ships the base class library, ASP.NET Core, Entity Framework Core and the tooling around them, so there's usually a first-party answer to "what do I use for this?". Rust keeps its standard library small on purpose and leaves async runtimes, web frameworks and serialisation to community crates on crates.io, such as Tokio, Axum and Serde. Blood is almost the opposite of Clojure, whose community prefers small, independent libraries that you compose yourself, in the spirit of the Unix philosophy. I suppose the bet is that owning the whole stack lets the toolchain know enough to do things a loose collection of libraries can't and that AI makes the size of project they are undertaking possible. Before AI only a large company like Microsoft could even consider building the amount of ecosystem required themselves and even then they ended up purchasing in things like Nuget and Xamarin from the community where as I assume Anomaly would just make thier own versions with AI agents.

The two languages I use most at the moment are Rust and C#, so I'll compare each feature with them in the post. The Blood snippets come from the game, trimmed for length, unless I say otherwise. Where the game doesn't use a feature yet, I've taken the example from Blood's language reference or its bundled examples, and said so. Blood is changing almost daily and has no backwards compatibility before 1.0, so treat the syntax as a snapshot of toolchain `0.0.26`.

The game has a deterministic integer simulation (`game.sim`), a binary wire protocol (`game.protocol`), a WebAssembly client module and a native server (`game.gateway`) that talks to Postgres. The same simulation and protocol source compiles into both the browser and the server.

### Only re-checking and re-testing what changed

Blood can't magically make the checks it does cheap. It tries not to repeat them: the toolchain keeps a record of what it has already checked and tested, and after an edit it redoes only the work that edit could affect.

#### The compiler and the store

Blood is store-backed. Instead of starting from the files each time, `blood` keeps a store, by default in your user cache directory (`--db DIR` or `$BLOOD_DB` moves it). Edits you make on disk are synced into it, and it keeps the verdicts from earlier `check` and `test` runs. `check`, `test` and `build` never rewrite your source: files stay byte-for-byte as you left them. There's a `blood cache prune --max-gb N` to stop the store growing without limit.

The reference stays quiet on most of the details. It doesn't say how fine-grained invalidation is, though there are hints: runtime traps name the function by hash (`#<fn hash>`), and the advice on splitting big tests talks about keeping "per-function compile, lint, and test work smaller". It also doesn't describe how code generation is cached. So I'll describe what the tools promise, not how they work inside.

All of this reminds me of *The Mess We're In* by the late Joe Armstrong, which I heard him give in person at a functional programming conference in London. It's a great talk. This recording is from Strange Loop:

<div class="video-embed" style="position: relative; aspect-ratio: 16 / 9; margin-block: 1rem; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface-muted); overflow: hidden;">
<iframe src="https://www.youtube-nocookie.com/embed/lKXe3HUG2l4" title="The Mess We're In, by Joe Armstrong (Strange Loop)" loading="lazy" allow="encrypted-media; fullscreen; picture-in-picture" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen style="position: absolute; inset: 0; width: 100%; height: 100%; border: 0;"></iframe>
</div>

[Watch *The Mess We're In* on YouTube](https://www.youtube.com/watch?v=lKXe3HUG2l4)

One of the things he proposes is identifying functions by a hash of their content, so we stop re-implementing and re-storing code that already exists in many places. I do wonder whether Blood could go that far: if two applications written in Blood contained the same function, you wouldn't need two copies of it on your disk. Sadly, I think there would be a lot of security questions to work out first, such as proving that a shared, hashed artefact really is what it claims to be, and keeping each application's capability grants intact. And that isn't what Blood's store is for. As far as the reference says, it's a compile-time cache that saves you recompiling the whole thing every time, not a runtime mechanism for sharing code between applications. Blood only opens a store from inside a project, and the reference doesn't say whether two projects ever share compiled functions. The closest thing is the standard library: the toolchain ships it precompiled, as a `std-store` that sits next to the `blood` binary.

#### The test runner

This is the part that changes my day. `blood test` with a source file doesn't run everything. It runs:

- the file's sibling `*_tests.blood`;
- the tests of that file's direct callers, one hop up the call graph;
- if nothing matches, a wider set.

It also skips tests whose results can't have changed. That's where [typed effects](#typed-effects-services-layers-and-needs) pay off a second time. A test that reaches only pure code is cacheable, so its earlier pass stands until something it depends on changes. A test that reaches a real host effect, such as the file system, the clock or stdout, is marked `HostEffectful` and runs every time. The rule is strict: even `str.clear()` was enough to taint one of my tests. If more than 500 tests are selected, you have to ask for that with `--all-reaching`, but cache hits don't count towards the limit.

My inner loop is just `blood test`, which checks only the selected tests and what they reach. The full gate of `blood check`, `blood lint` and `blood build` waits until I'm done.

#### What this means for CI

The game's design docs make `check`, `lint` and `test` across the whole workspace the gate for every change. That stays reasonable only because tests whose results can't have changed are skipped. My local script keeps the store in a persistent Docker volume named after the toolchain version, so it survives between runs.

The documentation stops there. It doesn't say whether a store can be copied to another machine or shared by CI runners, and there's no remote cache like `sccache`'s. My guess is that restoring the cache directory with your CI provider's cache step would work, the same as my volume, but I haven't tried it in hosted CI. Until I have, I'd treat a fresh runner as a cold start. `--frozen` keeps that run locked and offline.

#### A worked example from the game

Say I change `knock_speed` in `src/shared/sim/hurt.blood`, the function that sets how fast a player flies back when they're hit. Following the game's call graph:

![Diagram of an edit to knock_speed in the game's simulation. Its callers Player.knock_from, Avatar.check_contact, Game.step and Layers.step are re-checked. hurt_tests and the gateway, layers and loot tests that step the world re-run. The 38 tests in sim_tests, protocol_tests, client_tests, progression_tests and the wasm smoke test never reach the edit and can be served from the cache.](/images/blood-affected-tests.svg)

- `blood test src/shared/sim/hurt.blood` runs the two tests in `hurt_tests.blood`, plus tests one hop away in the call graph.
- The full workspace gate re-runs the tests that reach the change: `hurt_tests`, plus the gateway, layers and loot tests that step the world, since `Layers.step` → `Game.step` → `Avatar.check_contact` → `Player.knock_from` → `knock_speed`.
- 38 of the game's 62 tests can't reach `knock_speed`: the rest of the simulation tests, the protocol, the client and the WebAssembly smoke test. Their earlier passes still hold.

This is my reading of the documented rules applied to the game's code, not a trace of a real run. It assumes the cache works per definition or per reach, and as I said above, the reference doesn't say which.

#### Why this suits coding agents

I work on this game with coding agents such as the GitHub Copilot app. An agent's loop is a tighter version of mine: make a small edit, check it, test it, read the output, and go again, often dozens of times in one task. That loop makes the test runner's behaviour matter much more:

- **Less waiting, fewer tokens.** Every full run that re-runs unaffected tests costs wall-clock time, and its output costs context if the agent reads it. Scoping the run to what the edit reaches keeps both small.
- **A clearer signal.** If only the tests that can see the change run, a failure is almost certainly about that change. The agent doesn't have to separate its own breakage from unrelated flaky or slow tests.
- **Results it can trust.** A cached pass is only reused for a pure test, which can't depend on the clock, the network or the disk. A cached "green" isn't hiding a test that would fail on the next run for unrelated reasons.

None of this is specific to agents, and it doesn't make the agent write better code. It just makes each turn of the loop cheaper and more relevant, and that adds up quickly when there are many turns.

#### Compared with Rust

**Rust** does incremental compilation within a crate. It's on by default for dev and test builds and off for release. `cargo` won't rebuild crates that haven't changed. But `cargo test` runs every test in the selected packages unless you pass a name filter, and it has no idea which tests an edit could affect. [`cargo-nextest`](https://nexte.st/) is a faster runner that runs tests in parallel processes. Its filtersets can pick tests by package, including packages that depend on a changed one (`rdeps(...)`), but that works at crate level, not function level. [`sccache`](https://github.com/mozilla/sccache) caches compiler output locally or in remote storage that CI runners share, which is something Blood doesn't document. It doesn't cache incrementally compiled crates, though, and nothing in the standard toolchain caches test *results*.

#### Compared with C#

**C#** builds are incremental at the project level: MSBuild skips targets whose outputs are newer than their inputs, but a change inside a project recompiles that project's assembly. `dotnet test` runs everything in the test projects unless you narrow it with `--filter` on name, category or trait, and choosing that filter is up to you. Change-based selection does exist, but in the tooling, not the language: Azure Pipelines' Visual Studio Test task has a "run only impacted tests" option (Test Impact Analysis), and Live Unit Testing in Visual Studio Enterprise re-runs the tests affected by an edit. Both are tied to a particular product. Blood builds the same idea into the default test command.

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

### Typed effects: services, layers and `needs`

Capabilities say what a *package* may use. Typed effects say what a *function* does. Blood calls its effects **services**, and they have three parts:

- A `service` declares an effect's operations, like an interface.
- A `layer` implements a service. It's the handler.
- `provide { ... }` installs layers for a block of code, so every call inside it is handled by those layers.

A function's signature carries two effect rows. `needs { ... }` lists the services it uses, and `fails { ... }` lists the failures it can raise (covered in the next section). The compiler thinks of these as effects: naming something that isn't a service in `needs` is the error `effect_kind_mismatch`.

Anything outside the program is a service, including the clock, environment variables, the network and the database socket. Here is the server's account set-up:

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

Something has to handle those effects. In `main`, `provide { std.sys.Host }` installs the layers that talk to the real operating system:

```blood
pub fn main() -> u8 {
    provide { std.sys.Host } {
        let port_text = env_or("PORT", "8080")
        let web_dir = env_or("WEB_DIR", "/app/web")
        // ...
    }
}
```

You can declare your own effects too. The game's smallest server declares a service with two operations and handles it with a `layer`. `@derive(http.Api)` then generates another layer, `Smoke.Http.App`, that routes HTTP requests to it:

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

Layers can also wrap each other. A layer declared as `layer S.Wrap: S needs { S }` overrides some operations and passes the rest to the layer beneath. Within one `provide` block, the compiler puts these in dependency order, so a middleware stack like `provide { S.Live, S.Auth, S.Log }` needs no nesting. That comes from the language reference: the game doesn't wrap any layers yet.

I couldn't find resumable handlers, the kind Koka or OCaml 5 have, where a handler can pause and resume the code that raised the effect. So I'd describe Blood as having typed effect rows with swappable handlers, not full algebraic effects.

#### Effects and testing

The testing payoff is that a test can `provide` a different layer for the same service, and the code under test can't tell. The standard library ships in-memory layers for the host services, including `std.sys.MemFs`, `std.sys.Clock.Test`, `std.sys.Env.Test`, `std.sys.Stdio.Capture` and `std.tasks.Tasks.Deterministic`. Each `provide` block starts with fresh state.

The game doesn't use them yet. So far I've kept the simulation and the server's game logic free of effects, so their tests need no services at all. These two examples are from Blood's own examples, not the game. The first runs a word-count `main` that reads stdin and writes stdout, with both captured in memory:

```blood
pub fn wc_main() -> u8 needs { std.sys.Stdio } {
    // reads stdin, writes word counts to stdout
}

test "wc_main reads stdin and writes counts" {
    provide { std.sys.Stdio.Capture } {
        std.sys.Stdio.Capture.feed_text("a b a\n")
        assert wc_main() == 0
        assert std.sys.Stdio.Capture.stdout_text()? == "a=2\nb=1\n"
    }
}
```

The second controls time and the environment directly:

```blood
test "fresh capture, clock, and env test layers" {
    provide { std.sys.Stdio.Capture, std.sys.Clock.Test, std.sys.Env.Test } {
        std.sys.Clock.Test.advance(std.time.nanos(5))
        assert std.sys.Clock.now() == 5
        assert std.sys.Env.var("MODE") is .None
        std.sys.Env.Test.set("MODE", "test")
        assert (std.sys.Env.var("MODE") ?? "") == "test"
    }
}
```

Concurrency is an effect as well. Code that forks tasks `needs { std.tasks.Tasks }`, and a test can provide `Tasks.Deterministic`, which the docs describe as seeded cooperative scheduling, so a concurrent test runs the same way every time.

Effects also decide which tests can be cached: pure tests can, `HostEffectful` ones can't (see [the first section](#the-test-runner)). That gave me a practical reason to keep effects at the edges of the game.

Effects are also banned in places where they'd be surprising. A `match` guard can't call a function with `needs`, and contract clauses (below) must be pure.

#### Comparing effects with C# and Rust

**C#** has no effect tracking in its type system. The closest things are `async Task`, which tells you a method is asynchronous, and exceptions, which don't appear in signatures at all. For testability, you use dependency injection: take a `TimeProvider` (or your own `IClock` interface), register it with the container, and pass a fake in tests. `FakeTimeProvider` from `Microsoft.Extensions.TimeProvider.Testing` is the clock equivalent of `std.sys.Clock.Test`:

```csharp
public sealed class AccountStore(TimeProvider clock, NpgsqlDataSource db)
{
    public async Task MigrateAsync() { /* ... */ }
}
```

That works well, but it's a convention. Nothing stops a method from calling `DateTime.UtcNow` or `File.ReadAllText` directly, and the compiler won't tell you it did. Only a code review or an analyser will.

**Rust** has no general effect system either. `Result` tracks failure, `async` marks asynchronous code, and `unsafe` marks code the compiler can't check, but any function can read a file or the clock without saying so. For testability, you pass a trait (`fn init<C: Clock>(clock: &C)` or `Arc<dyn Clock>`), or use a runtime feature such as `tokio::time::pause()` in tests. It's checked by the compiler once you opt in, but it's opt-in for each dependency, and it spreads generic parameters through your signatures.

In Blood, the compiler enforces it: a function that calls `std.sys.Env.var` without `needs { std.sys.Env }` doesn't compile. The downside is that a function deep in the call stack has to repeat all of its callees' services. You can see that in the long `needs` list on `init_accounts`, and the function that runs the server's socket loop lists nine services.

### Failures: `fails`, `fail`, `?` and `catch`

`fails` is the second effect row. A function lists what it can fail with in its `fails` row, and `fail` raises one. When a player switches channels on the server:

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

`blood test` picks which tests to run from what you changed, as described in [the first section](#only-re-checking-and-re-testing-what-changed).

**Rust**'s `#[test]` functions in a `#[cfg(test)] mod tests` are similar in spirit, sitting beside the code with access to private items. The differences are test names (Rust uses identifiers) and `assert_eq!` versus plain `assert`.

**C#** usually puts tests in a separate project with xUnit, NUnit or MSTest. That means test-only `InternalsVisibleTo` and an assertion library for good failure messages. Its tooling, such as IDE test explorers, coverage and mature mocking libraries, is far ahead of Blood's.

#### Combinatorial tests

A combinatorial test runs every combination of several input sets. That's the cross-product, so a few short lists of edge values become hundreds of cases. I couldn't find a dedicated parameterised or matrix test syntax in Blood. A `test` is a block, so a cross-product is just nested `for` loops over `Vec` literals inside one test.

The game doesn't have a true cross-product test yet; its closest is a loot test (shown in the verification section below) that loops over two orders. So I wrote this one for the post against the game's real protocol code, using only syntax the game's tests already use. It isn't in the game yet, and I haven't compiled or run it: there's no Blood toolchain on the Windows machine I wrote this on. It sends one enemy record through the real snapshot encoder and decoder for every combination of kind, state, facing, position and health:

```blood
test "every enemy record survives transport at the edges of its fields" {
    let kinds: Vec<game.sim.EnemyKind> = [.Duck, .Snail, .Frog]
    let states: Vec<game.sim.EnemyState> = [.Roam, .Hurt, .Dead]
    let facings: Vec<i32> = [-1, 1]
    let coords: Vec<i32> = [-2147483648, -1, 0, 1, 2147483647]
    let hps: Vec<i32> = [0, 1, 255]
    let cases: u32 = 0
    for kind in kinds {
        for state in states {
            for facing in facings {
                for x in coords {
                    for y in coords {
                        for hp in hps {
                            let d = EnemySnap { kind, x, y, facing, hp, state }
                            let out = std.bytes.Bytes.new()
                            encode_snapshot(Snapshot { tick: 1, ack: 0, players: [], enemies: [d], hits: [] }, mut out)
                            let .Snap(s) = decode_server(out.view_of())? else { assert false; return }
                            assert s.enemies[0] == d
                            cases += 1
                        }
                    }
                }
            }
        }
    }
    assert cases == 1350
}
```

That's 3 × 3 × 2 × 5 × 5 × 3 = 1,350 cases from 21 values. They hit the edges a hand-picked example would miss:

- **The smallest and largest `i32`, for both `x` and `y`.** The encoder converts signed values to their two's-complement bits with careful arithmetic, because a naive conversion would overflow, and overflow traps in Blood. Pairing the smallest value with the largest checks the conversion in both directions in one record.
- **Facing.** `-1` goes over the wire as the byte `255`, and the decoder rejects anything other than `1` or `255`.
- **Every kind and state code**, so a wrong or duplicated wire code fails here.
- **Health at both ends of the byte.** The encoder clamps health to 0 to 255, so values outside that range are deliberately lossy and aren't in the input set. `255` checks the top of the range.

The final `assert cases == 1350` guards the test itself: if someone deletes a loop or empties a list, the test fails instead of silently checking less. Because `EnemySnap` derives `Eq` and `Show`, a failing `assert` shows the whole record, inputs included. It's still one test with one name, though, not 1,350 separately reported cases, and the deep nesting isn't pretty.

**Rust** gives you the same cross-product with `rstest`, where each `#[values(...)]` parameter is a dimension and every combination becomes its own named test. Here, `encode_enemy` and `decode_enemy` stand in for a Rust version of the codec, as does `Protocol` in the C# example further down:

```rust
#[rstest]
fn enemy_round_trips(
    #[values(EnemyKind::Duck, EnemyKind::Snail, EnemyKind::Frog)] kind: EnemyKind,
    #[values(EnemyState::Roam, EnemyState::Hurt, EnemyState::Dead)] state: EnemyState,
    #[values(-1, 1)] facing: i32,
    #[values(i32::MIN, -1, 0, 1, i32::MAX)] x: i32,
    #[values(i32::MIN, -1, 0, 1, i32::MAX)] y: i32,
    #[values(0, 1, 255)] hp: i32,
) {
    let d = EnemySnap { kind, x, y, facing, hp, state };
    assert_eq!(decode_enemy(&encode_enemy(&d)).unwrap(), d);
}
```

Without the crate, you'd write the same nested loops as Blood. When the space is too big to enumerate, `proptest` samples it randomly and shrinks any failure to a minimal case.

**C#**'s NUnit has this built in. `[Combinatorial]` is the default when parameters have `[Values]`, and a bare `[Values]` on an enum parameter enumerates every member:

```csharp
[Test, Combinatorial]
public void EnemyRoundTrips(
    [Values] EnemyKind kind,
    [Values] EnemyState state,
    [Values(-1, 1)] int facing,
    [Values(int.MinValue, -1, 0, 1, int.MaxValue)] int x,
    [Values(int.MinValue, -1, 0, 1, int.MaxValue)] int y,
    [Values(0, 1, 255)] int hp)
{
    var d = new EnemySnap(kind, x, y, facing, hp, state);
    Assert.That(Protocol.DecodeEnemy(Protocol.EncodeEnemy(d)), Is.EqualTo(d));
}
```

xUnit has no combinatorial attribute built in. You'd use a `[Theory]` with `[MemberData]` that builds the cross-product with LINQ, or the community `Xunit.Combinatorial` package.

On this one, Rust and C# are ahead. Both report each combination as a separate test, which makes a failure easier to find, and neither needs the pyramid of loops. Blood's advantage is elsewhere: [test caching](#the-test-runner) and the `--seeds`/`--fuzz` described below.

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

### Built-in verification

Blood treats verification as part of the language and toolchain, not as an add-on. Here is what it provides, and what the game actually uses.

#### Refinement types with `where`

A `type` can carry a rule. This example is from the language reference, not the game:

```blood
type Percent = u64 where self <= 100
```

For a literal, or a value already checked on the path to it (inside `if n <= 100 { ... }`), the checker proves the rule at compile time. When it can't, it won't guess: you have to write `Percent(n)`, which traps if the rule is broken, or `Percent.check(n)`, which returns an `Option`. The game doesn't use refinement types yet. Hit points, combo counts and the invulnerability timer are all good candidates. Today the client clamps them by hand when it reads them back from JavaScript:

```blood
combo: game.sim.clamp_i32(s[7], 0, 3),
atk_t: game.sim.clamp_i32(s[8], 0, 64),
hurt_t: game.sim.clamp_i32(s[11], 0, game.sim.HURT_TICKS),
```

#### Contracts: `requires` and `ensures`

Free functions can declare preconditions with `requires cond` and postconditions with `ensures { r => cond }`, where `r` is the return value. The reference is precise about what they are:

- They're **runtime** contracts, not a general static proof system. A broken `requires` traps with `RequiresViolation` and blames the *caller*'s call site. A broken `ensures` traps with `EnsuresViolation` and blames the *function*. `ensures` is skipped when the function exits with `fail`.
- Some obvious violations, such as an unsigned literal that breaks a `requires`, can be rejected at compile time.
- The clauses must be pure and total: no effects, no recursion and no unbounded loops. Otherwise the compiler rejects them with `totality_violation`.
- The compiler uses them as facts, so they can remove bounds checks inside the function body.
- They aren't supported on trait methods, service operations or layers.

The game doesn't use `requires` or `ensures` yet, and the reference only shows the clause syntax, not a complete function. So I'm not going to guess at a full example.

#### Budgets, fuzzing and property testing

The test runner has more verification built in:

- `@budget(max_heap_allocs: 0)` on a test wrapper fails the test if the code allocates. `max_steps` and `max_buffer_copies` are enforced the same way.
- `blood test --fuzz N` (or a time limit such as `--fuzz 30s`) fuzzes tests, with `--seed`, `--seeds` and `--trials` for repeatable runs, and `--replay TOKEN` to rerun a failure exactly. The game's design docs describe it as tape-driven and shrinking.
- The first-party `verify` package does property tests, model checking and simulation.

The game's design docs plan all three. The tick loop must be proven allocation-free with `@budget`, every protocol decoder will be fuzzed, and the loot and trade protocols will be written as `verify.Model`s and explored exhaustively for invariants like "an item has exactly one owner". None of that is in the code yet. What *is* there today are tests that check those properties by hand. The decoder tests feed every truncation and 2,000 seeded random byte strings to both decoders (shown in the testing section). The loot tests check the "exactly one owner" invariant directly, by trying both orders of two players racing for the same drop:

```blood
test "competing public pickups mint exactly once in either reactor order" {
    for order in 0..2 {
        let first = CharacterId { value: 2 + order }
        let second = CharacterId { value: 3 - order }
        // ... spawn a drop, then both players try to pick it up
        assert loot.pickup(meadow, d.id, first, p, 310) == .PickedUp
        assert loot.pickup(meadow, d.id, second, p, 310) == .Unavailable
        assert loot.snapshot(meadow, first).inventory.len() == 1
        assert loot.snapshot(meadow, second).inventory.is_empty()
    }
}
```

Two orders are easy to write by hand. Two hosts, two instances, crashes and lease expiry aren't, which is why the plan is to move to `verify.Model`.

#### Comparing verification with Rust and C#

**Rust** has `assert!` and `debug_assert!` (which is compiled out of release builds), but no built-in contracts or refinement types. The nearest to a refinement type is a newtype with a checked constructor:

```rust
pub struct Percent(u64);

impl Percent {
    pub fn new(n: u64) -> Option<Percent> {
        (n <= 100).then_some(Percent(n))
    }
}
```

Unlike Blood's `where`, the compiler can't prove anything about it. Rust's verification lives in external tools, and some go further than Blood. Kani is a bounded model checker that proves properties of real Rust code. Prusti and Creusot are deductive verifiers with their own pre- and postcondition attributes. `proptest` and `quickcheck` do property testing, and `cargo fuzz` runs libFuzzer. Allocation budgets need a counting global allocator or a crate such as `dhat`. All of these are separate tools, so you have to choose them, configure them and keep them working.

**C#** had Code Contracts (`Contract.Requires`, `Contract.Ensures` and `Contract.Invariant`) with a static checker. Its tooling was never brought to .NET Core, so on modern .NET those calls do nothing unless you add your own rewriter. Today you write guard clauses with `ArgumentOutOfRangeException` helpers such as `ThrowIfGreaterThan(n, 100)`, plus `Debug.Assert`. The strongest built-in analysis is nullable reference types: flow analysis that warns you about possible `null`s. It's useful, but it only produces warnings and doesn't prove anything. For property testing and fuzzing there are FsCheck, CsCheck and SharpFuzz, all third-party.

To be fair to both, Blood's contracts are runtime checks, not proofs, and its model checking is a library. The difference is that the contracts are part of the language, and fuzzing, replay and budgets are built into `blood test`, so I don't need any extra tools to start.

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
- **The checks have a cost.** Overflow checks in release, enforced service and capability rows, and fail-closed privacy rules all give the compiler more work and give you more to write. The toolchain's answer is [re-checking and re-testing only what changed](#only-re-checking-and-re-testing-what-changed), not fewer checks, and on a fresh CI runner, without a restored store, that doesn't help yet. If fast cold builds are your top priority, Rust and Blood both make you wait for the checking, and C# will feel quicker.
- **The ecosystem is small.** Blood ships a surprising number of first-party packages, including `http`, `pg`, JSON and property testing. But you won't find the depth of crates.io or NuGet, or the IDE support of Rust Analyzer or Rider.

What keeps me writing Blood for this project is that the language makes the things I already value structural. In C#, I *choose* to inject the clock and write the tests. In Rust, I *choose* to turn on overflow checks. In Blood, the default is the careful option, and the compiler won't let me forget it.
