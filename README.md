<div align="center">

<img src="assets/logo.svg" alt="Stick-it logo" width="76" height="76" />

# Stick-it

**Turn a prompt into a 2D or 3D stick-figure film.**

An open-source AI animation skill for Codex, Claude Code, Cursor, and Antigravity. Give your agent a scene idea and export an MP4, looping GIF, or poster.

[![Version 4.0.0](https://img.shields.io/badge/version-4.0.0-38f2ff?style=flat-square)](CHANGELOG.md) [![CI](https://img.shields.io/github/actions/workflow/status/byvasu/stick-it/ci.yml?branch=main&style=flat-square)](https://github.com/byvasu/stick-it/actions) [![MIT License](https://img.shields.io/badge/license-MIT-4ade80?style=flat-square)](LICENSE)

[Watch the demos](#showcase) · [Install the skill](#install) · [Read the skill](skills/stick-it/SKILL.md)

</div>

## Showcase

| Keep the Door Open | Nightline |
| --- | --- |
| [![Keep the Door Open title over a fictional press conference with two podiums](examples/keep-the-door-open.jpg)](examples/keep-the-door-open.mp4) | [![Nightline rooftop swing against a full moon](examples/nightline.jpg)](examples/nightline.mp4) |
| A fictional 3D press conference with subtitles and multi-camera coverage. [Watch the 36-second demo](examples/keep-the-door-open.mp4) | A 3D rooftop chase across a moonlit city. [Watch the 60-second demo](examples/nightline.mp4) |

### Upper Left

[![A spinning penalty curls past a diving goalkeeper into the top-left corner](assets/upper-left.gif)](assets/upper-left-60fps.mp4)

A 3D penalty kick from six camera angles, including a slow-motion replay. [Watch the 8-second MP4 at 60 fps](assets/upper-left-60fps.mp4).

More examples: [ECLIPSE trailer](assets/eclipse-demo.mp4) · [3D cricket demo](assets/cricket-3d-demo.mp4) · [Editable scenes](examples/)

## Install

**Codex**

```bash
codex plugin marketplace add byvasu/stick-it
codex plugin add stick-it@stick-it
```

**Claude Code**

```text
/plugin marketplace add byvasu/stick-it
/plugin install stick-it@stick-it
```

**Cursor, OpenCode, or Gemini CLI**

```bash
git clone --depth 1 https://github.com/byvasu/stick-it.git
cd stick-it
npx skills add . --skill stick-it
python scripts/hardware.py
```

Open the cloned repository as your agent's workspace. The skills installer copies only the skill definition; the full checkout supplies the rendering scripts, assets and packages. Install the local rendering dependencies described below before rendering.

[Antigravity setup and local rendering requirements](docs/other-agents.md)

## Try a prompt

> Create a 12-second 3D press conference. Open wide on the room, cut to the speaker taking a question, then show the audience reaction. Add subtitles and export an MP4.

Stick-it builds an editable scene with reusable characters, props, and motion. Use one 3D set for multiple camera angles, bring your own audio, and check each scene before editing it into the final video.

**In v4.0**, 3D renders use ACES Filmic, ambient occlusion, HDR bloom, and procedural normal and roughness maps by default. The scene checks flag issues such as blank frames, sparse sets, and blocked camera views.

[Production guide](docs/unreal-grade-pipeline.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)
