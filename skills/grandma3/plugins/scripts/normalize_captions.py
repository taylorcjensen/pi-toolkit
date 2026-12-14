#!/usr/bin/env python3
"""Convert archived YouTube WebVTT captions to timestamped, readable transcripts."""

import html
import json
import re
from pathlib import Path


TRANSCRIPTS = Path(__file__).resolve().parent.parent / "references" / "transcripts"
TIMING = re.compile(r"^(\d\d:\d\d:\d\d\.\d{3}) --> (\d\d:\d\d:\d\d\.\d{3})")
TAGS = re.compile(r"<[^>]*>")
CHUNK_SECONDS = 30


def seconds(timecode):
    hours, minutes, remaining = timecode.split(":")
    return int(hours) * 3600 + int(minutes) * 60 + float(remaining)


def display_time(value):
    total = int(value)
    return f"{total // 3600:02d}:{total // 60 % 60:02d}:{total % 60:02d}"


def captions(path):
    for block in re.split(r"\n\s*\n", path.read_text(encoding="utf-8")):
        lines = block.splitlines()
        timing_index = next((index for index, line in enumerate(lines) if TIMING.match(line)), None)
        if timing_index is None:
            continue
        match = TIMING.match(lines[timing_index])
        content = html.unescape(TAGS.sub("", " ".join(lines[timing_index + 1 :])))
        words = content.split()
        if words:
            yield seconds(match[1]), seconds(match[2]), words


def new_words(prior, current):
    maximum = min(len(prior), len(current))
    overlap = next(
        (size for size in range(maximum, 2, -1) if prior[-size:] == current[:size]),
        0,
    )
    return current[overlap:]


def normalize(path):
    text = []
    chunks = []
    chunk_start = None
    chunk_words = []
    last_end = 0
    cue_count = 0

    for start, end, words in captions(path):
        cue_count += 1
        last_end = end
        novel = new_words(text, words)
        if not novel:
            continue
        if chunk_words and start - chunk_start >= CHUNK_SECONDS:
            chunks.append((chunk_start, start, " ".join(chunk_words)))
            chunk_words = []
        if not chunk_words:
            chunk_start = start
        chunk_words.extend(novel)
        text.extend(novel)

    if chunk_words:
        chunks.append((chunk_start, last_end, " ".join(chunk_words)))
    return chunks, cue_count, len(text), last_end


def main():
    playlist = json.loads((TRANSCRIPTS / "playlist-metadata.json").read_text())
    manifest = {
        "playlist": playlist["webpage_url"],
        "title": playlist["title"],
        "channel": playlist.get("channel"),
        "entries": [],
    }

    for index, entry in enumerate(playlist["entries"], 1):
        raw = sorted((TRANSCRIPTS / "raw").glob(f"{index:02d}-{entry['id']}.*.vtt"))
        if len(raw) != 1:
            raise ValueError(f"Expected one original-language caption file for {entry['id']}; got {raw}")
        path = raw[0]
        chunks, cue_count, word_count, last_end = normalize(path)
        if not chunks or last_end < entry["duration"] - 20:
            raise ValueError(f"Caption coverage short for {entry['id']}: {last_end} / {entry['duration']}")

        video_url = f"https://www.youtube.com/watch?v={entry['id']}"
        output = TRANSCRIPTS / f"{index:02d}-{entry['id']}.md"
        content = [
            f"# {entry['title']}",
            "",
            f"Source: {video_url}",
            f"Captions: YouTube automatic English ({path.name}); not manually verified against audio or on-screen code.",
            ("This crash course compiles earlier episodes; substantial overlap is intentional."
             if index == 12 else "The transcript retains caption recognition errors; check the video for exact code spelling."),
            "",
        ]
        for start, end, text in chunks:
            content.extend((f"## [{display_time(start)}–{display_time(end)}]", "", text, ""))
        output.write_text("\n".join(content), encoding="utf-8")
        manifest["entries"].append(
            {
                "index": index,
                "id": entry["id"],
                "title": entry["title"],
                "url": video_url,
                "duration_seconds": entry["duration"],
                "caption_origin": "YouTube auto-generated English",
                "caption_language": path.name.rsplit(".", 2)[-2],
                "raw_caption": str(path.relative_to(TRANSCRIPTS)),
                "transcript": output.name,
                "caption_cues": cue_count,
                "transcript_words": word_count,
                "last_caption_seconds": round(last_end, 2),
            }
        )
        print(f"{index:02d} {entry['id']}: {cue_count} cues, {word_count} words, last caption {display_time(last_end)}")

    (TRANSCRIPTS / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
