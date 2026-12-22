#!/usr/bin/env python3
"""Parse character-wise dialogue scripts (.txt, .srt, or .json) into stick-it `dialogue[]` entries
and export clean `.srt` subtitles.

Supported input formats:
  1. Timed text:   [00:01.20 - 00:03.80] ALICE: Ready to launch?
  2. Untimed text: ALICE: Ready to launch?   (auto-timed by reading speed ~0.32s/word!)
  3. Standard SRT: 1\n00:00:01,200 --> 00:00:03,800\nALICE: Ready to launch?
  4. JSON array:   [{"speaker":"alice","text":"...","startSec":1.2,"endSec":3.8}]
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

DEFAULT_COLORS = ["#38f2ff", "#f59e0b", "#4ade80", "#ff2d8b", "#a78bfa", "#fb7185"]


def _parse_ts(ts: str) -> float:
    ts = ts.strip().replace(",", ".")
    parts = ts.split(":")
    if len(parts) == 3:
        return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
    if len(parts) == 2:
        return int(parts[0]) * 60 + float(parts[1])
    return float(parts[0])


def _fmt_srt_ts(sec: float) -> str:
    sec = max(0.0, sec)
    h = int(sec // 3600)
    m = int((sec % 3600) // 60)
    s = int(sec % 60)
    ms = int(round((sec - int(sec)) * 1000))
    if ms >= 1000:
        ms -= 1000
        s += 1
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _auto_duration(text: str) -> float:
    words = max(1, len(text.split()))
    return round(max(1.2, words * 0.34 + 0.45), 2)


def parse_transcript(text: str, start_offset: float = 0.0, display: str = "both") -> list[dict]:
    stripped = text.strip()
    if not stripped:
        return []

    # JSON array
    if stripped.startswith("["):
        return json.loads(stripped)

    speaker_colors: dict[str, str] = {}

    def color_for(spk: str) -> str:
        key = spk.lower()
        if key not in speaker_colors:
            speaker_colors[key] = DEFAULT_COLORS[len(speaker_colors) % len(DEFAULT_COLORS)]
        return speaker_colors[key]

    entries: list[dict] = []

    # SRT format
    if "-->" in stripped:
        blocks = re.split(r"\n\s*\n", stripped)
        for blk in blocks:
            lines = [ln.strip() for ln in blk.splitlines() if ln.strip()]
            ts_idx = next((i for i, ln in enumerate(lines) if "-->" in ln), None)
            if ts_idx is None:
                continue
            t0_s, t1_s = lines[ts_idx].split("-->")
            body = " ".join(lines[ts_idx + 1 :]).strip()
            m = re.match(r"^([A-Za-z0-9_ .-]{1,28}):\s*(.+)$", body)
            if m:
                spk_raw, spoken = m.group(1).strip(), m.group(2).strip()
            else:
                spk_raw, spoken = "narrator", body
            entries.append({
                "speaker": spk_raw.lower().replace(" ", "_"),
                "speakerName": spk_raw,
                "color": color_for(spk_raw),
                "text": spoken,
                "startSec": round(_parse_ts(t0_s), 3),
                "endSec": round(_parse_ts(t1_s), 3),
                "display": display,
                "autoSpeakAnim": spk_raw.lower() != "narrator",
            })
        return entries

    # Timed or untimed plain script lines
    cursor = start_offset
    timed_re = re.compile(r"^\[([0-9:.]+)\s*-\s*([0-9:.]+)\]\s*([^:]+):\s*(.+)$")
    plain_re = re.compile(r"^([A-Za-z0-9_ .-]{1,28}):\s*(.+)$")

    for raw in stripped.splitlines():
        ln = raw.strip()
        if not ln or ln.startswith("#"):
            continue
        mt = timed_re.match(ln)
        if mt:
            t0, t1 = _parse_ts(mt.group(1)), _parse_ts(mt.group(2))
            spk_raw, spoken = mt.group(3).strip(), mt.group(4).strip()
            cursor = max(cursor, t1 + 0.15)
        else:
            mp = plain_re.match(ln)
            if not mp:
                continue
            spk_raw, spoken = mp.group(1).strip(), mp.group(2).strip()
            t0 = round(cursor, 2)
            t1 = round(t0 + _auto_duration(spoken), 2)
            cursor = t1 + 0.25
        entries.append({
            "speaker": spk_raw.lower().replace(" ", "_"),
            "speakerName": spk_raw,
            "color": color_for(spk_raw),
            "text": spoken,
            "startSec": t0,
            "endSec": t1,
            "display": display,
            "autoSpeakAnim": spk_raw.lower() != "narrator",
        })

    return entries


def write_srt(dialogue: list[dict], out_path: Path) -> Path:
    chunks = []
    for idx, d in enumerate(dialogue, start=1):
        label = d.get("speakerName") or d.get("speaker") or ""
        prefix = f"{label}: " if label and label.lower() != "narrator" else ""
        chunks.append(f"{idx}\n{_fmt_srt_ts(float(d['startSec']))} --> {_fmt_srt_ts(float(d['endSec']))}\n{prefix}{d['text']}\n")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text("\n".join(chunks), encoding="utf-8")
    return out_path


def main() -> None:
    parser = argparse.ArgumentParser(description="Parse script/SRT/JSON into stick-it dialogue[] JSON and optional SRT.")
    parser.add_argument("input", type=Path, help="Input transcript (.txt, .srt, .json).")
    parser.add_argument("--out", type=Path, required=True, help="Output JSON path.")
    parser.add_argument("--srt", type=Path, default=None, help="Optional output .srt path.")
    parser.add_argument("--display", choices=["bubble", "subtitle", "both"], default="both")
    args = parser.parse_args()

    dialogue = parse_transcript(args.input.read_text(encoding="utf-8"), display=args.display)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(dialogue, indent=2), encoding="utf-8")
    print(f"Parsed {len(dialogue)} dialogue line(s) -> {args.out}")
    if args.srt:
        write_srt(dialogue, args.srt)
        print(f"Exported SRT -> {args.srt}")


if __name__ == "__main__":
    main()
