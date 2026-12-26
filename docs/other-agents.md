# Using `stick-it` with Other AI Agents & IDEs

`stick-it` uses the open `SKILL.md` agent skill format alongside native plugin manifests so it works across virtually every AI coding environment.

| Agent / IDE | Recommended Install |
|---|---|
| **Google Antigravity** | Clone or copy into `~/.gemini/config/plugins/stick-it/` (macOS/Linux) or `%USERPROFILE%\.gemini\config\plugins\stick-it\` (Windows). Open **Customizations** to verify it is enabled. |
| **Claude Code** | `/plugin marketplace add byvasu/stick-it` then `/plugin install stick-it@stick-it` |
| **Codex** | `codex plugin marketplace add byvasu/stick-it` then `codex plugin add stick-it@stick-it` |
| **Cursor / OpenCode / Gemini CLI / Copilot** | Clone the repository, open it as the agent’s workspace, then run `npx skills add . --skill stick-it` from the repository root. |
| **Manual / Custom Agents** | Point your agent instructions at [`skills/stick-it/SKILL.md`](../skills/stick-it/SKILL.md) and ensure the repo's `dump/`, `packages/`, and `scripts/` folders stay next to it. |

For these agents, run the following commands from a terminal:

```bash
git clone --depth 1 https://github.com/byvasu/stick-it.git
cd stick-it
npx skills add . --skill stick-it
python scripts/hardware.py
```

Keep the agent's working directory at the repository root. Installing the skill alone with a remote repository URL copies the skill definition but not its rendering runtime. If you install the skill globally, you still need a full checkout and must run its scripts from that checkout.

## Local Rendering Requirements

- **Node.js 18+** (for `scripts/test_physics_math.mjs`)
- **Python 3.10+** + `uv` (or `pip`) with `numpy`, `scipy`, `pillow`, `imageio-ffmpeg`, and `playwright`
- **Google Chrome** or **Microsoft Edge** (used headlessly — no separate 200 MB Chromium download needed!)
- **FFmpeg** is automatically provided by `imageio-ffmpeg` when not installed on `PATH`.
