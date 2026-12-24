# Specter

<p>
  <a href="https://www.npmjs.com/package/@purplegumdropz/specter"><img src="https://img.shields.io/npm/v/@purplegumdropz/specter.svg" alt="npm version"></a>
  <a href="https://github.com/forbiddenlink/specter/actions"><img src="https://github.com/forbiddenlink/specter/workflows/CI/badge.svg" alt="Build status"></a>
</p>

**Your agent changed one file. Git says it needed two.**

Specter reads your git history and tells you, or your coding agent, which other files usually change with the one being edited. It runs on your machine and measures how often its own warnings were right in your repo.

![The Specter dashboard for one file in Excalidraw. App.tsx changed in 33 of the file's 37 focused commits, and no import links the two.](https://raw.githubusercontent.com/forbiddenlink/specter/main/.github/assets/dashboard.png)

This is a real scan of [Excalidraw](https://github.com/excalidraw/excalidraw). `actionFinalize.tsx` and `App.tsx` changed together in 33 of 37 commits, and neither imports the other, so an editor cannot show the link.

## Install

```bash
npm install -g @purplegumdropz/specter
cd your-repo
specter scan                 # later scans read only what changed
specter brief src/file.ts    # what to check before you edit it
specter backtest             # how often those warnings were right here
specter dashboard            # the page above, for your repo
```

![Terminal recording: scanning Excalidraw, reading the brief for one file, then the backtest.](https://raw.githubusercontent.com/forbiddenlink/specter/main/.github/assets/demo.gif)

You need Node.js 22.13 or later. Co-change warnings need git history.

### Languages

| | Co-change, owners, backtest, tests to run | Complexity, imports, health score |
|---|---|---|
| TypeScript, JavaScript | Yes | Yes |
| Python, Go, Rust, Java, Kotlin, Ruby, PHP, C#, C, C++, Swift, Scala, Dart, Elixir, Lua, Objective-C, Vue, Svelte, Astro | Yes | Not yet |

Where Specter does not read a language, it says "not measured" and gives no score.

## Claude Code

```bash
claude plugin marketplace add forbiddenlink/specter
claude plugin install specter@specter
```

Before Claude edits a file, the plugin gives it this brief:

```
Specter change-risk brief for packages/excalidraw/actions/actionFinalize.tsx:
- Usually changes together with: packages/excalidraw/components/App.tsx (89% of its changes, 33 of 37 focused commits, no import link). Check whether they need the same change. In this repo such predictions held 61% of the time.
- Hotspot: top 1% by complexity x churn (complexity 77 in actionFinalize.perform, 50 commits). Prefer small, contained edits.
```

A focused commit touches 30 files or fewer. Claude gets each brief once per session, and nothing when a file has no warning worth reading. Research on context files for coding agents found that overviews raised cost without improving results, while specific instructions were followed ([arXiv:2602.11988](https://arxiv.org/abs/2602.11988)).

The plugin adds a `PreToolUse` hook on `Edit|Write` and a `SessionStart` hook that refreshes the scan in the background. Both do nothing in a repo you have not scanned.

## How accurate is it?

It depends on the repo, so every scan measures it. Specter picks its threshold on older commits, then replays newer ones and checks each prediction against what changed in the same commit. The method follows [ROSE](https://thomas-zimmermann.com/publications/files/zimmermann-tse-2005.pdf) (Zimmermann et al.).

| Repo | Predictions that held | Edits with a prediction | Real partners found |
|---|---|---|---|
| Excalidraw | 61% (558 of 916) | 38% | 3.5% |
| date-fns | 52% (231 of 442) | 20% | 1.3% |
| Gin (Go) | 53% (16 of 30) | 5% | 1% |
| tRPC | 46% (135 of 294) | 14% | 1.3% |
| HTTPX (Python) | 45% (121 of 270) | 35% | 5% |
| TanStack Query | 44% (266 of 604) | 17% | 1.6% |
| Zod | 37% (87 of 237) | 23% | 2.6% |
| Vite | 20% (9 of 44) | 5% | 0.3% |
| Vue core | too few to rate (3 of 18) | 4% | 0.3% |
| Hono | 14% (22 of 152) | 23% | 1.8% |

Each row covers the newest 300 usable source commits out of up to 2,000 read, in December 2026.

- **A prediction is a prompt to check.** It is not proof that the other file needs a change.
- **It misses most partners.** It names only the strongest pairs and stays quiet on most edits.
- **It turns itself off.** Below 25% the brief drops co-change warnings, as it does for Vite and Hono.

Run `specter backtest` for your own number.

## GitHub Copilot CLI and other MCP clients

```bash
copilot mcp add specter -- npx -y -p @purplegumdropz/specter specter-mcp
copilot -p "Use specter to find complexity hotspots"
```

The server has 14 tools, for file relationships, hotspots, dead code, change impact and bus factor, and 6 prompts: `specter:introduce`, `specter:review`, `specter:onboard`, `specter:refactor-plan`, `specter:standup-summary` and `specter:health-check`. See the [Copilot guide](.github/instructions/specter-copilot.instructions.md).

## Commands

### Before a change

| Command | What it tells you |
|---------|-------------------|
| `brief <file>` | What to check before you edit a file |
| `backtest` | How often co-change warnings were right in this repo |
| `risk` | Risk of your staged changes |
| `precommit` | Risk check before you commit |
| `predict` | Likely impact of a pull request |
| `reviewers` | Who should review it |
| `review <pr>` | AI review of a pull request |
| `breaking-changes` | Exports that changed or went away |

### Where to work

| Command | What it tells you |
|---------|-------------------|
| `health` | Health score from 0 to 100, with the complexity spread |
| `hotspots` | Complex files that change often |
| `coupling` | Files that change together without an import |
| `cycles` | Circular dependencies |
| `drift` | Copies of a pattern that have diverged |
| `bus-factor` | Areas only one person knows |
| `cost` | Rough cost of complex code, from your hourly rate |
| `fix [file]` | Specific fixes to make |
| `explain-hotspot`, `suggest-refactor` | AI detail on one hotspot |
| `safe`, `danger` | Easy and risky places for a new contributor |

### Understand code

| Command | What it tells you |
|---------|-------------------|
| `ask <question>` | Answers from the scan, such as `ask "where is auth?"` |
| `search <query>` | Code that matches a meaning |
| `why <file>` | Why a file exists, from history and comments |
| `who <file>` | Who knows a file |
| `knowledge-map` | Who knows each area |
| `diagram` | Architecture as ASCII, Mermaid or D2 |
| `tour` | A guided walk through the repo |

### Over time

| Command | What it tells you |
|---------|-------------------|
| `velocity` | Complexity change per week, by file |
| `trends`, `trajectory`, `vitals` | How health is moving |
| `dora` | DORA metrics, from git tags and history |
| `compare` | Health of two branches |
| `morning`, `standup` | What changed since yesterday |
| `changelog`, `report` | Markdown to share |

### Set up

| Command | What it does |
|---------|-------------------|
| `scan`, `status`, `watch` | Build, check or keep the scan fresh |
| `init`, `init-hooks` | Set up a project and its git hooks |
| `doctor` | Check your environment |
| `badge` | Write a health badge |

Run `specter --help` for all 75. Add `--json` to an analysis command for scripts:

```bash
specter hotspots --json
specter dora --json | jq '.data.overallLevel'
```

## CI

```bash
# Fail build if health drops
specter health --exit-code --threshold 70

# Fail on circular dependencies
specter cycles --exit-code

# Check PR impact
specter predict --branch feature/my-change
```

### Health badge

`specter badge` writes a small SVG with your health score, using the same score as `specter health`.
Colours: green at 80 and above, yellow at 60 and above, orange at 40 and above, red below 40.

```bash
specter badge                                  # writes specter-health.svg
specter badge --out docs/health.svg            # custom path
specter badge --endpoint specter-health.json   # also write shields.io endpoint JSON
```

It prints a markdown snippet that links the badge to the specter npm page:

```markdown
[![specter health](specter-health.svg)](https://www.npmjs.com/package/@purplegumdropz/specter)
```

The endpoint file has `schemaVersion`, `label`, `message` and `color`, so you can also serve it
through `https://img.shields.io/endpoint?url=<raw url of the json>`.

To refresh the badge on every push, add a workflow like this to your own repo:

```yaml
name: Specter badge
on:
  push:
    branches: [main]
permissions:
  contents: write
jobs:
  badge:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - run: npx @purplegumdropz/specter badge --out specter-health.svg
      - run: |
          git config user.name "github-actions"
          git config user.email "github-actions@users.noreply.github.com"
          git add specter-health.svg
          git diff --staged --quiet || (git commit -m "chore: update specter health badge" && git push)
```

### GitHub Actions

```yaml
name: Specter Analysis
on: [pull_request]
jobs:
  analyze:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - run: npx @purplegumdropz/specter scan --json
      - run: npx @purplegumdropz/specter health --json --exit-code --threshold 60
      - run: npx @purplegumdropz/specter predict --branch ${{ github.head_ref }}
```

## Accessible output

Use the color-blind palette, or turn emoji off:

```bash
specter health --accessible      # or SPECTER_ACCESSIBLE=true
specter health --no-emoji        # or NO_COLOR=1
```

## Your data

The scan and git analysis stay on your machine, in `.specter/`, which git ignores. Telemetry is off unless you set an OpenTelemetry endpoint. AI commands send code to the provider whose key you set.

## For fun

`roast`, `tinder`, `horoscope`, `wrapped`, `fortune`, `dna`, `anthem`, `fame`, `origin`, `confess`, `obituary`, `seance`, `meme` and `blame-game` read the same scan and are not serious. `achievements`, `streaks` and `leaderboard` keep score.

```bash
npx @purplegumdropz/specter-roast        # no install needed
specter health --personality noir
```

There are 19 personalities: `default`, `mentor`, `critic`, `historian`, `cheerleader`, `minimalist`, `noir`, `therapist`, `roast`, `dramatic`, `ghost`, `executive`, `zen`, `pirate`, `motivational`, `sage`, `hacker`, `poet` and `valley`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [security policy](SECURITY.md). MIT license.
