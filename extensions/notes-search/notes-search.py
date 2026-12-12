#!/usr/bin/env python3
"""Hybrid search over TiddlyWiki notes using Model2Vec and SQLite FTS5."""

from __future__ import annotations

import argparse
import fcntl
import hashlib
import json
import os
import re
import sqlite3
import sys
import warnings
from contextlib import contextmanager
from pathlib import Path

warnings.filterwarnings("ignore")
os.environ["TOKENIZERS_PARALLELISM"] = "false"


# The CLI and watcher must also work outside Pi.
def read_options() -> dict:
    agent_dir = os.environ.get("PI_CODING_AGENT_DIR") or Path.home() / ".pi" / "agent"
    config = Path(os.environ.get("PI_TOOLKIT_CONFIG") or Path(agent_dir) / "pi-toolkit.json")
    if not config.is_absolute():
        raise SystemExit("Use an absolute path for the Pi toolkit configuration")
    try:
        options = json.loads(config.read_text(encoding="utf-8")).get("options", {}).get("notes-search", {})
    except FileNotFoundError:
        return {}
    except (OSError, ValueError, AttributeError):
        raise SystemExit("Cannot read Pi toolkit configuration") from None
    return options if isinstance(options, dict) else {}


OPTIONS = read_options()
if OPTIONS.get("allowDownloads") is not True:
    os.environ["HF_HUB_OFFLINE"] = "1"
NOTEBOOK_DIR = Path(str(OPTIONS.get("tiddlersDir", "")))
DATA_DIR = Path(str(OPTIONS.get("dataDir", "")))
DB_PATH = DATA_DIR / "notes.db"
MODEL_DIR = DATA_DIR / "potion-retrieval-32M"
MODEL_NAME = "minishlab/potion-retrieval-32M"
MODEL_REVISION = "6fc8051fab2a1e0ee76689cf08c853792ac285e7"
MODEL_REVISION_PATH = MODEL_DIR / ".revision"
CHUNK_CHARACTER_LIMIT = 3_000
CHUNK_OVERLAP_CHARACTERS = 300
SCHEMA_VERSION = f"3:{MODEL_NAME}@{MODEL_REVISION}:{CHUNK_CHARACTER_LIMIT}:{CHUNK_OVERLAP_CHARACTERS}"
RRF_RANK_CONSTANT = 60
BM25_RRF_WEIGHT = 1.25
MINIMUM_CANDIDATES = 100
SKIP_PREFIXES = ("$__", "$:/")

_model = None


def parse_tid(path: Path) -> dict | None:
    """Parse an indexable TiddlyWiki .tid file."""
    if any(path.stem.startswith(prefix) for prefix in SKIP_PREFIXES):
        return None

    try:
        raw = path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return None

    lines = raw.split("\n")
    metadata: dict[str, str] = {}
    body_start = 0
    for index, line in enumerate(lines):
        if not line.strip():
            body_start = index + 1
            break
        match = re.match(r"^(\w[\w-]*)\s*:\s*(.*)", line)
        if not match:
            body_start = 0
            break
        metadata[match.group(1).lower()] = match.group(2).strip()

    title = metadata.get("title", path.stem)
    tags = parse_tags(metadata.get("tags", ""))
    body = "\n".join(lines[body_start:]).strip()
    content_type = metadata.get("type", "")
    if content_type and not content_type.startswith("text/") and not body:
        return None

    doc_text = "\n".join(part for part in [title, body] if part)
    if len(doc_text.strip()) < 5:
        return None

    return {
        "id": str(path),
        "title": title,
        "tags": tags,
        "body": body,
        "doc_text": doc_text,
        "content_hash": hashlib.md5(raw.encode()).hexdigest(),
        "modified": metadata.get("modified", ""),
        "created": metadata.get("created", ""),
        "creator": metadata.get("creator", ""),
        "path": str(path),
    }


