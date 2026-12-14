use crate::{Manifest, Response, Topic, article, blob, read_json, sha, write_atomic};
use anyhow::{Context, Result, anyhow, bail, ensure};
use rayon::prelude::*;
use reqwest::{blocking::Client, header::CONTENT_TYPE, redirect::Policy};
use serde::Deserialize;
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Read,
    path::Path,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
use url::Url;

const HOST: &str = "help.malighting.com";
const MAX_RESPONSE: u64 = 64 * 1024 * 1024;

pub fn official(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some(HOST)
        && url.port_or_known_default() == Some(443)
        && url.username().is_empty()
        && url.password().is_none()
}

pub fn base_url(version: &str) -> Result<Url> {
    let parts: Vec<_> = version.split('.').collect();
    ensure!(
        parts.len() == 2
            && parts
                .iter()
                .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit())),
        "enter a manual branch, e.g. 2.5"
    );
    Ok(Url::parse(&format!("https://{HOST}/grandMA3/{version}/"))?)
}

pub fn valid_slug(s: &str) -> bool {
    !s.is_empty()
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_.-".contains(&b))
        && s != "."
        && s != ".."
}

#[derive(Deserialize)]
struct TocNode {
    #[serde(rename = "t")]
    title: String,
    #[serde(rename = "c")]
    children: Vec<TocNode>,
    vals: TocValues,
}
#[derive(Deserialize)]
struct TocValues {
    e: Option<String>,
}

fn toc_entries(bytes: &[u8]) -> Result<BTreeMap<String, String>> {
    let js = std::str::from_utf8(bytes)?;
    let (_, after) = js
        .split_once("},[{")
        .context("unrecognized MA TOC JSON wrapper")?;
    // Parse just the JSON array passed to CHTree. Do not interpret the surrounding script.
    let start = js.len() - after.len() - 2;
    let nodes: Vec<TocNode> = serde_json::Deserializer::from_str(&js[start..])
        .into_iter()
        .next()
        .context("missing TOC array")??;
    fn descend(
        nodes: Vec<TocNode>,
        parents: &str,
        out: &mut BTreeMap<String, String>,
    ) -> Result<()> {
        for node in nodes {
            let breadcrumb = if parents.is_empty() {
                node.title
            } else {
                format!("{parents} → {}", node.title)
            };
            if let Some(s) = node.vals.e {
                ensure!(valid_slug(&s), "unexpected TOC topic identifier {s:?}");
                out.entry(s).or_insert_with(|| breadcrumb.clone());
            }
            descend(node.children, &breadcrumb, out)?;
        }
        Ok(())
    }
    let mut entries = BTreeMap::new();
    descend(nodes, "", &mut entries)?;
    ensure!(
        entries.contains_key("help") && entries.len() > 100,
        "TOC does not resemble a complete MA manual"
    );
    Ok(entries)
}

#[derive(Deserialize)]
pub struct IndexedTopic {
    filename: String,
    pub title: String,
    pub content: String,
}

pub fn search_entries(bytes: &[u8]) -> Result<BTreeMap<String, IndexedTopic>> {
    let js = std::str::from_utf8(bytes)?;
    let content = js
        .split_once("helpSearch.searchIndex")
        .and_then(|(_, s)| s.trim_start().strip_prefix('='))
        .context("unrecognized MA search index")?;
    let records: Vec<IndexedTopic> = serde_json::Deserializer::from_str(content)
        .into_iter()
        .next()
        .context("missing article search inventory")??;
    let mut indexed = BTreeMap::new();
    for record in records {
        let slug = record
            .filename
            .strip_suffix(".html")
            .filter(|s| valid_slug(s))
            .with_context(|| format!("unexpected MA search index filename: {}", record.filename))?;
        ensure!(
            indexed.insert(slug.to_owned(), record).is_none(),
            "duplicate page in MA search index"
        );
    }
    ensure!(
        indexed.len() > 100,
        "search index does not resemble a complete MA manual"
    );
    Ok(indexed)
}

