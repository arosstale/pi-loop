# pi-loop

Agent loop for Pi. Goal-driven, fixed-pass, and pipeline loops with **[D]/[N] deterministic gates**.

[![npm](https://img.shields.io/npm/v/@artale/pi-loop?style=flat-square)](https://www.npmjs.com/package/@artale/pi-loop)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square)](LICENSE)

Inspired by [pi-stories](https://github.com/arosstale/pi-stories) Blueprint Engine.

## Install

```bash
pi install npm:@artale/pi-loop
```

## The [D]/[N] Pattern

Every pipeline alternates between:
- **[D]** Deterministic gates — shell commands that pass or fail (tests, lint, typecheck)
- **[N]** Non-deterministic steps — agent work (implement, fix, refactor)

If a [D] gate fails, the pipeline auto-retries the previous [N] step. No manual intervention.

```
[N] Write code → [D] npm test → [N] Fix failures → [D] npm test → [D] npm run lint → ✅
```

## Quick Start

### Goal loop (until condition met)
```
/loop goal all tests passing and lint clean
```
Agent works until it calls `loop_done`. Repeats automatically on `agent_end`.

### Fixed passes (repeat N times)
```
/loop passes 5 improve test coverage by adding edge cases
```

### Pipeline (the powerful one)
```
/loop pipeline D:npm test | N:fix failing tests | D:npm run lint | N:fix lint errors | D:npm run build
```

## Commands

| Command | What it does |
|---------|-------------|
| `/loop goal <condition>` | Loop until condition met |
| `/loop passes <N> <prompt>` | Repeat prompt N times |
| `/loop pipeline D:cmd \| N:prompt \| ...` | [D]/[N] pipeline |
| `/loop status` | Show active loop state |
| `/loop stop` | Stop active loop |

## Pipeline Examples

### TDD loop
```
/loop pipeline D:npm test | N:fix the failing tests | D:npm run lint | N:fix lint errors
```

### Full CI pipeline
```
/loop pipeline D:npm run typecheck | N:fix type errors | D:npm test | N:fix test failures | D:npm run build | N:fix build errors
```

### Python project
```
/loop pipeline D:pytest | N:fix failing tests | D:ruff check . | N:fix lint issues | D:mypy . | N:fix type errors
```

### Rust project
```
/loop pipeline D:cargo test | N:fix test failures | D:cargo clippy | N:fix clippy warnings | D:cargo build --release
```

## How [D]/[N] gates work

```
Step 1: [D] npm test
  ✅ Passed → move to step 2
  ❌ Failed → retry previous [N] step (or stop if no [N] exists)

Step 2: [N] fix the failing tests
  Agent works on it → when agent_end fires → move to step 3

Step 3: [D] npm run lint
  ✅ Passed → move to step 4
  ❌ Failed → go back to step 2 (retry [N])
```

The system automatically handles retries. You define the pipeline once, it runs until every gate passes.

## Tools

| Tool | Description |
|------|-------------|
| `loop_done` | Agent calls this when goal is achieved |
| `loop_status` | Check current loop state |

## License

MIT