def parse_tags(raw_tags: str) -> list[str]:
    """Parse TiddlyWiki bracketed and single-word tags."""
    matches = re.findall(r"\[\[([^\]]+)\]\]|(\S+)", raw_tags)
    return [bracketed or single for bracketed, single in matches]


def chunk_text(text: str, limit: int, overlap: int) -> list[str]:
    """Split text into overlapping character windows without dropping content."""
    if limit <= overlap:
        raise ValueError("Chunk character limit must be greater than overlap")
    if not text:
        return [""]

    chunks: list[str] = []
    step = limit - overlap
    for start in range(0, len(text), step):
        chunks.append(text[start:start + limit])
        if start + limit >= len(text):
            break
    return chunks


def chunk_document(text: str) -> list[str]:
    """Split a document using the configured complete-text windows."""
    return chunk_text(text, CHUNK_CHARACTER_LIMIT, CHUNK_OVERLAP_CHARACTERS)


def make_chunks(tiddler: dict) -> list[dict]:
    """Create chunk records with the title available to every retrieval chunk."""
    body_chunks = chunk_document(tiddler["body"])
    chunk_count = len(body_chunks)
    return [
        {
            "id": f'{tiddler["id"]}::chunk:{index}',
            "text": "\n".join(part for part in [tiddler["title"], body] if part),
            "body": body,
            "index": index,
            "count": chunk_count,
            "tiddler": tiddler,
        }
        for index, body in enumerate(body_chunks)
    ]


def model_is_complete() -> bool:
    """Return whether the complete pinned Model2Vec revision is installed."""
    required_files = ("config.json", "model.safetensors", "tokenizer.json")
    files_exist = all(
        (MODEL_DIR / filename).is_file() and (MODEL_DIR / filename).stat().st_size > 0
        for filename in required_files
    )
    try:
        installed_revision = MODEL_REVISION_PATH.read_text(encoding="utf-8").strip()
    except OSError:
        installed_revision = ""
    return files_exist and installed_revision == MODEL_REVISION


def ensure_local_model(allow_download: bool) -> None:
    """Validate the local model, downloading or repairing it during indexing."""
    if model_is_complete():
        return
    if not allow_download:
        raise RuntimeError("Model is not installed completely. Run: notes-search index")

    if OPTIONS.get("allowDownloads") is not True:
        raise RuntimeError("Model missing. Enable options.notes-search.allowDownloads to download it during indexing.")

    from huggingface_hub import snapshot_download

    MODEL_DIR.parent.mkdir(parents=True, exist_ok=True)
    snapshot_download(repo_id=MODEL_NAME, revision=MODEL_REVISION, local_dir=MODEL_DIR, token=False)
    MODEL_REVISION_PATH.write_text(MODEL_REVISION + "\n", encoding="utf-8")
    if not model_is_complete():
        raise RuntimeError("Model download completed without all required files")


def load_model(allow_download: bool = False):
    """Load Model2Vec from the validated local model directory."""
    global _model
    if _model is not None:
        return _model

    from model2vec import StaticModel

    ensure_local_model(allow_download)
    _model = StaticModel.from_pretrained(MODEL_DIR, normalize=True)
    return _model


def normalize_embeddings(embeddings):
    """Return normalized float32 embedding rows."""
    import numpy as np

    values = np.asarray(embeddings, dtype=np.float32)
    if values.ndim == 1:
        values = values.reshape(1, -1)
    norms = np.linalg.norm(values, axis=1, keepdims=True)
    norms[norms == 0] = 1
    return values / norms


def embed_texts(texts: list[str], allow_download: bool = False):
    """Embed and normalize text with the local static model."""
    model = load_model(allow_download=allow_download)
    return normalize_embeddings(model.encode(texts))


def embedding_to_blob(embedding) -> bytes:
    """Serialize one embedding as little-endian float32 bytes."""
    import numpy as np

    return np.asarray(embedding, dtype="<f4").tobytes()


