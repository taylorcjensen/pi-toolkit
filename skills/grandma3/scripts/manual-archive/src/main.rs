mod article;
mod capture;
mod ocr;

use anyhow::{Context, Result, ensure};
use clap::{Parser, Subcommand};
use flate2::{Compression, write::ZlibEncoder};
use rayon::prelude::*;
use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
};

#[derive(Parser)]
#[command(
    about = "Capture MA Lighting's versioned web manual and build a self-contained SQLite archive"
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Fetch the official TOC, articles, and the assets referenced in them; resume by URL.
    Fetch {
        #[arg(long)]
        version: String,
        #[arg(long)]
        capture: PathBuf,
        /// Fetch a specimen only (not a complete manual). Repeat for multiple slugs.
        #[arg(long)]
        topic: Vec<String>,
        #[arg(long, default_value_t = 4, value_parser = clap::value_parser!(u16).range(1..=8))]
        jobs: u16,
    },
    /// Turn a frozen capture into SQLite without networking. Never overwrite an existing DB.
    Build {
        #[arg(long)]
        capture: PathBuf,
        #[arg(long)]
        output: PathBuf,
        /// Local LightOnOCR command; its model and runtime identity are recorded in the DB.
        #[arg(long, default_value = "lighton-ocr")]
        lighton_ocr: PathBuf,
        #[arg(long, default_value_t = 4, value_parser = clap::value_parser!(u16).range(1..=16))]
        jobs: u16,
    },
}

#[derive(Debug, Serialize, Deserialize)]
struct Response {
    url: String,
    status: u16,
    mime: String,
    sha256: String,
}

#[derive(Debug, Serialize, Deserialize)]
struct Topic {
    slug: String,
    breadcrumb: String,
    in_toc: bool,
    response: Response,
}

#[derive(Debug, Serialize, Deserialize)]
struct Manifest {
    format: u32,
    version: String,
    complete_toc: bool,
    toc: Response,
    search: Option<Response>,
    topics: Vec<Topic>,
    assets: Vec<Response>,
}

fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

fn write_atomic(path: &Path, data: &[u8]) -> Result<()> {
    let parent = parent(path);
    fs::create_dir_all(parent)?;
    let mut f = tempfile::NamedTempFile::new_in(parent)?;
    f.write_all(data)?;
    f.persist(path).map_err(|e| e.error)?;
    Ok(())
}

fn parent(path: &Path) -> &Path {
    path.parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."))
}

fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T> {
    serde_json::from_slice(&fs::read(path).with_context(|| path.display().to_string())?)
        .with_context(|| path.display().to_string())
}

fn blob(dir: &Path, response: &Response) -> Result<Vec<u8>> {
    ensure!(
        response.sha256.len() == 64 && response.sha256.bytes().all(|b| b.is_ascii_hexdigit()),
        "invalid blob hash"
    );
    let bytes = fs::read(dir.join("blobs").join(&response.sha256))?;
    ensure!(
        sha(&bytes) == response.sha256,
        "capture hash mismatch: {}",
        response.url
    );
    Ok(bytes)
}

fn compress(bytes: &[u8]) -> Result<Vec<u8>> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(bytes)?;
    Ok(encoder.finish()?)
}

fn main() -> Result<()> {
    match Cli::parse().command {
        Command::Fetch {
            version,
            capture,
            topic,
            jobs,
        } => capture::fetch(&version, &capture, &topic, jobs.into()),
        Command::Build {
            capture,
            output,
            lighton_ocr,
            jobs,
        } => build(&capture, &output, &lighton_ocr, jobs.into()),
    }
}

