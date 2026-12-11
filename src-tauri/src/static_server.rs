//! Tiny local static file server for production SPA (BrowserRouter-compatible).

use anyhow::{anyhow, Result};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use tiny_http::{Header, Response, Server, StatusCode};

pub struct StaticServer {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl StaticServer {
    pub fn start(host: &str, port: u16, web_dist_dir: PathBuf) -> Result<Self> {
        let index_path = web_dist_dir.join("index.html");
        if !index_path.is_file() {
            return Err(anyhow!(
                "[static] missing index.html at {}",
                index_path.display()
            ));
        }

        let addr = format!("{host}:{port}");
        let server = Server::http(&addr).map_err(|e| anyhow!("[static] listen {addr}: {e}"))?;
        let stop = Arc::new(AtomicBool::new(false));
        let stop_flag = Arc::clone(&stop);
        let dist = web_dist_dir;

        let handle = thread::spawn(move || {
            while !stop_flag.load(Ordering::Relaxed) {
                match server.recv_timeout(std::time::Duration::from_millis(250)) {
                    Ok(Some(request)) => {
                        let url_path = request.url().split('?').next().unwrap_or("/");
                        let decoded = urlencoding_decode(url_path);
                        let candidate = if decoded == "/" {
                            "index.html".to_string()
                        } else {
                            decoded.trim_start_matches('/').to_string()
                        };

                        let mut file_path = dist.join(&candidate);
                        // Path traversal guard
                        if !file_path.starts_with(&dist)
                            || !file_path.exists()
                            || file_path.is_dir()
                        {
                            file_path = dist.join("index.html");
                        }

                        match fs::read(&file_path) {
                            Ok(body) => {
                                let mime = mime_for(&file_path);
                                let mut response = Response::from_data(body)
                                    .with_status_code(StatusCode(200));
                                if let Ok(h) = Header::from_bytes(
                                    b"Content-Type",
                                    mime.as_bytes(),
                                ) {
                                    response.add_header(h);
                                }
                                if let Ok(h) =
                                    Header::from_bytes(b"Cache-Control", b"no-store")
                                {
                                    response.add_header(h);
                                }
                                let _ = request.respond(response);
                            }
                            Err(err) => {
                                let _ = request.respond(
                                    Response::from_string(err.to_string())
                                        .with_status_code(StatusCode(500)),
                                );
                            }
                        }
                    }
                    Ok(None) => {}
                    Err(_) => break,
                }
            }
        });

        Ok(Self {
            stop,
            handle: Some(handle),
        })
    }

    pub fn stop(mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(handle) = self.handle.take() {
            let _ = handle.join();
        }
    }
}

fn mime_for(path: &Path) -> String {
    mime_guess::from_path(path)
        .first_or_octet_stream()
        .essence_str()
        .to_string()
}

fn urlencoding_decode(input: &str) -> String {
    // Minimal percent-decode for path segments.
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(a), Some(b)) = (from_hex(bytes[i + 1]), from_hex(bytes[i + 2])) {
                out.push((a << 4) | b);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn from_hex(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}