def embedding_from_blob(blob: bytes):
    """Read one embedding from SQLite without copying it."""
    import numpy as np

    return np.frombuffer(blob, dtype="<f4")


def model_embedding_bytes() -> int:
    """Return the exact serialized size expected from the pinned model."""
    return int(embed_texts(["embedding dimension probe"]).shape[1]) * 4


def connect_database(read_only: bool = False, database_path: Path | None = None) -> sqlite3.Connection:
    """Open a notes database and return rows by column name."""
    path = database_path or DB_PATH
    if read_only:
        connection = sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)
    else:
        path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(path)
        connection.execute("PRAGMA journal_mode=DELETE")
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys=ON")
    return connection


def require_notebook(connection: sqlite3.Connection) -> None:
    """Allow an unbound legacy database only at its explicitly trusted location."""
    row = connection.execute("SELECT value FROM index_metadata WHERE key = 'notebook_root'").fetchone()
    root = str(NOTEBOOK_DIR)
    if row is not None:
        if row["value"] == root:
            return
    elif (OPTIONS.get("legacyTiddlersDir") == root
          and OPTIONS.get("legacyDataDir") == str(DATA_DIR.resolve())
          and all(Path(note[0]).parent == NOTEBOOK_DIR for note in connection.execute("SELECT path FROM notes"))):
        return
    print(json.dumps({"status": "error", "message": "Index belongs to another notebook or is unbound. Use a separate dataDir or run index --force to replace it."}))
    sys.exit(1)


def schema_version(*, replacing: bool = False) -> str | None:
    """Read the active index version without modifying the database."""
    if not DB_PATH.is_file():
        return None
    try:
        with connect_database(read_only=True) as connection:
            row = connection.execute(
                "SELECT value FROM index_metadata WHERE key = 'schema_version'"
            ).fetchone()
            if not replacing:
                require_notebook(connection)
            return row["value"] if row else None
    except sqlite3.Error:
        return None


