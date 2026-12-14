use crate::capture::{official, valid_slug};
use anyhow::{Context, Result, ensure};
use ego_tree::NodeRef;
use scraper::{Html, Node, Selector};
use std::collections::BTreeSet;
use url::Url;

#[derive(Debug)]
pub struct Asset {
    pub url: String,
    pub label: String,
    pub kind: &'static str,
}

#[derive(Default)]
pub struct Page {
    pub title: String,
    pub body: String,
    pub status: String,
    pub topic_links: BTreeSet<String>,
    pub assets: Vec<Asset>,
}

pub fn toc_link(base: &Url, bytes: &[u8]) -> Result<Url> {
    let text = std::str::from_utf8(bytes)?;
    let tree = Html::parse_document(text);
    let scripts = Selector::parse("script[src]").unwrap();
    for node in tree.select(&scripts) {
        let src = node.attr("src").unwrap();
        let url = base.join("HTML/help.html")?.join(src)?;
        if url.path().ends_with("/toc_nav.js")
            && official(&url)
            && url.path().starts_with(base.path())
        {
            return Ok(url);
        }
    }
    anyhow::bail!("TOC script not linked from official branch entry page")
}

pub fn parse(
    base: &Url,
    url: &str,
    status: u16,
    raw: &[u8],
    indexed: Option<&crate::capture::IndexedTopic>,
) -> Result<Page> {
    let page = parse_page(base, url, status, raw)?;
    if page.status == "ok" {
        return Ok(page);
    }
    if let Some(indexed) = indexed {
        let fragment = Html::parse_fragment(&indexed.content);
        let mut r = Render::new(base, url, indexed.title.clone())?;
        for child in fragment.root_element().children() {
            r.node(child);
        }
        r.page.body = r.page.body.trim().to_owned();
        if !r.page.body.is_empty() {
            r.page.status = format!("official_index_fallback:{}", page.status);
            return Ok(r.page);
        }
    }
    Ok(page)
}

fn parse_page(base: &Url, url: &str, status: u16, raw: &[u8]) -> Result<Page> {
    if status != 200 {
        return Ok(Page {
            status: format!("http_{status}"),
            ..Page::default()
        });
    }
    let text = std::str::from_utf8(raw).with_context(|| format!("expected UTF-8 at {url}"))?;
    let tree = Html::parse_document(text.trim_start_matches('\u{feff}'));
    let titles = Selector::parse("#pnlTitle, head title").unwrap();
    let title = tree
        .select(&titles)
        .map(|t| t.text().collect::<String>().trim().to_owned())
        .next_back()
        .unwrap_or_default();
    let roots = Selector::parse("#pnlTopicContentContainer").unwrap();
    let mut nodes = tree.select(&roots);
    let Some(root) = nodes.next() else {
        return Ok(Page {
            title,
            status: "no_article_container".into(),
            ..Page::default()
        });
    };
    ensure!(
        nodes.next().is_none(),
        "more than one MA article container at {url}"
    );
    let mut r = Render::new(base, url, title)?;
    for child in root.children() {
        r.node(child);
    }
    r.page.body = r.page.body.trim().to_owned();
    r.page.status = if r.page.body.is_empty() {
        "empty_source"
    } else {
        "ok"
    }
    .into();
    Ok(r.page)
}

struct Render<'a> {
    base: &'a Url,
    url: Url,
    page: Page,
    pre: usize,
    table: usize,
    lists: Vec<Option<usize>>,
}

impl<'a> Render<'a> {
    fn new(base: &'a Url, url: &str, title: String) -> Result<Self> {
        Ok(Self {
            base,
            url: Url::parse(url)?,
            page: Page {
                title,
                ..Page::default()
            },
            pre: 0,
            table: 0,
            lists: Vec::new(),
        })
    }

    fn raw(&mut self, s: &str) {
        self.page.body.push_str(s);
    }

