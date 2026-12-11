use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::PathBuf;

fn main() {
  tauri_build::build();
  embed_dotenv();
}

/// Bake project env into the binary.
/// `.env.example` provides defaults; `.env.local` overrides (including replacing empty keys).
fn embed_dotenv() {
  let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR"));
  let project_root = manifest_dir
    .parent()
    .map(PathBuf::from)
    .unwrap_or_else(|| manifest_dir.clone());

  let mut map: BTreeMap<String, String> = BTreeMap::new();
  for name in [".env.example", ".env.local"] {
    let path = project_root.join(name);
    println!("cargo:rerun-if-changed={}", path.display());
    if !path.is_file() {
      continue;
    }
    match fs::read_to_string(&path) {
      Ok(text) => {
        for (k, v) in parse_dotenv(&text) {
          // Later files win (local over example), including non-empty over empty.
          map.insert(k, v);
        }
      }
      Err(err) => {
        println!("cargo:warning=failed to read {}: {err}", path.display());
      }
    }
  }

  let mut merged = String::from("# embedded at build time — do not edit\n");
  for (k, v) in &map {
    // Quote values that need it for round-trip via dotenvy.
    if v.is_empty() {
      merged.push_str(&format!("{k}=\n"));
    } else if v.contains(|c: char| c.is_whitespace() || "\"'#".contains(c)) {
      let escaped = v.replace('\\', "\\\\").replace('"', "\\\"");
      merged.push_str(&format!("{k}=\"{escaped}\"\n"));
    } else {
      merged.push_str(&format!("{k}={v}\n"));
    }
  }

  let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR"));
  let out_file = out_dir.join("embedded_env");
  fs::write(&out_file, merged).expect("write embedded_env");
}

fn parse_dotenv(text: &str) -> Vec<(String, String)> {
  let mut out = Vec::new();
  for raw_line in text.lines() {
    let mut line = raw_line.trim();
    if line.is_empty() || line.starts_with('#') {
      continue;
    }
    if let Some(rest) = line.strip_prefix("export ") {
      line = rest.trim();
    }
    let Some((key, value)) = line.split_once('=') else {
      continue;
    };
    let key = key.trim();
    if key.is_empty() {
      continue;
    }
    let mut value = value.trim().to_string();
    if value.len() >= 2 {
      let bytes = value.as_bytes();
      let q = bytes[0];
      if (q == b'"' || q == b'\'') && bytes[value.len() - 1] == q {
        value = value[1..value.len() - 1].to_string();
        if q == b'"' {
          value = value.replace("\\\"", "\"").replace("\\\\", "\\");
        }
      }
    }
    out.push((key.to_string(), value));
  }
  out
}