def initialize_schema(connection: sqlite3.Connection) -> None:
    """Create a fresh schema or verify that an existing one is compatible."""
    connection.execute("CREATE TABLE IF NOT EXISTS index_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
    version_row = connection.execute(
        "SELECT value FROM index_metadata WHERE key = 'schema_version'"
    ).fetchone()
    if version_row is not None and version_row["value"] != SCHEMA_VERSION:
        raise RuntimeError("Cannot initialize an incompatible notes index in place")

    connection.executescript(
        """
        CREATE TABLE IF NOT EXISTS notes (
            path TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            tags_json TEXT NOT NULL,
            content_hash TEXT NOT NULL,
            modified TEXT NOT NULL,
            created TEXT NOT NULL,
            creator TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS note_tags (
            path TEXT NOT NULL REFERENCES notes(path) ON DELETE CASCADE,
            tag TEXT NOT NULL COLLATE NOCASE,
            PRIMARY KEY (path, tag)
        );
        CREATE INDEX IF NOT EXISTS note_tags_tag ON note_tags(tag COLLATE NOCASE);
        CREATE TABLE IF NOT EXISTS chunks (
            chunk_id TEXT UNIQUE NOT NULL,
            path TEXT NOT NULL REFERENCES notes(path) ON DELETE CASCADE,
            chunk_index INTEGER NOT NULL,
            chunk_count INTEGER NOT NULL,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            text TEXT NOT NULL,
            embedding BLOB NOT NULL,
            PRIMARY KEY (path, chunk_index)
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
            chunk_id UNINDEXED,
            path UNINDEXED,
            title,
            body,
            tokenize = 'unicode61 remove_diacritics 2'
        );
        """
    )
    connection.execute(
        "INSERT OR REPLACE INTO index_metadata(key, value) VALUES ('schema_version', ?)",
        (SCHEMA_VERSION,),
    )
    connection.execute(
        "INSERT OR IGNORE INTO index_metadata(key, value) VALUES ('notebook_root', ?)",
        (str(NOTEBOOK_DIR),),
    )


def get_existing_tiddlers(connection: sqlite3.Connection) -> dict[str, dict]:
    """Read stored hashes and chunk integrity data grouped by note path."""
    existing: dict[str, dict] = {}
    rows = connection.execute(
        """
        SELECT n.path, n.content_hash, c.chunk_id, c.chunk_index, c.chunk_count
        FROM notes n LEFT JOIN chunks c ON c.path = n.path
        ORDER BY n.path, c.chunk_index
        """
    )
    for row in rows:
        entry = existing.setdefault(
            row["path"],
            {"chunk_ids": [], "content_hashes": {row["content_hash"]}, "chunk_indices": set(), "chunk_counts": set()},
        )
        if row["chunk_id"] is not None:
            entry["chunk_ids"].append(row["chunk_id"])
            entry["chunk_indices"].add(row["chunk_index"])
            entry["chunk_counts"].add(row["chunk_count"])
    return existing


def is_complete_tiddler(entry: dict, content_hash: str) -> bool:
    """Return whether a stored note has one complete chunk set."""
    if entry["content_hashes"] != {content_hash} or len(entry["chunk_counts"]) != 1:
        return False
    chunk_count = next(iter(entry["chunk_counts"]))
    return (
        chunk_count > 0
        and len(entry["chunk_ids"]) == chunk_count
        and entry["chunk_indices"] == set(range(chunk_count))
    )


@contextmanager
def index_lock():
    """Serialize writers across watcher and manual index operations."""
    DB_PATH.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with DB_PATH.with_suffix(".lock").open("a") as lock_file:
        fcntl.flock(lock_file, fcntl.LOCK_EX)
        yield


def prepare_changed_chunks(tiddlers: list[dict]) -> list[dict]:
    """Create and embed replacement chunks before mutating the live index."""
    chunks = [chunk for tiddler in tiddlers for chunk in make_chunks(tiddler)]
    if not chunks:
        return chunks
    embeddings = embed_texts([chunk["text"] for chunk in chunks], allow_download=True)
    for chunk, embedding in zip(chunks, embeddings):
        chunk["embedding"] = embedding_to_blob(embedding)
    return chunks


def delete_note(connection: sqlite3.Connection, path: str) -> None:
    """Delete a note from relational and FTS storage."""
    connection.execute("DELETE FROM chunks_fts WHERE path = ?", (path,))
    connection.execute("DELETE FROM notes WHERE path = ?", (path,))


def insert_note(connection: sqlite3.Connection, tiddler: dict, chunks: list[dict]) -> None:
    """Insert one complete note and its precomputed retrieval records."""
    connection.execute(
        """
        INSERT INTO notes(path, title, tags_json, content_hash, modified, created, creator)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            tiddler["path"], tiddler["title"], json.dumps(tiddler["tags"]),
            tiddler["content_hash"], tiddler["modified"], tiddler["created"], tiddler["creator"],
        ),
    )
    unique_tags = {tag.casefold(): tag for tag in tiddler["tags"]}
    connection.executemany(
        "INSERT INTO note_tags(path, tag) VALUES (?, ?)",
        [(tiddler["path"], tag) for tag in unique_tags.values()],
    )
    for chunk in chunks:
        connection.execute(
            """
            INSERT INTO chunks(chunk_id, path, chunk_index, chunk_count, title, body, text, embedding)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                chunk["id"], tiddler["path"], chunk["index"], chunk["count"],
                tiddler["title"], chunk["body"], chunk["text"], chunk["embedding"],
            ),
        )
        connection.execute(
            "INSERT INTO chunks_fts(chunk_id, path, title, body) VALUES (?, ?, ?, ?)",
            (chunk["id"], tiddler["path"], tiddler["title"], chunk["body"]),
        )