const SCHEMA: &str = r#"
PRAGMA page_size=4096;
PRAGMA foreign_keys=ON;
PRAGMA application_id=1196247373;
PRAGMA user_version=2;
CREATE TABLE metadata(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE capture_files(url TEXT PRIMARY KEY, http_status INTEGER NOT NULL, mime TEXT NOT NULL, sha256 TEXT NOT NULL, data BLOB NOT NULL) WITHOUT ROWID;
CREATE TABLE topics(
 slug TEXT PRIMARY KEY, title TEXT NOT NULL, breadcrumb TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
 body TEXT NOT NULL, html_zlib BLOB NOT NULL, sha256 TEXT NOT NULL,
 status TEXT NOT NULL, in_toc INTEGER NOT NULL, http_status INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE assets(
 id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL,
 ocr_status TEXT NOT NULL, ocr_text TEXT NOT NULL, ocr_json TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE asset_urls(
 url TEXT PRIMARY KEY, http_status INTEGER NOT NULL, sha256 TEXT NOT NULL REFERENCES assets(id)
) WITHOUT ROWID;
CREATE TABLE topic_assets(
 slug TEXT NOT NULL REFERENCES topics(slug), position INTEGER NOT NULL,
 url TEXT NOT NULL REFERENCES asset_urls(url), label TEXT NOT NULL, kind TEXT NOT NULL,
 PRIMARY KEY(slug,position)
) WITHOUT ROWID;
CREATE TABLE issues(kind TEXT NOT NULL, url TEXT NOT NULL, detail TEXT NOT NULL, PRIMARY KEY(kind,url,detail)) WITHOUT ROWID;
CREATE VIRTUAL TABLE topic_search USING fts5(slug UNINDEXED,title,breadcrumb,body);
"#;

fn build(dir: &Path, output: &Path, lighton_ocr: &Path, jobs: usize) -> Result<()> {
    ensure!(
        !output.exists(),
        "output already exists: {}",
        output.display()
    );
    let manifest: Manifest = read_json(&dir.join("manifest.json"))?;
    ensure!(
        matches!(manifest.format, 1 | 2),
        "unsupported capture manifest"
    );
    let base = capture::base_url(&manifest.version)?;
    let indexed = match &manifest.search {
        Some(search) => capture::search_entries(&blob(dir, search)?)?,
        None => Default::default(),
    };
    let engine = ocr::Engine::new(lighton_ocr, &dir.join("ocr"))?;
    let pool = rayon::ThreadPoolBuilder::new().num_threads(jobs).build()?;
    let mut images = BTreeSet::new();
    let mut articles = Vec::new();
    for topic in &manifest.topics {
        let raw = blob(dir, &topic.response)?;
        let page = article::parse(
            &base,
            &topic.response.url,
            topic.response.status,
            &raw,
            indexed.get(&topic.slug),
        )?;
        images.extend(
            page.assets
                .iter()
                .filter(|a| a.kind == "image")
                .map(|a| a.url.clone()),
        );
        articles.push(page);
    }
    let mut unique = std::collections::BTreeMap::<_, &Response>::new();
    for r in &manifest.assets {
        let entry = unique.entry(r.sha256.clone()).or_insert(r);
        if r.status == 200 && images.contains(&r.url) {
            *entry = r;
        }
    }
    let unique: Vec<_> = unique.into_values().collect();
    fs::create_dir_all(parent(output))?;
    let temp = tempfile::NamedTempFile::new_in(parent(output))?;
    let mut conn = Connection::open(temp.path())?;
    conn.execute_batch(SCHEMA)?;
    let tx = conn.transaction()?;
    for (k, v) in [
        ("version", manifest.version.clone()),
        ("origin", base.to_string()),
        ("complete_toc", manifest.complete_toc.to_string()),
        ("ocr_engine", engine.identity.clone()),
        (
            "manifest_sha256",
            sha(&fs::read(dir.join("manifest.json"))?),
        ),
    ] {
        tx.execute("INSERT INTO metadata VALUES(?,?)", params![k, v])?;
    }
    for source in std::iter::once(&manifest.toc).chain(manifest.search.iter()) {
        tx.execute(
            "INSERT INTO capture_files VALUES(?,?,?,?,?)",
            params![
                source.url,
                source.status,
                source.mime,
                source.sha256,
                blob(dir, source)?
            ],
        )?;
    }
    if !manifest.complete_toc {
        issue(
            &tx,
            "specimen",
            base.as_str(),
            "selected articles only; not a complete TOC",
        )?;
    }
    let total = unique.len();
    let started = std::time::Instant::now();
    // Batch only OCR outputs in memory; insert in stable SHA order regardless of worker timing.
    for (i, batch) in unique.chunks((jobs * 4).max(32)).enumerate() {
        let results = pool.install(|| {
            batch
                .par_iter()
                .map(|r| {
                    let bytes = blob(dir, r)?;
                    let report = if r.status == 200 && images.contains(&r.url) {
                        Some(
                            engine
                                .recognize(&r.sha256, &r.mime, &bytes)
                                .with_context(|| r.url.clone())?,
                        )
                    } else {
                        None
                    };
                    Ok::<_, anyhow::Error>((bytes, report))
                })
                .collect::<Vec<_>>()
        });
        for (r, result) in batch.iter().zip(results) {
            let (bytes, report) = result?;
            let (status, text, json) = match report {
                Some(report) => (
                    report.status.clone(),
                    report.text.clone(),
                    serde_json::to_string(&report)?,
                ),
                None => ("not_image".to_owned(), String::new(), String::new()),
            };
            tx.execute(
                "INSERT INTO assets VALUES(?,?,?,?,?,?)",
                params![r.sha256, r.mime, bytes, status, text, json],
            )?;
        }
        eprintln!(
            "Asset bytes/OCR: {}/{total} checked ({:.0?})",
            (i * (jobs * 4).max(32) + batch.len()),
            started.elapsed()
        );
    }
    for r in &manifest.assets {
        tx.execute(
            "INSERT INTO asset_urls VALUES(?,?,?)",
            params![r.url, r.status, r.sha256],
        )?;
        if r.status != 200 {
            issue(&tx, "asset_http", &r.url, &r.status.to_string())?;
        }
    }
    for (topic, page) in manifest.topics.iter().zip(articles) {
        if page.status != "ok" {
            issue(&tx, "article", &topic.response.url, &page.status)?;
        }
        let title = if page.title.is_empty() {
            topic.breadcrumb.rsplit(" → ").next().unwrap_or(&topic.slug)
        } else {
            &page.title
        };
        let raw = blob(dir, &topic.response)?;
        tx.execute(
            "INSERT INTO topics VALUES(?,?,?,?,?,?,?,?,?,?)",
            params![
                topic.slug,
                title,
                topic.breadcrumb,
                topic.response.url,
                page.body,
                compress(&raw)?,
                topic.response.sha256,
                page.status,
                topic.in_toc,
                topic.response.status,
            ],
        )?;
        let mut searchable = page.body;
        let mut seen = BTreeSet::new();
        for (i, a) in page.assets.iter().enumerate() {
            tx.execute(
                "INSERT INTO topic_assets VALUES(?,?,?,?,?)",
                params![topic.slug, (i + 1) as i64, a.url, a.label, a.kind],
            )?;
            let (id, status, text): (String,String,String) = tx.query_row(
                "SELECT id,ocr_status,ocr_text FROM assets JOIN asset_urls ON id=sha256 WHERE url=?", [&a.url],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
            if matches!(status.as_str(), "unsupported" | "truncated") {
                issue(
                    &tx,
                    &format!("ocr_{status}"),
                    &a.url,
                    "image retained; inspect original",
                )?;
            }
            if seen.insert(id) && !text.is_empty() {
                searchable.push('\n');
                searchable.push_str(&text);
            }
        }
        tx.execute(
            "INSERT INTO topic_search VALUES(?,?,?,?)",
            params![topic.slug, title, topic.breadcrumb, searchable],
        )?;
    }
    tx.commit()?;
    // Check the authored database, not just the source manifest; no WAL or sidecars are needed.
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    ensure!(
        integrity == "ok",
        "SQLite integrity check failed: {integrity}"
    );
    let count: i64 = conn.query_row("SELECT count(*) FROM issues", [], |r| r.get(0))?;
    drop(conn);
    temp.persist_noclobber(output).map_err(|e| e.error)?;
    eprintln!(
        "{}: {} articles, {} unique asset responses, {count} recorded source/format gaps",
        output.display(),
        manifest.topics.len(),
        total
    );
    Ok(())
}

fn issue(tx: &Connection, kind: &str, url: &str, detail: &str) -> Result<()> {
    tx.execute(
        "INSERT OR IGNORE INTO issues VALUES(?,?,?)",
        params![kind, url, detail],
    )?;
    Ok(())
}
