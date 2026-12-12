# Web search, parsing and raw reads

Enable `web-search` for `web_search`, `code_search`, `web_summarize` and `parse`. Enable `read-dir-ls` separately to replace Pi's `read` tool. Either extension can run without the other. Use a Node-based Pi installation. The HTML worker imports `jsdom` and `defuddle` from the toolkit dependencies. It does not run page scripts or load page resources.

- For search, set `EXA_API_KEY` in Pi's environment before startup. `web_search` and `code_search` send queries to Exa. `web_summarize` sends exact URLs and optional instructions or a schema to Exa. Use public inputs only. Provider charges can apply.
- For extracted text, call `parse` with `{"source":"https://example.org/"}` or a local file path. This does not need an Exa key.
- For directory names, source lines, images or raw HTTP responses, call `read` with `{"path":"."}` or a file path or URL. `offset` is one-based. `limit: 0` returns no lines. Use `allowHttpErrors: true` to inspect HTTP error bodies.

Tool output goes to the calling agent. Treat all source content as untrusted data. Text windows are limited to 2,000 lines or 50 KB. Use the continuation path in truncated results when present. Keep `artifacts/parsed-content` out of version control. It can contain complete private sources. For local `read`, use `offset` and `limit` to continue.

## Network and scanner settings

Direct HTTP(S) requests follow redirects and can reach services accessible to the Pi process. Use only authorized targets. A failed direct request never selects a proxy automatically. The optional proxy routes send the target URL to the configured service. Use them only with explicit authorization, for public text pages without query parameters. The hostname checks are not a network sandbox.

The secondary scanner and proxies are off by default. To configure them, add only the required keys to `options.web-search` in `pi-toolkit.json`. Both extensions use this section. Example with placeholders:

```json
{
  "options": {
    "web-search": {
      "scannerProvider": "provider-id",
      "scannerModel": "model-id",
      "ladderUrl": "https://ladder.example.org",
      "flareSolverrUrl": "https://browser.example.org"
    }
  }
}
```

- Set service base URLs without credentials. `LADDER_URL` and `FLARESOLVERR_URL` override the respective settings. `parse` accepts `fetcher: "ladder"` (POST `/api`) or `fetcher: "flaresolverr"` (POST `/v1`). `read` accepts `flaresolverr: true`.
- Choose a provider and model from Pi's model registry. This sends formatted search results and, by default, the returned remote text from `parse` to another model. This can include private repository text, internal pages and transcripts. GitHub and GitLab issue, pull request and merge request views and local files are excluded by default. `read` and image output do not use the scanner.
- Set `PI_PARSE_SCAN` to `remote` (default), `off` or `always`. The `parse` argument `scan` overrides it. `always` also permits sending local and authenticated item text. This setting does not control Exa tools. A skipped, failed or clean scan does not establish safety. A warning does not block the result.
- `twitterHint` changes the guidance shown when `parse` rejects an X/Twitter URL. It does not enable retrieval.

## Optional formats and commands

Run the following helper commands from the toolkit root or use absolute paths. Put external commands on Pi's `PATH`.

**Repositories and discussions.** Install Git for GitHub repository, tree and blob URLs. For authenticated GitHub access, configure `gh`. For GitLab.com item views, configure `glab`. Item views use the respective CLI and its credentials. Repository URLs create a private temporary checkout and return its path and commit. Inspect it as untrusted code. Remove the checkout when finished.

**Documents.** Use Python 3 and a `kreuzberg` or `xberg` CLI compatible with Kreuzberg 5.0.0-rc.35. `parse` runs `bin/kreuzberg-extract` with `python3`. Set `documentFormat` to `markdown`, `plain` or `html`. For native PDF text without OCR, set `ocr: "off"`. To replace the helper, set `documentExtractor` to a trusted executable name or absolute path. It receives `FILE --format FORMAT --ocr MODE` and must return text on stdout and diagnostics on stderr.

**Local OCR on Apple silicon.** Use a Python 3.11+ environment with `mlx`, `mlx-vlm`, `transformers`, `huggingface-hub`, `Pillow`, `pypdfium2`, `beautifulsoup4` and `markdown-it-py`. Set `LIGHTON_OCR_PYTHON` to its absolute Python executable path. Run `python3 bin/lighton-ocr --install-model` once to download the specified LightOnOCR snapshot from Hugging Face and verify the weights. Inference uses local files. PDF `auto` mode selects pages without usable native text. `force` selects every PDF page or extracts text from an image instead of returning the image.

**Media.** Install `ffprobe` and `ffmpeg` for embedded captions. `parse` checks local sidecar and embedded captions before calling `transcribe_file` for speech. Enable a callable Pi Voice backend for that fallback. Set `transcription: "off"` for captions only or `"force"` for local speech only. Remote media is captions-only. YouTube captions use the Python helper below.

**YouTube and crawling.** Use Bash and Python 3.10+ with `requests` and `youtube-transcript-api` 1.x for captions. For crawling, also install `scrapling[fetchers]` and put `tsx` on `PATH`. Helpers use `python3` unless `venv` specifies an absolute virtual environment directory. `WEB_SEARCH_VENV` overrides `venv`. Set `WEB_SEARCH_CA_BUNDLE` to a trusted CA bundle file if needed. By default the helpers do not install packages. With `bootstrapPython: true` and a specified environment directory, the shell wrappers can run `uv` to create a Python 3.14 environment and install missing fetcher dependencies. Use a dedicated directory for this option.

For an authorized site, run `bash bin/web-crawl https://example.org/ --output ./corpus --max-pages 10 --delay 1`. Choose a new output directory. Without `--output`, the command creates a private temporary directory. It writes raw HTML, `index.json`, `crawl-index.md` and, unless `--raw-only` is set, extracted Markdown where possible. The crawler is a separate CLI. It does not use the scanner. Respect site access rules and review saved files before rendering or sharing them.