def validate_index(connection: sqlite3.Connection, current: dict[str, dict]) -> None:
    """Reject transactions that do not contain every current note completely."""
    stored = get_existing_tiddlers(connection)
    if stored.keys() != current.keys():
        raise RuntimeError("Index validation failed: stored note paths differ from notebook")
    incomplete = [path for path, note in current.items() if not is_complete_tiddler(stored[path], note["content_hash"])]
    if incomplete:
        raise RuntimeError(f"Index validation failed: {len(incomplete)} notes have incomplete chunks")

    chunk_rows = connection.execute("SELECT chunk_id, LENGTH(embedding) AS bytes FROM chunks").fetchall()
    fts_ids = [row["chunk_id"] for row in connection.execute("SELECT chunk_id FROM chunks_fts")]
    chunk_ids = [row["chunk_id"] for row in chunk_rows]
    if len(fts_ids) != len(set(fts_ids)) or set(chunk_ids) != set(fts_ids):
        raise RuntimeError("Index validation failed: BM25 and vector chunk identities differ")

    embedding_sizes = {row["bytes"] for row in chunk_rows}
    expected_embedding_bytes = model_embedding_bytes()
    if chunk_rows and embedding_sizes != {expected_embedding_bytes}:
        raise RuntimeError(
            f"Index validation failed: expected {expected_embedding_bytes}-byte embeddings, found {sorted(embedding_sizes)}"
        )


def chunks_grouped_by_path(chunks: list[dict]) -> dict[str, list[dict]]:
    """Group prepared chunks by their parent note path."""
    grouped: dict[str, list[dict]] = {}
    for chunk in chunks:
        grouped.setdefault(chunk["tiddler"]["path"], []).append(chunk)
    return grouped


def prepare_active_database_for_replacement() -> None:
    """Checkpoint legacy WAL state so a single-file replacement is safe."""
    if not DB_PATH.is_file():
        return
    with sqlite3.connect(DB_PATH, timeout=30) as connection:
        connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        connection.execute("PRAGMA journal_mode=DELETE")
    for suffix in ("-wal", "-shm"):
        Path(f"{DB_PATH}{suffix}").unlink(missing_ok=True)


def replace_database_atomically(current: dict[str, dict]) -> int:
    """Build and validate a replacement index before swapping it into service."""
    import tempfile

    ensure_local_model(allow_download=True)
    prepared_chunks = prepare_changed_chunks(list(current.values()))
    chunks_by_path = chunks_grouped_by_path(prepared_chunks)
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)

    descriptor, temporary_name = tempfile.mkstemp(prefix="notes-rebuild-", suffix=".db", dir=DB_PATH.parent)
    os.close(descriptor)
    temporary_path = Path(temporary_name)
    try:
        with connect_database(database_path=temporary_path) as connection:
            initialize_schema(connection)
            for tiddler in current.values():
                insert_note(connection, tiddler, chunks_by_path[tiddler["path"]])
            validate_index(connection, current)
            connection.commit()
            total_chunks = connection.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
        prepare_active_database_for_replacement()
        os.replace(temporary_path, DB_PATH)
        return total_chunks
    finally:
        if temporary_path.exists():
            temporary_path.unlink()


def index(args) -> None:
    """Incrementally precompute dense and BM25 indexes for all notes."""
    with index_lock():
        index_locked(args)


