//! Cache of OS paths from drag-and-drop for getPathForFile compatibility.

use parking_lot::Mutex;
use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::OnceLock;

static DROP_PATHS: OnceLock<Mutex<VecDeque<PathBuf>>> = OnceLock::new();

fn store() -> &'static Mutex<VecDeque<PathBuf>> {
    DROP_PATHS.get_or_init(|| Mutex::new(VecDeque::with_capacity(32)))
}

pub fn push_paths(paths: Vec<PathBuf>) {
    let mut q = store().lock();
    for p in paths {
        if q.len() >= 64 {
            q.pop_front();
        }
        q.push_back(p);
    }
}

pub fn lookup(file_name: &str) -> Option<String> {
    let q = store().lock();
    q.iter()
        .rev()
        .find(|p| {
            p.file_name()
                .and_then(|n| n.to_str())
                .map(|n| n == file_name)
                .unwrap_or(false)
        })
        .map(|p| p.to_string_lossy().into_owned())
}
