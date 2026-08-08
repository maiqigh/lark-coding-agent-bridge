# Makeblock fork maintenance

Upstream is <https://github.com/zarazhangrui/lark-coding-agent-bridge>. It has a
large open-PR backlog and external contributions have not been merged since
2026-07-16, so we ship our own build instead of waiting.

## Remotes

| Remote | Where | Role |
| --- | --- | --- |
| `mb` | `git.makeblock.com/makeblock-devops/lark-channel-bridge` | **Canonical.** What we maintain and release from. |
| `origin` | `github.com/zarazhangrui/feishu-claude-code-bridge` | Upstream. Read-only; we fetch from it to rebase. |
| `fork` | `github.com/maiqigh/lark-coding-agent-bridge` | Only for opening PRs against upstream. |

Upstream is MIT (`LICENSE`), so the internal copy is fine as long as the
license and copyright stay in the tree.

## Branch layout

- `mb/mb-main` — what we ship, and the project's default branch. Upstream `main`
  plus a small stack of our commits, each self-contained so it can be rebased or
  dropped independently.
- `mb/upstream-main` — a mirror of upstream `main` at the point we last rebased,
  so the internal repo alone is enough to see what's ours.
- `origin/main` — upstream, read-only for us.
- `fix/*`, `feat/*` — the same commits, kept as single-commit branches for the
  upstream PRs. Keep these alive: if a PR is merged, drop the commit from
  `mb-main` on the next rebase instead of carrying it forever.

## Patch stack on top of upstream

| Commit | Upstream PR | What |
| --- | --- | --- |
| `fix(keystore): stop deriving the encryption key from the hostname` | [#242](https://github.com/zarazhangrui/lark-coding-agent-bridge/pull/242) | A hostname change (mDNS renames `.local` on its own) made every `secrets.enc` entry undecryptable, with a crash-looping daemon and no hint at the cause. Keys off a machine-local key file, migrates old envelopes in place on first read. |
| `feat: configurable description for /new chat groups` | [#220](https://github.com/zarazhangrui/lark-coding-agent-bridge/pull/220) | `preferences.newChatDescription`, so bridge-created groups carry a stable searchable marker. `createBoundChat` already took the parameter; nothing passed it. |
| `fix(ws): raise the liveness watchdog to 20s and make it configurable` | [#252](https://github.com/zarazhangrui/lark-coding-agent-bridge/issues/252) (issue) | `pingTimeout` was hardcoded at 3s against a 120s server-pushed ping interval, so one lost pong killed a healthy socket and messages arriving mid-reconnect were dropped, not queued. Defaults to 20s, `preferences.wsPingTimeoutSec` clamped to [3, 60]. |

| `fix(run): stop killing agents that are still working after done` | [#228](https://github.com/zarazhangrui/lark-coding-agent-bridge/issues/228) / [#238](https://github.com/zarazhangrui/lark-coding-agent-bridge/issues/238) (issues) | The 2s post-done grace force-stopped agents that were still running background work the user asked for. Grace is now 30s and `preferences.postDoneExitGraceMs`, with `0` = never force-stop. |
| `feat(card): keep the run card alive during long tool calls` | — | The card only re-rendered on agent events, so a multi-minute tool call froze it on `正在调用工具`, indistinguishable from a dead bridge. Re-renders every 15s after 30s of silence with elapsed time in the footer and summary. |

| `feat(card): surface context compaction instead of going dark` | — | Auto-compaction runs for minutes with no tool in flight, so the card froze and read as a hang. Parses the `system/status` + `compact_boundary` events the bridge was dropping, shows `正在压缩上下文` with elapsed time, and pauses the idle watchdog so a timeout can't shoot a compacting run. |

Dropped on the 0.7.0 rebase: the backported `mentionExemptChats` patch (upstream
PR #164). Upstream 0.7.0 ships `access.chatRequireMention` (chat_id → bool),
which covers the same need natively.

## Rebasing onto a new upstream release

```sh
git fetch origin
git rebase origin/main mb-main      # drop commits that upstream has merged
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test && pnpm build
git push --force-with-lease mb mb-main
git push mb origin/main:refs/heads/upstream-main --force-with-lease
```

`tests/unit/cli/preflight.test.ts` and `tests/integration/cli/secrets-profile.test.ts`
each have one test that reads the real `~/.lark-channel` and fails on any machine
with a configured bridge. They fail on clean upstream `main` too — check there
before assuming a rebase broke something.

## Versioning and install

Version is `<upstream base>-mb.<n>`, e.g. `0.7.0-mb.1`. We do not publish to the
public registry; install the tarball directly:

```sh
pnpm build
npm pack
npm install -g ./lark-channel-bridge-<version>.tgz
```

Patching `dist/cli.js` of an installed copy is what this fork exists to replace —
those edits are silently lost on the next `npm install` or npx cache refresh.
Every change belongs in `src/` on `mb-main`.