def index_locked(args) -> None:
    """Prepare replacements, then atomically update the SQLite index."""
    if not NOTEBOOK_DIR.is_dir():
        print(json.dumps({"status": "error", "message": f"Notebook directory not found: {NOTEBOOK_DIR}"}))
        return

    tid_files = list(NOTEBOOK_DIR.glob("*.tid"))
    tiddlers = [parsed for path in tid_files if (parsed := parse_tid(path))]
    current = {tiddler["path"]: tiddler for tiddler in tiddlers}
    ensure_local_model(allow_download=True)

    version = schema_version(replacing=args.force)
    if args.force or version != SCHEMA_VERSION:
        previous_paths: set[str] = set()
        if version == SCHEMA_VERSION:
            with connect_database(read_only=True) as connection:
                previous_paths = set(get_existing_tiddlers(connection))
        total_chunks = replace_database_atomically(current)
        print(json.dumps({
            "status": "ok",
            "added": len(current.keys() - previous_paths),
            "updated": len(current.keys() & previous_paths),
            "removed": len(previous_paths - current.keys()),
            "total": len(current),
            "chunks": total_chunks,
        }))
        return

    with connect_database() as connection:
        initialize_schema(connection)
        connection.commit()
        existing = get_existing_tiddlers(connection)
        added_paths = current.keys() - existing.keys()
        removed_paths = existing.keys() - current.keys()
        updated_paths = {
            path for path in current.keys() & existing.keys()
            if not is_complete_tiddler(existing[path], current[path]["content_hash"])
        }

        changed_paths = added_paths | updated_paths
        changed_tiddlers = [current[path] for path in changed_paths]
        chunks_by_path = chunks_grouped_by_path(prepare_changed_chunks(changed_tiddlers))

        connection.execute("BEGIN IMMEDIATE")
        try:
            for path in removed_paths | updated_paths:
                delete_note(connection, path)
            for tiddler in changed_tiddlers:
                insert_note(connection, tiddler, chunks_by_path[tiddler["path"]])
            validate_index(connection, current)
            connection.commit()
        except Exception:
            connection.rollback()
            raise

        total_chunks = connection.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]

    if not changed_paths and not removed_paths:
        print(json.dumps({
            "status": "ok", "message": "Index up to date", "total": len(current), "chunks": total_chunks,
        }))
        return

    print(json.dumps({
        "status": "ok",
        "added": len(added_paths),
        "updated": len(updated_paths),
        "removed": len(removed_paths),
        "total": len(current),
        "chunks": total_chunks,
    }))


def normalized_tags(args) -> list[str]:
    """Combine legacy and multi-tag arguments without case-insensitive duplicates."""
    requested = ([args.tag] if getattr(args, "tag", None) else []) + list(getattr(args, "tags", []) or [])
    unique: dict[str, str] = {}
    for tag in requested:
        stripped = tag.strip()
        if stripped:
            unique.setdefault(stripped.casefold(), stripped)
    return list(unique.values())


def matching_paths(connection: sqlite3.Connection, tags: list[str], tag_match: str) -> set[str] | None:
    """Return paths satisfying hard tag constraints, or None when unconstrained."""
    if not tags:
        return None
    placeholders = ",".join("?" for _ in tags)
    if tag_match == "any":
        rows = connection.execute(
            f"SELECT DISTINCT path FROM note_tags WHERE tag COLLATE NOCASE IN ({placeholders})",
            tags,
        )
    else:
        rows = connection.execute(
            f"""
            SELECT path FROM note_tags
            WHERE tag COLLATE NOCASE IN ({placeholders})
            GROUP BY path HAVING COUNT(DISTINCT tag COLLATE NOCASE) = ?
            """,
            [*tags, len(tags)],
        )
    return {row["path"] for row in rows}


def fts_query(search_text: str) -> str:
    """Convert arbitrary user text into a safe broad-match FTS5 expression."""
    tokens = re.findall(r"\w+", search_text, flags=re.UNICODE)
    return " OR ".join(f'"{token.replace(chr(34), chr(34) * 2)}"' for token in tokens)


def rank_dense_chunks(connection: sqlite3.Connection, query: str, allowed_paths: set[str] | None) -> tuple[list[str], dict[str, float]]:
    """Rank eligible chunks by cosine similarity to the Model2Vec query."""
    import numpy as np

    query_embedding = embed_texts([query])[0]
    rows = connection.execute("SELECT chunk_id, path, embedding FROM chunks")
    scored = []
    for row in rows:
        if allowed_paths is not None and row["path"] not in allowed_paths:
            continue
        stored_embedding = embedding_from_blob(row["embedding"])
        if stored_embedding.shape != query_embedding.shape:
            raise RuntimeError("Stored embeddings do not match the local model. Run: notes-search index --force")
        scored.append((row["chunk_id"], float(np.dot(query_embedding, stored_embedding))))
    scored.sort(key=lambda item: item[1], reverse=True)
    return [chunk_id for chunk_id, _ in scored], dict(scored)


