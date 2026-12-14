#!/usr/bin/env python3
"""Read-only lookup of a local official grandMA3 web manual archive."""
import argparse
import hashlib
import json
import os
import pathlib
import re
import sqlite3
import sys
import tempfile
import zlib

SKILL_DIR = pathlib.Path(__file__).resolve().parents[1]
ARCHIVES = SKILL_DIR / 'data' / 'manual'
ASSET_CACHE = pathlib.Path.home() / 'Library/Caches/grandma3-manual/assets'
ASSET_TOKEN = re.compile(r'⟦MA-ASSET:([1-9][0-9]*)⟧')
MIME_SUFFIXES = {
    'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif',
    'image/webp': '.webp', 'image/svg+xml': '.svg', 'image/tiff': '.tiff',
    'image/bmp': '.bmp', 'image/x-icon': '.ico',
}


def materialize(digest, mime, data):
    # Never use an upstream filename as a local path or trust a cache hit blindly.
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f'archive asset failed SHA-256 check: {digest}')
    ASSET_CACHE.mkdir(parents=True, exist_ok=True)
    p = ASSET_CACHE / (digest + MIME_SUFFIXES.get(mime, '.bin'))
    if p.is_file() and hashlib.sha256(p.read_bytes()).hexdigest() == digest:
        return p
    with tempfile.NamedTemporaryFile(dir=ASSET_CACHE, delete=False) as tmp:
        temp_path = pathlib.Path(tmp.name)
        try:
            tmp.write(data)
            tmp.close()
            os.replace(temp_path, p)
        finally:
            temp_path.unlink(missing_ok=True)
    return p


def render_grid(grid):
    cols = grid['column_x']
    def cell(value):
        if value is None:
            return ''
        return value['text'].replace('\\', '\\\\').replace('|', '\\|').replace('\n', ' ')
    row = lambda values: '| ' + ' | '.join(values) + ' |'
    yield row(['y / x'] + [str(x) for x in cols])
    yield row(['---'] * (1 + len(cols)))
    for y, cells in zip(grid['row_y'], grid['cells'], strict=True):
        yield row([str(y)] + [cell(c) for c in cells])