    fn text(&mut self, text: &str) {
        if self.pre > 0 {
            self.raw(text);
            return;
        }
        let mut space = self.page.body.ends_with(char::is_whitespace) || self.page.body.is_empty();
        for c in text.chars() {
            if c.is_ascii_whitespace() || c == '\u{a0}' {
                if !space {
                    self.page.body.push(' ');
                }
                space = true;
            } else {
                if self.table > 0 {
                    match c {
                        '<' => self.raw("&lt;"),
                        '>' => self.raw("&gt;"),
                        '&' => self.raw("&amp;"),
                        _ => self.page.body.push(c),
                    }
                } else {
                    self.page.body.push(c);
                }
                space = false;
            }
        }
    }

    fn lines(&mut self, n: usize) {
        if self.pre != 0 {
            self.raw(&"\n".repeat(n));
            return;
        }
        while self.page.body.ends_with(' ') {
            self.page.body.pop();
        }
        if !self.page.body.is_empty() {
            let have = self
                .page
                .body
                .bytes()
                .rev()
                .take_while(|b| *b == b'\n')
                .count();
            self.raw(&"\n".repeat(n.saturating_sub(have)));
        }
    }

    fn media(&mut self, src: &str, label: &str, kind: &'static str) {
        let Ok(mut u) = self.url.join(src.trim()) else {
            self.text(label);
            return;
        };
        if !official(&u) {
            // Keep links to external embeds but do not follow them or execute their scripts.
            if matches!(u.scheme(), "http" | "https") {
                self.raw(&format!(" <{}> ", u.as_str()));
            }
            self.text(label);
            return;
        }
        u.set_fragment(None);
        if u.path().to_ascii_lowercase().ends_with(".pdf") {
            return;
        }
        self.page.assets.push(Asset {
            url: u.into(),
            label: label.into(),
            kind,
        });
        self.raw(&format!(" ⟦MA-ASSET:{}⟧ ", self.page.assets.len()));
    }

    fn link(&mut self, href: &str, node: NodeRef<'_, Node>) {
        let resolved = self.url.join(href.trim()).ok();
        let mut direct_asset = None;
        if let Some(u) = resolved.as_ref().filter(|u| official(u)) {
            let topics = format!("{}HTML/", self.base.path());
            if let Some(s) = u
                .path()
                .strip_prefix(&topics)
                .and_then(|p| p.strip_suffix(".html"))
                .filter(|s| valid_slug(s))
            {
                self.page.topic_links.insert(s.into());
            }
            let path = u.path().to_ascii_lowercase();
            if [
                ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".bmp", ".ico", ".tiff",
            ]
            .iter()
            .any(|ext| path.ends_with(ext))
            {
                direct_asset = Some("image");
            } else if [
                ".zip", ".xml", ".txt", ".csv", ".lua", ".mp4", ".vtt", ".webm", ".mp3",
            ]
            .iter()
            .any(|ext| path.ends_with(ext))
            {
                direct_asset = Some("attachment");
            }
        }
        let before = self.page.body.len();
        for child in node.children() {
            self.node(child);
        }
        // The linked source is preserved in raw HTML. Keep visible link names and actual referenced assets.
        if let Some(kind) = direct_asset {
            let label = self.page.body[before.min(self.page.body.len())..]
                .trim()
                .to_owned();
            self.media(href, &label, kind);
        }
    }