def rank_bm25_chunks(connection: sqlite3.Connection, query: str, allowed_paths: set[str] | None) -> list[str]:
    """Rank eligible chunks using SQLite's precomputed FTS5 index."""
    expression = fts_query(query)
    if not expression:
        return []
    rows = connection.execute(
        """
        SELECT chunk_id, path
        FROM chunks_fts
        WHERE chunks_fts MATCH ?
        ORDER BY bm25(chunks_fts, 0.0, 0.0, 2.0, 1.0)
        """,
        (expression,),
    )
    return [row["chunk_id"] for row in rows if allowed_paths is None or row["path"] in allowed_paths]


def reciprocal_rank_fusion(
    rankings: list[list[str]],
    candidate_limit: int,
    weights: list[float] | None = None,
) -> list[tuple[str, float]]:
    """Fuse rankings, with optional source weights for deterministic priorities."""
    ranking_weights = weights or [1.0] * len(rankings)
    if len(ranking_weights) != len(rankings):
        raise ValueError("Each ranking must have one fusion weight")

    fused: dict[str, float] = {}
    for ranking, weight in zip(rankings, ranking_weights):
        for rank, chunk_id in enumerate(ranking[:candidate_limit], start=1):
            fused[chunk_id] = fused.get(chunk_id, 0.0) + weight / (RRF_RANK_CONSTANT + rank)
    return sorted(fused.items(), key=lambda item: item[1], reverse=True)


def fetch_chunk_metadata(connection: sqlite3.Connection, chunk_ids: list[str]) -> dict[str, sqlite3.Row]:
    """Fetch result metadata for fused candidates."""
    if not chunk_ids:
        return {}
    placeholders = ",".join("?" for _ in chunk_ids)
    rows = connection.execute(
        f"""
        SELECT c.chunk_id, c.path, c.chunk_index, c.chunk_count, c.text,
               n.title, n.tags_json, n.modified, n.creator
        FROM chunks c JOIN notes n ON n.path = c.path
        WHERE c.chunk_id IN ({placeholders})
        """,
        chunk_ids,
    )
    return {row["chunk_id"]: row for row in rows}


def search(args) -> None:
    """Return note-level results from fused dense and BM25 chunk rankings."""
    if not DB_PATH.is_file():
        print(json.dumps({"status": "error", "message": "No index found. Run: notes-search index"}))
        sys.exit(1)

    tags = normalized_tags(args)
    with connect_database(read_only=True) as connection:
        require_notebook(connection)
        allowed_paths = matching_paths(connection, tags, args.tag_match)
        if allowed_paths == set():
            print_search_results(args, tags, [])
            return

        dense_ranking, dense_scores = rank_dense_chunks(connection, args.query, allowed_paths)
        bm25_ranking = rank_bm25_chunks(connection, args.query, allowed_paths)
        candidate_limit = max(MINIMUM_CANDIDATES, len(dense_ranking), len(bm25_ranking))
        fused = reciprocal_rank_fusion(
            [dense_ranking, bm25_ranking],
            candidate_limit,
            weights=[1.0, BM25_RRF_WEIGHT],
        )
        metadata = fetch_chunk_metadata(connection, [chunk_id for chunk_id, _ in fused])

        hits = []
        seen_paths: set[str] = set()
        bm25_ids = set(bm25_ranking)
        for chunk_id, fusion_score in fused:
            row = metadata[chunk_id]
            if row["path"] in seen_paths:
                continue
            seen_paths.add(row["path"])
            hits.append({
                "title": row["title"],
                "tags": ", ".join(json.loads(row["tags_json"])),
                "similarity": round(dense_scores[chunk_id], 3),
                "hybrid_score": round(fusion_score, 6),
                "matched_by": "hybrid" if chunk_id in bm25_ids else "dense",
                "preview": row["text"][:300],
                "path": row["path"],
                "modified": row["modified"],
                "creator": row["creator"],
                "chunk_index": row["chunk_index"],
                "chunk_count": row["chunk_count"],
            })
            if len(hits) >= args.n:
                break

    print_search_results(args, tags, hits)