def expand_assets(db, slug, body):
    def image(match):
        n = int(match[1])
        r = db.execute('''
            SELECT t.url,t.label,t.kind,u.http_status,a.id,a.mime,a.bytes,a.ocr_status,a.ocr_json
            FROM topic_assets t JOIN asset_urls u USING(url) JOIN assets a ON a.id=u.sha256
            WHERE t.slug=? AND t.position=?
        ''', (slug, n)).fetchone()
        if r is None:
            raise ValueError(f'{slug} references unknown asset position {n}')
        url, label, kind, http, digest, mime, data, status, ocr = r
        name = f'{kind.capitalize()} {n}'
        label = f' — {label}' if label else ''
        if http != 200:
            return f'\n\n[{name}: missing upstream (HTTP {http})]({url}){label}\n\n'
        file = materialize(digest, mime, data)
        heading = f'[{name}: original]({file.as_uri()}){label}\nLocal file: `{file}` · [MA source]({url})'
        if kind != 'image':
            return f'\n\n{heading}\n\n'
        if status == 'unsupported':
            return f'\n\n{heading}\nOCR unavailable for this image; inspect the original.\n\n'
        report = json.loads(ocr)
        if status == 'no_text_detected':
            return f'\n\n{heading}\nOCR detected no text; inspect the original if relevant.\n\n'
        lines = [heading]
        for grid in report.get('grids', []):
            lines += ['', 'OCR table (inferred; coordinates in original pixels):', *render_grid(grid)]
        if status == 'truncated':
            lines += ['', 'OCR stopped early; inspect the original for missing text.']
        text = report.get('markdown', report['text'])
        fence = '`' * max(3, 1 + max((len(run) for run in re.findall(r'`+', text)), default=0))
        lines += ['', 'Image text (OCR):', fence, text, fence]
        return '\n\n' + '\n'.join(lines) + '\n\n'

    return ASSET_TOKEN.sub(image, body)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    path = parser.add_mutually_exclusive_group()
    path.add_argument('--db', type=pathlib.Path)
    path.add_argument('--version', default='2.5', help='Manual branch (default: 2.5).')
    sub = parser.add_subparsers(dest='action', required=True)
    search = sub.add_parser('search', help='Search titles, breadcrumbs, article text and image OCR using FTS5.')
    search.add_argument('query', help='Short terms, an exact API name, or an FTS5 expression.')
    search.add_argument('--lua', action='store_true', help='Only Lua API topics.')
    search.add_argument('--limit', type=int, default=10)
    topic = sub.add_parser('topic', help='Read articles and in-place image OCR by exact slug.')
    topic.add_argument('slugs', nargs='+')
    source = sub.add_parser('source', help='Print original MA HTML for one exact slug.')
    source.add_argument('slug')
    asset = sub.add_parser('asset', help='Materialize an original asset by SHA-256 and print its local path.')
    asset.add_argument('sha256')
    asset.add_argument('--ocr-json', action='store_true', help='Print the stored OCR report instead.')
    sub.add_parser('issues', help='List source gaps and OCR/image coverage.')
    args = parser.parse_args()
    if not re.fullmatch(r'[0-9]+\.[0-9]+', args.version):
        parser.error('expected a manual branch, e.g. 2.5')
    db_path = args.db or ARCHIVES / f'grandMA3_manual_v{args.version}.sqlite'
    if not db_path.is_file():
        parser.error(f'Manual database not found: {db_path}')
    if args.action == 'search' and not 1 <= args.limit <= 40:
        parser.error('--limit must be between 1 and 40')
    try:
        with sqlite3.connect(db_path.resolve().as_uri() + '?mode=ro', uri=True) as db:
            db.execute('PRAGMA query_only=ON')
            schema = db.execute('PRAGMA user_version').fetchone()[0]
            if schema not in (0, 2):
                raise ValueError(f'unsupported archive schema {schema}')
            legacy = schema == 0
            if legacy and args.action in ('search', 'topic'):
                print('Legacy extraction: may omit article text and has no image OCR. Use `source` for original HTML.', file=sys.stderr)
            if args.action == 'search':
                rows = db.execute('''
                    SELECT topics.slug, topics.title, topics.url,
                           snippet(topic_search, 3, '[', ']', ' ... ', 24)
                    FROM topic_search JOIN topics USING (slug)
                    WHERE topic_search MATCH ?
                      AND (? = 0 OR substr(topics.slug,1,4)='lua_')
                    ORDER BY rank, topics.slug LIMIT ?
                ''', (args.query, int(args.lua), args.limit)).fetchall()
                if not rows:
                    print('No matches. FTS terms are ANDed: try fewer words, an API name, or OR between alternatives.')
                for slug, title, url, excerpt in rows:
                    print(f'{slug} | {title}\n{url}\n{ASSET_TOKEN.sub("[image]", excerpt)}\n')
                print('Excerpts may include image OCR. Read the relevant articles with: manual.py topic SLUG [SLUG ...]')
            elif args.action == 'source':
                r = db.execute('SELECT html_zlib FROM topics WHERE slug=?', (args.slug,)).fetchone()
                if r is None:
                    raise ValueError(f'unknown topic: {args.slug}')
                sys.stdout.buffer.write(zlib.decompress(r[0]))
            elif args.action == 'topic':
                missing = False
                for slug in args.slugs:
                    status_field = "'legacy'" if legacy else 'status'
                    row = db.execute(f'SELECT title,breadcrumb,body,url,{status_field} FROM topics WHERE slug=?', (slug,)).fetchone()
                    if row is None:
                        print(f'Topic not found: {slug}. Search first; do not invent a slug.', file=sys.stderr)
                        missing = True
                        continue
                    title, breadcrumb, body, url, status = row
                    if not body:
                        body = f'[No article text in this capture ({status}). Check the matching official HTML; this is not evidence the feature is absent.]'
                    elif not legacy:
                        body = expand_assets(db, slug, body)
                        if status.startswith('official_index_fallback:'):
                            index = db.execute("SELECT url FROM capture_files WHERE url LIKE '%/custom_searchIndex.js'").fetchone()
                            source = f'[official search data]({index[0]})' if index else 'official search data'
                            body = f'[Direct article unavailable; recovered from same-branch {source}.]\n\n{body}'
                    print(f'## {title or slug}\nSlug: {slug}\n{breadcrumb}\nSource: {url}\n\n{body}\n')
                if missing:
                    return 1
            elif legacy:
                raise ValueError(f'{args.action} needs an HTML+OCR archive, not the legacy extraction')
            elif args.action == 'asset':
                r = db.execute('SELECT id,mime,bytes,ocr_json FROM assets WHERE id=?', (args.sha256,)).fetchone()
                if r is None:
                    raise ValueError(f'unknown asset: {args.sha256}')
                print(r[3] or '{}' if args.ocr_json else materialize(*r[:3]))
            else:
                for key, value in db.execute('SELECT key,value FROM metadata ORDER BY key'):
                    print(f'{key}: {value}')
                for status, count in db.execute('SELECT ocr_status,count(*) FROM assets GROUP BY ocr_status ORDER BY ocr_status'):
                    print(f'assets {status}: {count}')
                for kind, url, detail in db.execute('SELECT kind,url,detail FROM issues ORDER BY kind,url,detail'):
                    print(f'{kind}\t{detail}\t{url}')
    except (sqlite3.Error, OSError, ValueError, zlib.error) as exc:
        print(f'Manual lookup failed: {exc}', file=sys.stderr)
        return 2
    return 0


if __name__ == '__main__':
    sys.exit(main())