struct Fetcher<'a> {
    dir: &'a Path,
    client: Client,
    next_request: Mutex<Instant>,
}

impl<'a> Fetcher<'a> {
    fn new(dir: &'a Path) -> Result<Self> {
        let client = Client::builder()
            .user_agent("grandma3-manual-archive/0.1 (offline manual capture)")
            .timeout(Duration::from_secs(75))
            .connect_timeout(Duration::from_secs(15))
            .redirect(Policy::none())
            .build()?;
        Ok(Self {
            dir,
            client,
            next_request: Mutex::new(Instant::now()),
        })
    }

    fn retrieve(&self, url: &Url) -> Result<Response> {
        ensure!(
            official(url) && url.fragment().is_none(),
            "outside MA origin: {url}"
        );
        let record = self
            .dir
            .join("responses")
            .join(sha(url.as_str().as_bytes()));
        if record.is_file() {
            let r: Response = read_json(&record)?;
            ensure!(
                r.url == url.as_str(),
                "cache URL mismatch at {}",
                record.display()
            );
            blob(self.dir, &r)?;
            return Ok(r);
        }
        let mut last = None;
        for attempt in 0..4 {
            if attempt != 0 {
                thread::sleep(Duration::from_secs(1 << (attempt - 1)));
            }
            {
                let mut next = self.next_request.lock().unwrap();
                thread::sleep(next.saturating_duration_since(Instant::now()));
                *next = Instant::now() + Duration::from_millis(125);
            }
            let http = match self.client.get(url.clone()).send() {
                Ok(r) => r,
                Err(e) => {
                    last = Some(e.into());
                    continue;
                }
            };
            let status = http.status().as_u16();
            if status == 429 || status >= 500 {
                if let Some(wait) = http
                    .headers()
                    .get("retry-after")
                    .and_then(|v| v.to_str().ok())
                    .and_then(|v| v.parse::<u64>().ok())
                {
                    ensure!(
                        wait <= 120,
                        "server requests a long Retry-After for {url}; resume later"
                    );
                    let mut next = self.next_request.lock().unwrap();
                    *next = (*next).max(Instant::now() + Duration::from_secs(wait));
                }
                last = Some(anyhow!("HTTP {status}"));
                continue;
            }
            ensure!(
                matches!(status, 200 | 404 | 410),
                "unexpected HTTP {status} for {url}; not treating it as missing content"
            );
            let mime = http
                .headers()
                .get(CONTENT_TYPE)
                .and_then(|x| x.to_str().ok())
                .unwrap_or("application/octet-stream")
                .split(';')
                .next()
                .unwrap()
                .trim()
                .to_owned();
            let mut bytes = Vec::new();
            if let Err(e) = http.take(MAX_RESPONSE + 1).read_to_end(&mut bytes) {
                last = Some(e.into());
                continue;
            }
            ensure!(
                bytes.len() as u64 <= MAX_RESPONSE,
                "response exceeds safety limit: {url}"
            );
            let digest = sha(&bytes);
            let name = self.dir.join("blobs").join(&digest);
            if !name.is_file() {
                write_atomic(&name, &bytes)?;
            }
            let response = Response {
                url: url.to_string(),
                status,
                mime,
                sha256: digest,
            };
            write_atomic(&record, &serde_json::to_vec(&response)?)?;
            return Ok(response);
        }
        Err(last.unwrap_or_else(|| anyhow!("request failed"))).with_context(|| url.to_string())
    }
}