def print_search_results(args, tags: list[str], results: list[dict]) -> None:
    """Print the stable JSON search response."""
    print(json.dumps({
        "status": "ok",
        "query": args.query,
        "tags": tags,
        "tag_match": args.tag_match,
        "results": results,
    }))


def stats(_args) -> None:
    """Show notebook and hybrid-index statistics without loading the model."""
    indexed_notes = 0
    indexed_chunks = 0
    if DB_PATH.is_file():
        try:
            with connect_database(read_only=True) as connection:
                require_notebook(connection)
                indexed_notes = connection.execute("SELECT COUNT(*) FROM notes").fetchone()[0]
                indexed_chunks = connection.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
        except sqlite3.Error:
            pass

    tid_files = list(NOTEBOOK_DIR.glob("*.tid")) if NOTEBOOK_DIR.is_dir() else []
    indexable = sum(1 for path in tid_files if parse_tid(path) is not None)
    print(json.dumps({
        "status": "ok",
        "indexed": indexed_notes,
        "indexed_chunks": indexed_chunks,
        "total_tid_files": len(tid_files),
        "indexable": indexable,
        "db_path": str(DB_PATH),
        "model": MODEL_NAME,
        "retrieval": "model2vec+bm25",
    }))


def main() -> None:
    global NOTEBOOK_DIR
    os.umask(0o077)
    for directory in (NOTEBOOK_DIR, DATA_DIR):
        if not directory.is_absolute() or any(c in str(directory) for c in "\r\n\0"):
            raise SystemExit("Set options.notes-search.tiddlersDir and dataDir to absolute paths")
    if not NOTEBOOK_DIR.is_dir():
        raise SystemExit("Configured tiddlersDir is not a directory")
    NOTEBOOK_DIR = NOTEBOOK_DIR.resolve(strict=True)
    if sys.argv[1:] == ["--watch-paths"]:
        print(DATA_DIR / "venv" / "bin" / "python")
        print(NOTEBOOK_DIR)
        return

    parser = argparse.ArgumentParser(description="Hybrid search over TiddlyWiki notes")
    subparsers = parser.add_subparsers(dest="command")

    index_parser = subparsers.add_parser("index", help="Build or update the search index")
    index_parser.add_argument("--force", action="store_true", help="Re-embed every note")

    search_parser = subparsers.add_parser("search", help="Search notes")
    search_parser.add_argument("query", help="Search query")
    search_parser.add_argument("-n", type=int, default=5, help="Number of results")
    search_parser.add_argument("-t", "--tag", help="Legacy single-tag filter")
    search_parser.add_argument("--tags", action="append", default=[], help="Tag filter; repeat for multiple tags")
    search_parser.add_argument("--tag-match", choices=("all", "any"), default="all", help="How multiple tags combine")

    subparsers.add_parser("stats", help="Show index statistics")

    known_commands = {"index", "search", "stats"}
    if len(sys.argv) > 1 and sys.argv[1] not in known_commands:
        sys.argv.insert(1, "search")

    args = parser.parse_args()
    if args.command is None:
        parser.print_help()
        sys.exit(1)
    if args.command == "index":
        if OPTIONS.get("allowDownloads") is not True and not model_is_complete():
            print(json.dumps({"status": "error", "message": "Model missing. Enable options.notes-search.allowDownloads to download it during indexing."}))
            sys.exit(1)
        index(args)
    elif args.command == "search":
        search(args)
    else:
        stats(args)


if __name__ == "__main__":
    main()
