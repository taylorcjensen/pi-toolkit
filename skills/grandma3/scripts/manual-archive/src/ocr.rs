use anyhow::{Context, Result, ensure};
use image::ImageReader;
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::{BufRead, BufReader, Cursor, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::Mutex,
};

pub struct Engine {
    binary: PathBuf,
    cache: PathBuf,
    worker: Mutex<Option<Worker>>,
    pub identity: String,
}

struct Worker {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Report {
    pub status: String,
    pub text: String,
    width: u32,
    height: u32,
    markdown: String,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Reply {
    Success {
        width: u32,
        height: u32,
        text: String,
        markdown: String,
        truncated: bool,
    },
    Failure {
        error: String,
    },
}

impl Worker {
    fn start(binary: &Path) -> Result<Self> {
        let mut child = Command::new(binary)
            .arg("--serve")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .context("start LightOnOCR worker")?;
        let input = child.stdin.take().context("missing OCR stdin")?;
        let output = BufReader::new(child.stdout.take().context("missing OCR stdout")?);
        Ok(Self {
            child,
            input,
            output,
        })
    }

    fn recognize(&mut self, path: &Path) -> Result<Report> {
        serde_json::to_writer(&mut self.input, path)?;
        self.input.write_all(b"\n")?;
        self.input.flush()?;
        let mut line = String::new();
        ensure!(
            self.output.read_line(&mut line)? > 0,
            "LightOnOCR worker exited without a result"
        );
        match serde_json::from_str(&line).context("invalid LightOnOCR worker result")? {
            Reply::Failure { error } => anyhow::bail!("LightOnOCR: {error}"),
            Reply::Success {
                width,
                height,
                text,
                markdown,
                truncated,
            } => Ok(Report {
                status: if truncated {
                    "truncated"
                } else if text.trim().is_empty() {
                    "no_text_detected"
                } else {
                    "unverified"
                }
                .into(),
                text,
                width,
                height,
                markdown,
            }),
        }
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Engine {
    pub fn new(binary: &Path, cache: &Path) -> Result<Self> {
        let output = Command::new(binary)
            .arg("--identity")
            .output()
            .context("run lighton-ocr --identity")?;
        ensure!(
            output.status.success(),
            "LightOnOCR identity failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        let identity = format!(
            "ma-ocr-lighton-v1; {}",
            String::from_utf8(output.stdout)?.trim()
        );
        Ok(Self {
            binary: binary.into(),
            cache: cache.join(crate::sha(identity.as_bytes())),
            worker: Mutex::new(None),
            identity,
        })
    }

    pub fn recognize(&self, digest: &str, mime: &str, bytes: &[u8]) -> Result<Report> {
        let path = self.cache.join(digest);
        if path.is_file() {
            return crate::read_json(&path);
        }
        let mut reader = ImageReader::new(Cursor::new(bytes)).with_guessed_format()?;
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(12000);
        limits.max_image_height = Some(12000);
        reader.limits(limits);
        let report = match reader.decode() {
            Ok(image) if u64::from(image.width()) * u64::from(image.height()) <= 40_000_000 => {
                let mut input = tempfile::NamedTempFile::new()?;
                input.write_all(bytes)?;
                let mut worker = self
                    .worker
                    .lock()
                    .map_err(|_| anyhow::anyhow!("OCR worker lock poisoned"))?;
                if worker.is_none() {
                    *worker = Some(Worker::start(&self.binary)?);
                }
                worker.as_mut().unwrap().recognize(input.path())?
            }
            other => {
                if let Err(ref error) = other {
                    if !matches!(
                        error,
                        image::ImageError::Unsupported(_)
                            | image::ImageError::Decoding(_)
                            | image::ImageError::Limits(_)
                    ) {
                        return Err(other.unwrap_err().into());
                    }
                }
                eprintln!("Unsupported image bytes or dimensions ({mime}): {digest}");
                Report {
                    status: "unsupported".into(),
                    text: String::new(),
                    width: 0,
                    height: 0,
                    markdown: String::new(),
                }
            }
        };
        fs::create_dir_all(&self.cache)?;
        crate::write_atomic(&path, &serde_json::to_vec(&report)?)?;
        Ok(report)
    }
}