pub fn fetch(version: &str, dir: &Path, selected: &[String], jobs: usize) -> Result<()> {
    let base = base_url(version)?;
    fs::create_dir_all(dir)?;
    let config = dir.join("version");
    if config.is_file() {
        ensure!(
            fs::read_to_string(&config)? == version,
            "capture directory belongs to another version"
        );
    } else {
        write_atomic(&config, version.as_bytes())?;
    }
    ensure!(
        !dir.join("manifest.json").exists(),
        "capture already frozen; choose a new directory for a fresh fetch"
    );
    let fetcher = Fetcher::new(dir)?;
    let root = fetcher.retrieve(&base.join("HTML/help.html")?)?;
    ensure!(
        root.status == 200,
        "cannot get official branch entry page: {}",
        root.url
    );
    let root_bytes = blob(dir, &root)?;
    let toc_url = article::toc_link(&base, &root_bytes)?;
    let toc = fetcher.retrieve(&toc_url)?;
    ensure!(toc.status == 200, "MA did not return the TOC: {}", toc.url);
    let all = toc_entries(&blob(dir, &toc)?)?;
    let search = fetcher.retrieve(&base.join("_webHelpScripts/Search/custom_searchIndex.js")?)?;
    ensure!(
        search.status == 200,
        "MA did not return its article search inventory: {}",
        search.url
    );
    let indexed = search_entries(&blob(dir, &search)?)?;
    let mut pending: BTreeSet<String> = if selected.is_empty() {
        all.keys().chain(indexed.keys()).cloned().collect()
    } else {
        selected.iter().cloned().collect()
    };
    let mut pages = BTreeMap::<String, Topic>::new();
    let mut wanted_assets = BTreeSet::new();
    let pool = rayon::ThreadPoolBuilder::new().num_threads(jobs).build()?;
    eprintln!(
        "Official TOC: {} unique topics; search index: {}; fetching {} initial topics",
        all.len(),
        indexed.len(),
        pending.len()
    );
    while !pending.is_empty() {
        let next: Vec<_> = std::mem::take(&mut pending).into_iter().collect();
        for batch in next.chunks(64) {
            let results = pool.install(|| {
                batch
                    .par_iter()
                    .map(|slug| {
                        ensure!(valid_slug(slug), "invalid topic: {slug}");
                        let url = base.join(&format!("HTML/{slug}.html"))?;
                        let response = fetcher.retrieve(&url)?;
                        let page = article::parse(
                            &base,
                            &response.url,
                            response.status,
                            &blob(dir, &response)?,
                            indexed.get(slug),
                        )?;
                        Ok::<_, anyhow::Error>((response, page))
                    })
                    .collect::<Vec<_>>()
            });
            for (slug, result) in batch.iter().zip(results) {
                let (response, page) = result?;
                wanted_assets.extend(page.assets.into_iter().map(|a| a.url));
                if selected.is_empty() {
                    pending.extend(
                        page.topic_links
                            .into_iter()
                            .filter(|s| !pages.contains_key(s)),
                    );
                }
                pages.insert(
                    slug.clone(),
                    Topic {
                        slug: slug.clone(),
                        breadcrumb: all.get(slug).cloned().unwrap_or_default(),
                        in_toc: all.contains_key(slug),
                        response,
                    },
                );
            }
            eprintln!(
                "Article responses: {}; referenced assets: {}",
                pages.len(),
                wanted_assets.len()
            );
        }
        pending.retain(|s| !pages.contains_key(s));
        if pages.len() + pending.len() > 20_000 {
            bail!("unexpected article closure; refusing unbounded crawl");
        }
    }
    let asset_urls: Vec<_> = wanted_assets.into_iter().collect();
    let mut assets = Vec::new();
    for batch in asset_urls.chunks(64) {
        let results = pool.install(|| {
            batch
                .par_iter()
                .map(|u| fetcher.retrieve(&Url::parse(u)?))
                .collect::<Vec<_>>()
        });
        for result in results {
            assets.push(result?);
        }
        eprintln!("Asset responses: {}/{}", assets.len(), asset_urls.len());
    }
    let manifest = Manifest {
        format: 2,
        version: version.into(),
        complete_toc: selected.is_empty(),
        toc,
        search: Some(search),
        topics: pages.into_values().collect(),
        assets,
    };
    write_atomic(
        &dir.join("manifest.json"),
        &serde_json::to_vec_pretty(&manifest)?,
    )?;
    eprintln!("Frozen: {}", dir.display());
    Ok(())
}
