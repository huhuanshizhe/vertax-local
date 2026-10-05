//! IPC commands exposed to the React desktop bridge (`window.vertaxDesktop`).

use crate::license::{read_pem_from_env, verify_license_code};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::AppHandle;
use url::Url;

#[cfg(windows)]
fn hide_console(cmd: &mut Command) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[derive(Debug, Serialize)]
pub struct OkResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct UrlResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct BinaryResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_type: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct LicenseResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub payload: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn env_trim(key: &str) -> String {
    std::env::var(key).unwrap_or_default().trim().to_string()
}

fn build_oauth_url(
    relay_key: &str,
    id_key: &str,
    secret_key: &str,
    id_param: &str,
    secret_param: &str,
    not_configured: &str,
) -> UrlResult {
    let relay = env_trim(relay_key);
    let id = env_trim(id_key);
    let secret = env_trim(secret_key);
    if relay.is_empty() || id.is_empty() || secret.is_empty() {
        return UrlResult {
            ok: false,
            url: None,
            error: Some(not_configured.into()),
        };
    }
    match Url::parse(&relay) {
        Ok(mut url) => {
            url.query_pairs_mut()
                .append_pair(id_param, &id)
                .append_pair(secret_param, &secret);
            UrlResult {
                ok: true,
                url: Some(url.to_string()),
                error: None,
            }
        }
        Err(e) => UrlResult {
            ok: false,
            url: None,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
pub async fn open_path(target_path: String) -> OkResult {
    match open::that(&target_path) {
        Ok(()) => OkResult {
            ok: true,
            error: None,
        },
        Err(e) => OkResult {
            ok: false,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
pub async fn show_item_in_folder(target_path: String) -> OkResult {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("explorer");
        #[cfg(windows)]
        hide_console(&mut cmd);
        let result = cmd.args(["/select,", &target_path]).spawn();
        return match result {
            Ok(_) => OkResult {
                ok: true,
                error: None,
            },
            Err(e) => OkResult {
                ok: false,
                error: Some(e.to_string()),
            },
        };
    }
    #[cfg(not(target_os = "windows"))]
    {
        let parent = PathBuf::from(&target_path)
            .parent()
            .map(|p| p.to_path_buf())
            .unwrap_or_else(|| PathBuf::from(&target_path));
        match open::that(parent) {
            Ok(()) => OkResult {
                ok: true,
                error: None,
            },
            Err(e) => OkResult {
                ok: false,
                error: Some(e.to_string()),
            },
        }
    }
}

#[tauri::command]
pub async fn open_external(url: String) -> OkResult {
    match open::that(&url) {
        Ok(()) => OkResult {
            ok: true,
            error: None,
        },
        Err(e) => OkResult {
            ok: false,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
pub async fn fetch_url_binary(source_url: String) -> BinaryResult {
    match reqwest::get(&source_url).await {
        Ok(resp) => {
            let content_type = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .map(|s| s.to_string());
            match resp.bytes().await {
                Ok(bytes) => BinaryResult {
                    ok: true,
                    data: Some(B64.encode(bytes)),
                    content_type,
                    error: None,
                },
                Err(e) => BinaryResult {
                    ok: false,
                    data: None,
                    content_type: None,
                    error: Some(e.to_string()),
                },
            }
        }
        Err(e) => BinaryResult {
            ok: false,
            data: None,
            content_type: None,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
pub async fn copy_file_to_clipboard(source_url: String, file_name: Option<String>) -> OkResult {
    let staged = match stage_file_for_clipboard(&source_url, file_name.as_deref()).await {
        Ok(p) => p,
        Err(e) => {
            return OkResult {
                ok: false,
                error: Some(e),
            }
        }
    };

    #[cfg(target_os = "windows")]
    {
        let path = staged.to_string_lossy().replace('\'', "''");
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; \
             $files = New-Object System.Collections.Specialized.StringCollection; \
             $files.Add('{path}') | Out-Null; \
             [System.Windows.Forms.Clipboard]::SetFileDropList($files);"
        );
        let mut cmd = Command::new("powershell");
        #[cfg(windows)]
        hide_console(&mut cmd);
        let status = cmd
            .args([
                "-NoProfile",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &script,
            ])
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status();
        return match status {
            Ok(s) if s.success() => OkResult {
                ok: true,
                error: None,
            },
            Ok(s) => OkResult {
                ok: false,
                error: Some(format!("CLIPBOARD_EXIT_{}", s.code().unwrap_or(-1))),
            },
            Err(e) => OkResult {
                ok: false,
                error: Some(e.to_string()),
            },
        };
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = staged;
        OkResult {
            ok: false,
            error: Some("UNSUPPORTED_PLATFORM".into()),
        }
    }
}

async fn stage_url_to_local_file(
    source_url: &str,
    file_name: Option<&str>,
    subdir: &str,
) -> Result<PathBuf, String> {
    let bytes = reqwest::get(source_url)
        .await
        .map_err(|e| e.to_string())?
        .bytes()
        .await
        .map_err(|e| e.to_string())?;

    let name = file_name
        .map(str::to_string)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            Url::parse(source_url)
                .ok()
                .and_then(|u| {
                    u.path_segments()
                        .and_then(|mut s| s.next_back())
                        .map(|s| s.to_string())
                })
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "media-file.bin".into())
        });
    let safe = name
        .chars()
        .map(|c| {
            if r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect::<String>();

    let dir = std::env::temp_dir().join(subdir);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(safe);
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(path)
}

async fn stage_file_for_clipboard(
    source_url: &str,
    file_name: Option<&str>,
) -> Result<PathBuf, String> {
    stage_url_to_local_file(source_url, file_name, "vertax-clipboard").await
}

#[tauri::command]
pub async fn get_facebook_oauth_url() -> UrlResult {
    build_oauth_url(
        "FACEBOOK_OAUTH_RELAY_URL",
        "FACEBOOK_APP_ID",
        "FACEBOOK_APP_SECRET",
        "app_id",
        "app_secret",
        "FACEBOOK_OAUTH_NOT_CONFIGURED",
    )
}

#[tauri::command]
pub async fn get_linkedin_oauth_url() -> UrlResult {
    build_oauth_url(
        "LINKEDIN_OAUTH_RELAY_URL",
        "LINKEDIN_CLIENT_ID",
        "LINKEDIN_CLIENT_SECRET",
        "client_id",
        "client_secret",
        "LINKEDIN_OAUTH_NOT_CONFIGURED",
    )
}

#[tauri::command]
pub async fn get_tiktok_oauth_url() -> UrlResult {
    build_oauth_url(
        "TIKTOK_OAUTH_RELAY_URL",
        "TIKTOK_CLIENT_ID",
        "TIKTOK_CLIENT_SECRET",
        "client_id",
        "client_secret",
        "TIKTOK_OAUTH_NOT_CONFIGURED",
    )
}

#[tauri::command]
pub async fn get_twitter_oauth_url() -> UrlResult {
    build_oauth_url(
        "TWITTER_OAUTH_RELAY_URL",
        "TWITTER_CLIENT_ID",
        "TWITTER_CLIENT_SECRET",
        "client_id",
        "client_secret",
        "TWITTER_OAUTH_NOT_CONFIGURED",
    )
}

#[tauri::command]
pub async fn get_youtube_oauth_url() -> UrlResult {
    build_oauth_url(
        "YOUTUBE_OAUTH_RELAY_URL",
        "YOUTUBE_CLIENT_ID",
        "YOUTUBE_CLIENT_SECRET",
        "client_id",
        "client_secret",
        "YOUTUBE_OAUTH_NOT_CONFIGURED",
    )
}

#[tauri::command]
pub async fn get_client_login_url() -> UrlResult {
    let relay = env_trim("NEXT_PUBLIC_CLIENT_LOGIN_RELAY_URL");
    if relay.is_empty() {
        UrlResult {
            ok: false,
            url: None,
            error: Some("CLIENT_LOGIN_RELAY_NOT_CONFIGURED".into()),
        }
    } else {
        UrlResult {
            ok: true,
            url: Some(relay),
            error: None,
        }
    }
}

#[tauri::command]
pub async fn verify_license(code: String) -> LicenseResult {
    let pem = match read_pem_from_env(
        std::env::var("LICENCE_PUBLIC_KEY").ok().as_deref(),
        "LICENCE_PUBLIC_KEY",
    ) {
        Ok(v) => v,
        Err(e) => {
            return LicenseResult {
                ok: false,
                payload: None,
                error: Some(e.to_string()),
            }
        }
    };
    let salt = env_trim("LICENCE_SALT");
    if salt.is_empty() {
        return LicenseResult {
            ok: false,
            payload: None,
            error: Some("Missing LICENCE_SALT".into()),
        };
    }
    match verify_license_code(&code, &pem, &salt) {
        Ok(payload) => LicenseResult {
            ok: true,
            payload: Some(payload),
            error: None,
        },
        Err(e) => LicenseResult {
            ok: false,
            payload: None,
            error: Some(e.to_string()),
        },
    }
}

#[tauri::command]
pub async fn get_path_for_file(file_name: String, _app: AppHandle) -> String {
    // Best-effort: look up recently dropped paths cached by the shell.
    crate::drop_paths::lookup(&file_name).unwrap_or_default()
}

#[derive(Debug, Serialize)]
pub struct StagedPathResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[tauri::command]
pub async fn stage_url_to_temp(source_url: String, file_name: Option<String>) -> StagedPathResult {
    match stage_url_to_local_file(&source_url, file_name.as_deref(), "vertax-publish").await {
        Ok(path) => StagedPathResult {
            ok: true,
            path: Some(path.to_string_lossy().to_string()),
            error: None,
        },
        Err(e) => StagedPathResult {
            ok: false,
            path: None,
            error: Some(e),
        },
    }
}

fn stage_text_to_local_file(text: &str, file_name: Option<&str>) -> Result<PathBuf, String> {
    let name = file_name
        .map(str::to_string)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "publish-content.txt".into());
    let safe = name
        .chars()
        .map(|c| {
            if r#"<>:"/\|?*"#.contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect::<String>();

    let dir = std::env::temp_dir().join("vertax-publish");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(safe);
    fs::write(&path, text.as_bytes()).map_err(|e| e.to_string())?;
    Ok(path)
}

#[tauri::command]
pub async fn stage_text_to_temp(text: String, file_name: Option<String>) -> StagedPathResult {
    match stage_text_to_local_file(&text, file_name.as_deref()) {
        Ok(path) => StagedPathResult {
            ok: true,
            path: Some(path.to_string_lossy().to_string()),
            error: None,
        },
        Err(e) => StagedPathResult {
            ok: false,
            path: None,
            error: Some(e),
        },
    }
}

#[derive(Debug, Serialize)]
pub struct PickFileResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancelled: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// 系统文件选择框，仅允许 .exe，返回绝对路径。
/// 绑定 Vertax 主窗口为 parent，避免任务栏出现可切换的独立子窗口（对齐资料库上传的模态体验）。
#[tauri::command]
pub async fn pick_exe_file(window: tauri::WebviewWindow) -> PickFileResult {
    use std::sync::atomic::{AtomicBool, Ordering};
    static PICK_EXE_BUSY: AtomicBool = AtomicBool::new(false);

    if PICK_EXE_BUSY
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return PickFileResult {
            ok: false,
            path: None,
            cancelled: None,
            error: Some("已有文件选择窗口打开，请先完成或关闭".into()),
        };
    }

    let file = rfd::AsyncFileDialog::new()
        .set_title("选择指纹浏览器 EXE")
        .add_filter("Executable", &["exe"])
        .set_parent(&window)
        .pick_file()
        .await;

    PICK_EXE_BUSY.store(false, Ordering::SeqCst);

    match file {
        Some(handle) => PickFileResult {
            ok: true,
            path: Some(handle.path().to_string_lossy().to_string()),
            cancelled: Some(false),
            error: None,
        },
        None => PickFileResult {
            ok: true,
            path: None,
            cancelled: Some(true),
            error: None,
        },
    }
}
