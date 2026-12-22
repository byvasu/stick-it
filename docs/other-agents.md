# Using `stick-it` with Other AI Agents & IDEs

`stick-it` uses the open `SKILL.md` agent skill format alongside native plugin manifests so it works across virtually every AI coding environment.

| Agent / IDE | Recommended Install |
|---|---|
| **Google Antigravity** | Clone or copy into `~/.gemini/config/plugins/stick-it/` (macOS/Linux) or `%USERPROFILE%\.gemini\config\plugins\stick-it\` (Windows). Open **Customizations** to verify it is enabled. |
| **Claude Code** | `/plugin marketplace add byvasu/stick-it` then `/plugin install stick-it@stick-it` |
| **Codex** | `codex plugin marketplace add byvasu/stick-it` then `codex plugin add stick-it@stick-it` |
| **Cursor / OpenCode / Gemini CLI / Copilot** | `npx skills add https://github.com/byvasu/stick-it --skill stick-it` (add `-g` for global install) |
| **Manual / Custom Agents** | Point your agent instructions at [`skills/stick-it/SKILL.md`](../skills/stick-it/SKILL.md) and ensure the repo's `dump/`, `packages/`, and `scripts/` folders stay next to it. |

## Local Rendering Requirements

- **Node.js 18+** (for `scripts/test_physics_math.mjs`)
- **Python 3.10+** + `uv` (or `pip`) with `numpy`, `scipy`, `pillow`, `imageio-ffmpeg`, and `playwright`
- **Google Chrome** or **Microsoft Edge** (used headlessly — no separate 200 MB Chromium download needed!)
- **FFmpeg** is automatically provided by `imageio-ffmpeg` when not installed on `PATH`.
