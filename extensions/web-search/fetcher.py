#!/usr/bin/env python3
"""Bounded raw HTTP/YouTube helper. No automatic browser launches or proxy escalation."""
import argparse
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from urllib.parse import parse_qs, urlparse

import requests

MAX_BYTES = 32 * 1024 * 1024


class BoundedAdapter(requests.adapters.HTTPAdapter):
    def send(self, request, **kwargs):
        response = super().send(request, **kwargs)
        original = response.iter_content

        def bounded_content(*args, **options):
            size = 0
            try:
                for chunk in original(*args, **options):
                    size += len(chunk)
                    if size > MAX_BYTES:
                        raise ValueError("HTTP response exceeds the input byte limit")
                    yield chunk
            except BaseException:
                response.close()
                raise

        # Requests consumes redirect bodies internally, before Session.request returns.
        # Apply the cap there as well as to the final response.
        response.iter_content = bounded_content
        return response


class BoundedSession(requests.Session):
    def __init__(self):
        super().__init__()
        self.mount("http://", BoundedAdapter())
        self.mount("https://", BoundedAdapter())

    def request(self, method, url, **kwargs):
        kwargs["timeout"] = (10, 30)
        kwargs["stream"] = True
        response = super().request(method, url, **kwargs)
        try:
            response.raise_for_status()
            chunks, size = [], 0
            for chunk in response.iter_content(65536):
                size += len(chunk)
                if size > MAX_BYTES:
                    raise ValueError("HTTP response exceeds the input byte limit")
                chunks.append(chunk)
            response._content = b"".join(chunks)
            response._content_consumed = True
            return response
        finally:
            response.close()


def output_file(data: bytes, output: str | None, suffix: str) -> str:
    if len(data) > MAX_BYTES:
        raise ValueError("Output exceeds the byte limit")
    if output:
        # The parent allocates this private file; never choose a path supplied by a remote service.
        path = Path(output)
        fd = os.open(path, os.O_WRONLY | os.O_TRUNC | os.O_NOFOLLOW)
        with os.fdopen(fd, "wb") as file:
            file.write(data)
        return str(path)
    with tempfile.NamedTemporaryFile(delete=False, prefix="pi-fetch-", suffix=suffix) as file:
        file.write(data)
        return file.name


def fetch_url(url: str, output: str | None):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or parsed.username or parsed.password:
        raise ValueError("Use an HTTP(S) URL without embedded credentials")
    with BoundedSession() as session:
        response = session.get(url)
        file = output_file(response.content, output, ".bin")
        print(json.dumps({"url": url, "final_url": response.url, "content_type": response.headers.get("content-type", "").split(";")[0].strip().lower(), "file": file, "word_count": 0, "status_code": response.status_code}))


def _extract_youtube_video_id(url: str) -> str | None:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    host = host.removeprefix("www.").removeprefix("m.")
    if parsed.scheme not in ("http", "https") or parsed.username or parsed.password:
        return None
    candidate = None
    if host in ("youtube.com", "music.youtube.com"):
        if parsed.path == "/watch":
            candidate = parse_qs(parsed.query).get("v", [None])[0]
        else:
            match = re.fullmatch(r"/(?:embed|v|shorts|live)/([a-zA-Z0-9_-]{11})/?", parsed.path)
            if match:
                candidate = match[1]
    elif host == "youtu.be":
        candidate = parsed.path.strip("/")
    return candidate if candidate and re.fullmatch(r"[a-zA-Z0-9_-]{11}", candidate) else None


def fetch_youtube_transcript(url: str, output: str | None):
    video_id = _extract_youtube_video_id(url)
    if not video_id:
        raise ValueError("Could not extract a valid YouTube video ID")
    from youtube_transcript_api import YouTubeTranscriptApi
    with BoundedSession() as session:
        transcripts = list(YouTubeTranscriptApi(http_client=session).list(video_id))
        if not transcripts:
            raise ValueError("No transcript available")
        transcripts.sort(key=lambda item: (item.language_code != "en", item.is_generated))
        fetched = transcripts[0].fetch()
    lines = []
    for snippet in fetched.snippets:
        seconds = int(snippet.start)
        h, remainder = divmod(seconds, 3600)
        m, s = divmod(remainder, 60)
        timestamp = f"{h}:{m:02d}:{s:02d}" if h else f"{m}:{s:02d}"
        text = snippet.text.replace("\n", " ").strip()
        if text:
            lines.append(f"[{timestamp}] {text}")
    content = "\n".join(lines)
    file = output_file(content.encode("utf8"), output, ".txt")
    print(json.dumps({"url": url, "video_id": video_id, "file": file, "word_count": len(content.split()), "language": fetched.language_code, "is_generated": fetched.is_generated, "entry_count": len(lines)}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["fetch", "youtube"])
    parser.add_argument("url")
    parser.add_argument("--output", help="Existing private output file allocated by the parent")
    args = parser.parse_args()
    (fetch_youtube_transcript if args.mode == "youtube" else fetch_url)(args.url, args.output)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Fetch failed: {error}", file=sys.stderr)
        sys.exit(1)