    fn node(&mut self, node: NodeRef<'_, Node>) {
        let el = match node.value() {
            Node::Text(text) => {
                self.text(text);
                return;
            }
            Node::Element(e) => e,
            _ => return,
        };
        let name = el.name();
        if matches!(name, "script" | "style" | "template")
            || el.classes().any(|c| c == "CHHeadingLink")
        {
            return;
        }
        match name {
            "a" => {
                if let Some(href) = el.attr("href") {
                    self.link(href, node);
                    return;
                }
            }
            "img" | "source" | "video" | "audio" | "iframe" | "track" | "embed" | "object" => {
                let label = el.attr("alt").or_else(|| el.attr("title")).unwrap_or("");
                if let Some(src) = el.attr("poster") {
                    self.media(src, label, "image");
                }
                if let Some(src) = el
                    .attr("src")
                    .or_else(|| el.attr("data-src"))
                    .or_else(|| el.attr("data"))
                    .filter(|s| !s.is_empty())
                {
                    self.media(
                        src,
                        label,
                        if name == "img"
                            || (name == "source"
                                && el.attr("type").is_some_and(|s| s.starts_with("image/")))
                        {
                            "image"
                        } else {
                            "attachment"
                        },
                    );
                }
                if let Some(sources) = el.attr("srcset").filter(|s| !s.starts_with("data:")) {
                    for item in sources.split(',') {
                        if let Some(src) = item.split_whitespace().next() {
                            self.media(src, label, "image");
                        }
                    }
                }
                if name == "img" && !label.is_empty() {
                    self.text(label);
                }
            }
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                self.lines(2);
                self.raw(&format!(
                    "{} ",
                    "#".repeat((name.as_bytes()[1] - b'0') as usize)
                ));
            }
            "br" => self.lines(1),
            "p" | "div" | "section" | "aside" | "blockquote" | "figure" | "dl" => {
                self.lines(if self.table > 0 { 1 } else { 2 })
            }
            "figcaption" | "dt" | "dd" => self.lines(1),
            "ol" | "ul" => {
                self.lines(1);
                self.lists.push(if name == "ol" {
                    Some(el.attr("start").and_then(|s| s.parse().ok()).unwrap_or(1))
                } else {
                    None
                });
            }
            "li" => {
                self.lines(1);
                self.raw(&"  ".repeat(self.lists.len().saturating_sub(1)));
                let item = if let Some(Some(i)) = self.lists.last_mut() {
                    let s = format!("{i}. ");
                    *i += 1;
                    s
                } else {
                    "- ".into()
                };
                self.raw(&item);
            }
            "pre" => {
                self.lines(2);
                self.raw("````\n");
                self.pre += 1;
            }
            "code" if self.pre == 0 && self.table == 0 => self.raw("`"),
            // Preserve spans and empty cells; pipes/flattened rows lose real source table structure.
            "table" | "thead" | "tbody" | "tfoot" | "tr" | "td" | "th" | "caption" => {
                if name == "table" {
                    self.lines(2);
                    self.table += 1;
                } else if !matches!(name, "td" | "th") {
                    self.lines(1);
                }
                self.raw(&format!("<{name}"));
                for attr in ["colspan", "rowspan", "scope"] {
                    if let Some(v) = el
                        .attr(attr)
                        .filter(|v| v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
                    {
                        self.raw(&format!(" {attr}=\"{v}\""));
                    }
                }
                self.raw(">");
            }
            _ => {}
        }
        for child in node.children() {
            self.node(child);
        }
        match name {
            "pre" => {
                self.pre -= 1;
                self.lines(1);
                self.raw("````");
                self.lines(2);
            }
            "code" if self.pre == 0 && self.table == 0 => self.raw("`"),
            "ol" | "ul" => {
                self.lists.pop();
                self.lines(1);
            }
            "p" | "div" | "section" | "aside" | "blockquote" | "figure" | "h1" | "h2" | "h3"
            | "h4" | "h5" | "h6" => self.lines(if self.table > 0 { 1 } else { 2 }),
            "table" | "thead" | "tbody" | "tfoot" | "tr" | "td" | "th" | "caption" => {
                self.raw(&format!("</{name}>"));
                if name == "table" {
                    self.table -= 1;
                    self.lines(2);
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_past_inner_div_and_keeps_tables_and_image_occurrences() -> Result<()> {
        let base = crate::capture::base_url("2.5")?;
        let p = parse(
            &base,
            base.join("HTML/test.html")?.as_str(),
            200,
            br#"
        <div id="pnlTopicContentContainer"><div>first</div><p>later &amp; warning</p>
        <table><tr><th rowspan="2">Mode</th><td>12</td></tr><tr><td></td></tr></table>
        <img src="../Storage/grid.png" alt="grid"><img src="../Storage/grid.png">
        <a href="sub.html#note">another</a><pre> a
  b</pre></div><nav>Not in the article</nav>"#,
            None,
        )?;
        assert!(p.body.contains("later & warning"));
        assert!(p.body.contains("<th rowspan=\"2\">Mode</th><td>12</td>"));
        assert!(p.body.contains("<td></td>"));
        assert!(p.body.contains(" a\n  b"));
        assert!(!p.body.contains("Not in the article"));
        assert_eq!(p.assets.len(), 2);
        assert_eq!(p.assets[0].url, p.assets[1].url);
        assert!(p.topic_links.contains("sub"));
        Ok(())
    }
}
