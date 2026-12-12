#!/usr/bin/env python3
"""Crawl a site and save raw HTML pages for later parsing.

Usage:
  crawl.py <url> [--output DIR] [--max-pages N] [--delay S]

Output (JSON to stdout):
  { "url", "output_dir", "page_count", "pages": [{ "url", "file", "title" }] }
"""

import argparse
import json
import logging
import re
import tempfile
from pathlib import Path
from urllib.parse import urljoin, urlparse

logging.basicConfig(level=logging.WARNING)
logging.getLogger("scrapling").setLevel(logging.ERROR)


def crawl_site(url: str, output_dir: str | None, max_pages: int, delay: float) -> dict:
    """Crawl a site and save raw HTML files. Return crawl metadata."""
    from scrapling.spiders import Response, Spider

    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Use an HTTP(S) URL without embedded credentials")
    if not output_dir:
        output_dir = tempfile.mkdtemp(prefix="spider-")
    else:
        # Never follow preexisting output files or subdirectory links.
        Path(output_dir).mkdir(mode=0o700, parents=True, exist_ok=False)

    pages: list[dict[str, str]] = []
    page_count = 0

    base_path = parsed.path.rstrip("/")
    if "." in base_path.split("/")[-1]:
        base_path = "/".join(base_path.split("/")[:-1])

    class CrawlSpider(Spider):
        name = "crawl"
        concurrent_requests = 4
        download_delay = delay
        logging_level = logging.WARNING

        def __init__(self, **kwargs):
            self.start_urls = [url]
            self.allowed_domains = {parsed.hostname}
            super().__init__(**kwargs)

        async def parse(self, response: Response):
            nonlocal page_count
            if page_count >= max_pages:
                return

            page_count += 1
            response_url = str(response.url)

            file_path = url_to_filepath(response_url, output_dir)
            file_path.parent.mkdir(parents=True, exist_ok=True)
            html = str(response.html_content)
            file_path.write_text(html, encoding="utf-8")

            title_element = response.css("title::text").get("")
            title = title_element.strip() if title_element else response_url
            pages.append({"url": response_url, "file": str(file_path), "title": title})

            if page_count >= max_pages:
                return

            for link in response.css("a::attr(href)").getall():
                if not link or link.startswith(("#", "mailto:", "javascript:", "tel:")):
                    continue
                absolute_url = urljoin(response_url, link)
                link_parsed = urlparse(absolute_url)
                absolute_url = link_parsed._replace(fragment="", query="").geturl()
                if (link_parsed.scheme not in ("http", "https") or link_parsed.hostname != parsed.hostname
                        or link_parsed.username or link_parsed.password):
                    continue
                if base_path and not link_parsed.path.startswith(base_path):
                    continue
                yield response.follow(absolute_url, callback=self.parse)

    spider = CrawlSpider()
    spider.start()

    index_path = Path(output_dir) / "index.json"
    index_path.write_text(json.dumps(pages, indent=2), encoding="utf-8")

    return {
        "url": url,
        "output_dir": output_dir,
        "page_count": len(pages),
        "pages": pages,
    }


def url_to_filepath(url: str, base_path: str) -> Path:
    """Convert URL to local filepath for raw HTML storage."""
    parsed = urlparse(url)
    path = parsed.path.strip("/")
    if not path:
        path = "index"
    path = re.sub(r"\.(html?|php|aspx?)$", "", path)
    path = re.sub(r"[^\w/.-]", "_", path)
    if not path:
        path = "index"
    if ".." in Path(path).parts:
        raise ValueError("Unsafe crawl output path")
    return Path(base_path) / f"{path}.html"


def main() -> None:
    parser = argparse.ArgumentParser(description="Crawl a site and save raw HTML pages")
    parser.add_argument("url", help="Starting URL")
    parser.add_argument("--output", "-o", help="Output directory")
    parser.add_argument("--max-pages", "-n", type=int, default=100)
    parser.add_argument("--delay", "-d", type=float, default=0.2)
    args = parser.parse_args()

    result = crawl_site(args.url, args.output, args.max_pages, args.delay)
    print(json.dumps(result))


if __name__ == "__main__":
    main()
