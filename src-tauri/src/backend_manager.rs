//! Local backend process supervisor (Redis / Nest API / queue worker).
//! Production UI is served by Nest ServeStatic.

use crate::app_env;
use anyhow::{anyhow, bail, Context, Result};
use chrono::Local;
use parking_lot::Mutex;
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::time::sleep;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Hide console flash for helper tools (taskkill / tasklist / redis-cli / …).
/// Electron equivalent: `windowsHide: true`.
#[cfg(windows)]
fn hide_console_std(cmd: &mut std::process::Command) {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console_std(_cmd: &mut std::process::Command) {}

#[cfg(windows)]
fn hide_console_tokio(cmd: &mut Command) {
    cmd.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
fn hide_console_tokio(_cmd: &mut Command) {}

fn env_nonempty(keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Ok(v) = std::env::var(key) {
            let t = v.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }
    None
}

fn env_flag_true(keys: &[&str]) -> bool {
    for key in keys {
        if let Ok(v) = std::env::var(key) {
            let t = v.trim().to_ascii_lowercase();
            if matches!(t.as_str(), "true" | "1" | "yes" | "on") {
                return true;
            }
        }
    }
    false
}

/// Phases reported while `BackendManager::start_all` runs (for splash progress).
#[derive(Debug, Clone, Copy)]
pub enum BackendStartPhase {
    Redis,
    RedisDone,
    ApiSpawn,
    ApiSpawned,
    /// `fraction` is 0..1 while waiting for `/health`.
    ApiHealth { fraction: f32 },
    ApiReady,
    WorkerBackground,
}

#[cfg(windows)]
mod win_proc {
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const STILL_ACTIVE: u32 = 259;

    #[link(name = "kernel32")]
    extern "system" {
        fn OpenProcess(
            desired_access: u32,
            inherit_handle: i32,
            process_id: u32,
        ) -> *mut std::ffi::c_void;
        fn GetExitCodeProcess(handle: *mut std::ffi::c_void, exit_code: *mut u32) -> i32;
        fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
    }

    pub fn is_alive(pid: u32) -> bool {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return false;
            }
            let mut code: u32 = 0;
            let ok = GetExitCodeProcess(handle, &mut code);
            CloseHandle(handle);
            ok != 0 && code == STILL_ACTIVE
        }
    }
}

/// Progress event emitted while stopping services asynchronously.
#[derive(Debug, Clone)]
pub struct StopProgress {
    pub service: String,
    pub label: String,
    /// `"stopping"` | `"stopped"`
    pub phase: String,
}

const SERVICE_NAMES: &[&str] = &["redis", "main", "queueWorker"];

const BACKEND_SERVICES: &[&str] = &["main", "queueWorker"];

/// Supervises portable Redis, Nest API (+ SPA in prod), and one queue worker.
pub struct BackendManager {
    pub root_dir: PathBuf,
    pub is_dev: bool,
    pub resources_path: PathBuf,
    pub backend_port: u16,
    pub backend_url: String,
    pub redis_port: u16,
    pub backend_ready_timeout_ms: u64,
    pub processes: Mutex<HashMap<String, Option<Child>>>,
    pub is_stopping: AtomicBool,
    backend_services: Vec<&'static str>,
    services: Vec<&'static str>,
    crash_restart_enabled: AtomicBool,
    expected_exits: Mutex<HashSet<String>>,
    pub on_startup_log: Option<Arc<dyn Fn(String) + Send + Sync>>,
    service_log_buffers: Mutex<HashMap<String, Vec<String>>>,
}

impl BackendManager {
    pub fn new(
        root_dir: impl Into<PathBuf>,
        is_dev: bool,
        resources_path: impl Into<PathBuf>,
        on_startup_log: Option<Arc<dyn Fn(String) + Send + Sync>>,
    ) -> Self {
        let root_dir = root_dir.into();
        let resources_path = resources_path.into();

        let backend_port: u16 = env_nonempty(&["BACKEND_PORT"])
            .and_then(|v| v.parse().ok())
            .unwrap_or(18900);

        let backend_url = env_nonempty(&["BACKEND_URL"])
            .unwrap_or_else(|| format!("http://127.0.0.1:{backend_port}"));

        let backend_ready_timeout_ms: u64 = env_nonempty(&["BACKEND_READY_TIMEOUT_MS"])
            .and_then(|v| v.parse().ok())
            .unwrap_or(180_000);

        let mut processes = HashMap::new();
        for name in SERVICE_NAMES {
            processes.insert((*name).to_string(), None);
        }

        Self {
            root_dir,
            is_dev,
            resources_path,
            backend_port,
            backend_url,
            redis_port: 6380,
            backend_ready_timeout_ms,
            processes: Mutex::new(processes),
            is_stopping: AtomicBool::new(false),
            backend_services: BACKEND_SERVICES.to_vec(),
            services: SERVICE_NAMES.to_vec(),
            crash_restart_enabled: AtomicBool::new(true),
            expected_exits: Mutex::new(HashSet::new()),
            on_startup_log,
            service_log_buffers: Mutex::new(HashMap::new()),
        }
    }

    fn env_disabled(name: &str) -> bool {
        matches!(std::env::var(name).as_deref(), Ok("true"))
    }

    pub fn get_data_dir(&self) -> PathBuf {
        if self.is_dev {
            return self.root_dir.clone();
        }
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .unwrap_or_else(|| self.root_dir.clone())
    }

    pub fn get_portable_dir(&self) -> PathBuf {
        if self.is_dev {
            return self.root_dir.join("portable");
        }
        let from_resources = self.resources_path.join("portable");
        if from_resources.is_dir() {
            return from_resources;
        }
        self.get_data_dir().join("portable")
    }




    pub fn get_app_root(&self) -> PathBuf {
        if self.is_dev {
            self.root_dir.clone()
        } else if !self.resources_path.as_os_str().is_empty() {
            self.resources_path.clone()
        } else {
            self.root_dir.clone()
        }
    }

    fn get_portable_redis_dir(&self) -> PathBuf {
        self.get_portable_dir().join("redis")
    }

    pub fn get_supervisor_log_path(&self) -> PathBuf {
        let today = Local::now().format("%Y-%m-%d").to_string();
        self.get_data_dir()
            .join("logs")
            .join("startup")
            .join(today)
            .join("supervisor.log")
    }

    pub fn get_backend_log_dir_for_today(&self) -> PathBuf {
        let today = Local::now().format("%Y-%m-%d").to_string();
        self.get_data_dir().join("logs").join("backend").join(today)
    }

    fn get_pid_file_path(&self, name: &str) -> PathBuf {
        self.get_data_dir().join(format!("{name}.pid"))
    }

    fn save_pid(&self, name: &str, pid: u32) {
        let pid_file = self.get_pid_file_path(name);
        match fs::write(&pid_file, pid.to_string()) {
            Ok(()) => {
                println!("[{name}] PID saved to {}: {pid}", pid_file.display());
            }
            Err(err) => {
                eprintln!("[{name}] failed to save PID: {err}");
            }
        }
    }

    fn read_pid(&self, name: &str) -> Option<u32> {
        let pid_file = self.get_pid_file_path(name);
        let content = fs::read_to_string(pid_file).ok()?;
        content.trim().parse().ok()
    }

    fn remove_pid_file(&self, name: &str) {
        let pid_file = self.get_pid_file_path(name);
        if pid_file.exists() {
            let _ = fs::remove_file(&pid_file);
            println!("[{name}] PID file removed");
        }
    }

    fn format_log_timestamp() -> String {
        Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
    }

    fn write_stamped_lines(path: &Path, text: &str) {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) else {
            return;
        };
        for line in text.split('\n') {
            let line = line.trim_end_matches('\r');
            if line.trim().is_empty() {
                continue;
            }
            let _ = writeln!(file, "{} | {line}", Self::format_log_timestamp());
        }
    }

    fn write_supervisor_log(&self, line: &str) {
        let normalized = line.trim_end_matches(['\r', '\n']);
        if normalized.trim().is_empty() {
            return;
        }

        Self::write_stamped_lines(&self.get_supervisor_log_path(), normalized);

        if let Some(cb) = &self.on_startup_log {
            cb(normalized.to_string());
        }
    }

    fn write_service_file_log(&self, name: &str, line: &str) {
        // Runtime process logs (not just startup capture):
        // - redis.log
        // - main.log (Nest API stdout/stderr)
        // - worker.log (BullMQ worker stdout/stderr)
        let file_name = match name {
            "redis" => "redis.log",
            "main" => "main.log",
            "queueWorker" => "worker.log",
            other => {
                let path = self
                    .get_backend_log_dir_for_today()
                    .join(format!("{other}.log"));
                Self::write_stamped_lines(&path, line);
                return;
            }
        };
        let path = self.get_backend_log_dir_for_today().join(file_name);
        Self::write_stamped_lines(&path, line);
    }

    fn write_startup_capture(&self, name: &str, text: &str) {
        if !self.backend_services.iter().any(|s| *s == name) {
            return;
        }
        let file_name = if name == "main" {
            "main-startup.log".to_string()
        } else {
            format!("{name}-startup.log")
        };
        let path = self.get_backend_log_dir_for_today().join(file_name);
        Self::write_stamped_lines(&path, text);
    }

    fn append_service_log_buffer(&self, name: &str, text: &str) {
        let mut buffers = self.service_log_buffers.lock();
        let entry = buffers.entry(name.to_string()).or_default();
        for chunk in text.split('\n') {
            let chunk = chunk.trim_end_matches('\r');
            if chunk.trim().is_empty() {
                continue;
            }
            entry.push(chunk.to_string());
        }
        if entry.len() > 200 {
            let drain = entry.len() - 200;
            entry.drain(0..drain);
        }
    }

    fn read_log_tail(file_path: &Path, max_lines: usize) -> Vec<String> {
        match fs::read_to_string(file_path) {
            Ok(content) => content
                .lines()
                .filter(|l| !l.trim().is_empty())
                .rev()
                .take(max_lines)
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .map(|s| s.to_string())
                .collect(),
            Err(err) => vec![format!("(读取失败: {err})")],
        }
    }

    fn should_suppress_log(&self, _name: &str, _text: &str) -> bool {
        false
    }

    fn decode_log_text(_name: &str, data: &[u8]) -> String {
        String::from_utf8_lossy(data).into_owned()
    }

    fn resolve_windows_executable(command_path: &Path) -> PathBuf {
        #[cfg(not(windows))]
        {
            return command_path.to_path_buf();
        }
        #[cfg(windows)]
        {
            let as_str = command_path.to_string_lossy().to_lowercase();
            if as_str.ends_with(".exe") || as_str.ends_with(".bat") || as_str.ends_with(".cmd") {
                return command_path.to_path_buf();
            }
            let with_exe = command_path.with_extension("exe");
            if with_exe.exists() {
                with_exe
            } else {
                command_path.to_path_buf()
            }
        }
    }

    fn requires_shell(command: &Path) -> bool {
        #[cfg(not(windows))]
        {
            let _ = command;
            return false;
        }
        #[cfg(windows)]
        {
            let normalized = command.to_string_lossy().to_lowercase();
            normalized.ends_with(".bat") || normalized.ends_with(".cmd")
        }
    }

    fn apply_windows_hide(cmd: &mut Command) {
        hide_console_tokio(cmd);
    }

    fn build_command(
        command: &Path,
        args: &[String],
        cwd: &Path,
        extra_env: &HashMap<String, String>,
    ) -> Command {
        let mut cmd = if Self::requires_shell(command) {
            let mut c = Command::new("cmd");
            let mut full_args = vec!["/C".to_string(), command.to_string_lossy().to_string()];
            full_args.extend(args.iter().cloned());
            c.args(full_args);
            c
        } else {
            let mut c = Command::new(command);
            c.args(args);
            c
        };

        cmd.current_dir(cwd);
        cmd.stdout(Stdio::piped());
        cmd.stderr(Stdio::piped());
        cmd.kill_on_drop(false);
        Self::apply_windows_hide(&mut cmd);

        for (k, v) in extra_env {
            cmd.env(k, v);
        }

        cmd
    }



    fn attach_logger(self: &Arc<Self>, name: &str, child: &mut Child) {
        if let Some(stdout) = child.stdout.take() {
            let mgr = Arc::clone(self);
            let name = name.to_string();
            tokio::spawn(async move {
                let mut reader = BufReader::new(stdout);
                let mut buf = Vec::new();
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let text = Self::decode_log_text(&name, &buf);
                            mgr.handle_child_output(&name, &text, false);
                        }
                        Err(_) => break,
                    }
                }
            });
        }

        if let Some(stderr) = child.stderr.take() {
            let mgr = Arc::clone(self);
            let name = name.to_string();
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr);
                let mut buf = Vec::new();
                loop {
                    buf.clear();
                    match reader.read_until(b'\n', &mut buf).await {
                        Ok(0) => break,
                        Ok(_) => {
                            let text = Self::decode_log_text(&name, &buf);
                            mgr.handle_child_output(&name, &text, true);
                        }
                        Err(_) => break,
                    }
                }
            });
        }
    }

    /// Must be called **after** the child is stored in `processes`.
    fn spawn_exit_watcher(self: &Arc<Self>, name: &str, watched_pid: Option<u32>) {
        let mgr = Arc::clone(self);
        let name = name.to_string();
        tokio::spawn(async move {
            let exit_code = loop {
                sleep(Duration::from_millis(500)).await;
                let mut guard = mgr.processes.lock();
                let Some(slot) = guard.get_mut(&name) else {
                    return;
                };
                let Some(child) = slot.as_mut() else {
                    return;
                };
                if watched_pid.is_some() && child.id() != watched_pid {
                    return;
                }
                match child.try_wait() {
                    Ok(Some(status)) => {
                        *slot = None;
                        break status.code();
                    }
                    Ok(None) => continue,
                    Err(_) => {
                        *slot = None;
                        break None;
                    }
                }
            };

            let expected = {
                let stopping = mgr.is_stopping.load(Ordering::SeqCst);
                let mut exits = mgr.expected_exits.lock();
                let expected = stopping || exits.contains(&name);
                exits.remove(&name);
                expected
            };

            if expected {
                let line = format!("[{name}] stopped");
                println!("{line}");
                mgr.write_service_file_log(&name, "stopped");
                mgr.write_supervisor_log(&line);
            } else {
                let line = format!("[{name}] exited with code: {exit_code:?}");
                eprintln!("{line}");
                mgr.write_service_file_log(&name, &format!("exited with code: {exit_code:?}"));
                mgr.write_supervisor_log(&line);
                mgr.handle_crash(&name, exit_code);
            }
        });
    }

    fn handle_child_output(&self, name: &str, text: &str, is_stderr: bool) {
        if self.backend_services.iter().any(|s| *s == name) {
            self.append_service_log_buffer(name, text);
            self.write_startup_capture(name, text);
        }

        if self.should_suppress_log(name, text) {
            let line = format!("[{name}] {}", text.trim_end());
            self.write_service_file_log(name, text.trim_end());
            self.write_supervisor_log(&line);
            return;
        }

        if is_stderr {
            let line = format!("[{name}] ERROR: {text}");
            eprint!("{line}");
            self.write_service_file_log(name, &format!("ERROR: {}", text.trim_end()));
            self.write_supervisor_log(&line);
        } else {
            let line = format!("[{name}] {text}");
            print!("{line}");
            self.write_service_file_log(name, text.trim_end());
            self.write_supervisor_log(&line);
        }
    }

    fn handle_crash(self: &Arc<Self>, name: &str, code: Option<i32>) {
        if !self.crash_restart_enabled.load(Ordering::SeqCst)
            || self.is_stopping.load(Ordering::SeqCst)
            || self.expected_exits.lock().contains(name)
        {
            return;
        }

        if code.unwrap_or(0) != 0 {
            let line = format!("[{name}] crashed, scheduling restart");
            eprintln!("{line}");
            self.write_supervisor_log(&line);
            let mgr = Arc::clone(self);
            let name = name.to_string();
            tokio::spawn(async move {
                sleep(Duration::from_secs(3)).await;
                mgr.restart(&name);
            });
        }
    }

    fn restart(&self, service: &str) {
        self.stop(service);
        eprintln!("[{service}] restart is not implemented yet");
    }

    fn is_process_alive(&self, pid: u32) -> bool {
        #[cfg(windows)]
        {
            win_proc::is_alive(pid)
        }
        #[cfg(not(windows))]
        {
            // Signal 0 existence check
            unsafe { libc_kill_exists(pid) }
        }
    }

    fn kill_process_by_pid(&self, pid: u32, label: &str) {
        #[cfg(windows)]
        {
            let mut cmd = std::process::Command::new("taskkill");
            hide_console_std(&mut cmd);
            let _ = cmd
                .args(["/F", "/PID", &pid.to_string()])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
            println!("[{label}] killed process {pid}");
        }
        #[cfg(not(windows))]
        {
            let _ = label;
            let _ = std::process::Command::new("kill")
                .args(["-TERM", &pid.to_string()])
                .status();
        }
    }

    fn kill_process_on_port(&self, port: u16, label: &str) {
        #[cfg(not(windows))]
        {
            let _ = (port, label);
            return;
        }
        #[cfg(windows)]
        {
            let mut cmd = std::process::Command::new("netstat");
            hide_console_std(&mut cmd);
            let output = cmd.args(["-ano"]).stdout(Stdio::piped()).stderr(Stdio::null()).output();
            let Ok(out) = output else { return };
            let text = String::from_utf8_lossy(&out.stdout);
            let port_token = format!(":{port}");
            for line in text.lines() {
                if !line.contains("LISTENING") || !line.contains(&port_token) {
                    continue;
                }
                // Prefer exact LISTENING column match to avoid substring port collisions.
                let has_port = line.split_whitespace().any(|col| {
                    col == &format!("0.0.0.0{port_token}")
                        || col == &format!("127.0.0.1{port_token}")
                        || col == &format!("[::]{port_token}")
                        || col == &format!("[::1]{port_token}")
                        || col.ends_with(&port_token)
                });
                if !has_port {
                    continue;
                }
                let parts: Vec<_> = line.split_whitespace().collect();
                if let Some(pid_str) = parts.last() {
                    if let Ok(pid) = pid_str.parse::<u32>() {
                        if pid > 0 {
                            println!(
                                "[{label}] killing residual process on port {port}: PID {pid}"
                            );
                            self.kill_process_by_pid(pid, label);
                        }
                    }
                }
            }
        }
    }

    fn stop_redis_gracefully(&self) -> bool {
        #[cfg(not(windows))]
        {
            return false;
        }
        #[cfg(windows)]
        {
            let redis_cli = self.get_portable_redis_dir().join("redis-cli.exe");
            if !redis_cli.exists() {
                return false;
            }
            let mut cmd = std::process::Command::new(&redis_cli);
            hide_console_std(&mut cmd);
            let status = cmd
                .args(["-p", &self.redis_port.to_string(), "shutdown", "nosave"])
                .current_dir(self.get_portable_redis_dir())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
            matches!(status, Ok(s) if s.success())
        }
    }

    fn wait_for_pid_exit(&self, pid: u32, timeout_ms: u64) -> bool {
        let deadline = Instant::now() + Duration::from_millis(timeout_ms);
        while Instant::now() < deadline {
            if !self.is_process_alive(pid) {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        !self.is_process_alive(pid)
    }

    fn stop_child_process(&self, child: &mut Child, label: &str) {
        let pid = child.id();
        if let Err(err) = child.start_kill() {
            eprintln!("[{label}] graceful shutdown failed: {err}");
        }

        #[cfg(windows)]
        if let Some(pid) = pid {
            let mut cmd = std::process::Command::new("taskkill");
            hide_console_std(&mut cmd);
            let _ = cmd
                .args(["/PID", &pid.to_string(), "/T", "/F"])
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
        #[cfg(not(windows))]
        {
            let _ = pid;
        }
    }


    pub fn stop(&self, service: &str) {
        let mut child_opt = {
            let mut guard = self.processes.lock();
            guard.get_mut(service).and_then(|slot| slot.take())
        };

        let Some(ref mut child) = child_opt else {
            return;
        };

        if let Some(pid) = child.id() {
            println!("[backend] stopping {service} {pid}");
        } else {
            println!("[backend] stopping {service}");
        }
        self.expected_exits.lock().insert(service.to_string());

        let mut stopped_gracefully = false;
        if service == "redis" {
            stopped_gracefully = self.stop_redis_gracefully();
        }

        let pid = child.id();
        if stopped_gracefully {
            if let Some(pid) = pid {
                if self.wait_for_pid_exit(pid, 5000) {
                    // graceful stop finished
                } else {
                    self.stop_child_process(child, service);
                }
            }
        } else {
            self.stop_child_process(child, service);
        }

        #[cfg(windows)]
        {
            match service {
                "main" => self.kill_process_on_port(self.backend_port, "backend"),
                "redis" => self.kill_process_on_port(self.redis_port, "redis"),
                _ => {}
            }
        }

        if self.get_pid_file_path(service).exists() {
            self.remove_pid_file(service);
        }
    }

    #[allow(dead_code)]
    pub fn stop_all(&self) {
        self.is_stopping.store(true, Ordering::SeqCst);
        self.crash_restart_enabled.store(false, Ordering::SeqCst);

        for key in &self.services {
            self.stop(key);

            if let Some(saved_pid) = self.read_pid(key) {
                if self.is_process_alive(saved_pid) {
                    self.kill_process_by_pid(saved_pid, key);
                }
            }

            if self.get_pid_file_path(key).exists() {
                self.remove_pid_file(key);
            }
        }
    }

    pub async fn stop_all_async<F>(&self, on_progress: Option<F>)
    where
        F: Fn(StopProgress) + Send + Sync,
    {
        if self.is_stopping.load(Ordering::SeqCst) {
            return;
        }

        self.is_stopping.store(true, Ordering::SeqCst);
        self.crash_restart_enabled.store(false, Ordering::SeqCst);

        let labels: HashMap<&str, &str> = [
            ("redis", "缓存服务"),
            ("main", "智能引擎"),
            ("queueWorker", "后台任务"),
        ]
        .into_iter()
        .collect();

        for key in &self.services {
            let label = labels.get(key).copied().unwrap_or(key).to_string();
            if let Some(ref cb) = on_progress {
                cb(StopProgress {
                    service: (*key).to_string(),
                    label: label.clone(),
                    phase: "stopping".into(),
                });
            }

            self.stop(key);

            if let Some(saved_pid) = self.read_pid(key) {
                if self.is_process_alive(saved_pid) {
                    self.kill_process_by_pid(saved_pid, key);
                }
            }

            if self.get_pid_file_path(key).exists() {
                self.remove_pid_file(key);
            }

            if let Some(ref cb) = on_progress {
                cb(StopProgress {
                    service: (*key).to_string(),
                    label,
                    phase: "stopped".into(),
                });
            }

            // Yield so UI progress can paint between stops.
            sleep(Duration::from_millis(0)).await;
        }
    }


    pub async fn wait_for_url(&self, url: &str, label: &str, timeout_ms: u64) -> Result<()> {
        self.wait_for_url_with_tick(url, label, timeout_ms, None).await
    }

    pub async fn wait_for_url_with_tick(
        &self,
        url: &str,
        label: &str,
        timeout_ms: u64,
        mut on_tick: Option<&mut (dyn FnMut(f32) + Send)>,
    ) -> Result<()> {
        let started_at = Instant::now();
        let timeout = Duration::from_millis(timeout_ms);
        let mut last_status: Option<u16> = None;
        let mut last_error: Option<String> = None;
        let mut last_progress_at = Instant::now()
            .checked_sub(Duration::from_secs(5))
            .unwrap_or_else(Instant::now);

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        while started_at.elapsed() < timeout {
            let elapsed_sec = started_at.elapsed().as_secs();
            let fraction =
                (started_at.elapsed().as_secs_f32() / (timeout_ms as f32 / 1000.0)).clamp(0.0, 0.95);
            if let Some(cb) = on_tick.as_mut() {
                cb(fraction);
            }

            match client.get(url).send().await {
                Ok(resp) if resp.status().is_success() => return Ok(()),
                Ok(resp) => {
                    last_status = Some(resp.status().as_u16());
                    last_error = None;
                }
                Err(err) => {
                    last_error = Some(err.to_string());
                    last_status = None;
                }
            }

            if last_progress_at.elapsed() >= Duration::from_secs(5) {
                last_progress_at = Instant::now();
                let detail = if let Some(status) = last_status {
                    format!("最近 HTTP 状态: {status}")
                } else if let Some(ref err) = last_error {
                    format!("最近连接错误: {err}")
                } else {
                    "等待响应中".to_string()
                };
                self.write_supervisor_log(&format!(
                    "[startup] 仍在等待 {label} ({elapsed_sec}s / {}s)，{detail}",
                    timeout_ms / 1000
                ));
            }

            sleep(Duration::from_secs(1)).await;
        }

        let diagnostics = self.build_startup_diagnostics(
            label,
            url,
            timeout_ms,
            last_status,
            last_error.as_deref(),
        );
        for line in &diagnostics {
            self.write_supervisor_log(line);
        }
        bail!(
            "{label} did not become ready within {timeout_ms}ms\n\n{}",
            diagnostics.join("\n")
        );
    }

    fn build_startup_diagnostics(
        &self,
        label: &str,
        url: &str,
        timeout_ms: u64,
        last_status: Option<u16>,
        last_error: Option<&str>,
    ) -> Vec<String> {
        let mut lines = vec![
            format!("[diag] {label} 启动诊断"),
            format!("[diag] url={url}"),
            format!("[diag] timeout={timeout_ms}ms"),
        ];
        if let Some(status) = last_status {
            lines.push(format!("[diag] last_http_status={status}"));
        }
        if let Some(err) = last_error {
            lines.push(format!("[diag] last_fetch_error={err}"));
        }

        let main_pid = {
            let guard = self.processes.lock();
            guard
                .get("main")
                .and_then(|c| c.as_ref())
                .and_then(|c| c.id())
        };
        if let Some(pid) = main_pid {
            lines.push(format!(
                "[diag] main pid={pid} alive={}",
                self.is_process_alive(pid)
            ));
        } else {
            lines.push("[diag] main process is not running".into());
        }

        let main_buffer = {
            let buffers = self.service_log_buffers.lock();
            buffers.get("main").cloned().unwrap_or_default()
        };
        if main_buffer.is_empty() {
            lines.push("[diag] main recent stdout/stderr: (empty)".into());
        } else {
            lines.push("[diag] main recent stdout/stderr:".into());
            for line in main_buffer.iter().rev().take(40).collect::<Vec<_>>().into_iter().rev() {
                lines.push(format!("  {line}"));
            }
        }

        let backend_log_dir = self.get_backend_log_dir_for_today();
        lines.push(format!(
            "[diag] backend log dir: {}",
            backend_log_dir.display()
        ));

        for file_name in ["main-startup.log", "main.log", "error.log", "db.log"] {
            let file_path = backend_log_dir.join(file_name);
            if !file_path.exists() {
                continue;
            }
            lines.push(format!("[diag] tail {file_name}:"));
            for line in Self::read_log_tail(&file_path, 25) {
                lines.push(format!("  {line}"));
            }
        }

        let supervisor_log = self.get_supervisor_log_path();
        if supervisor_log.exists() {
            lines.push("[diag] tail supervisor.log:".into());
            for line in Self::read_log_tail(&supervisor_log, 25) {
                lines.push(format!("  {line}"));
            }
        }

        lines.push(
            "[diag] 可手动运行 start-service-node.bat（或 node node-service\\dist\\main.js）复现 Nest 后端报错"
                .into(),
        );
        lines
    }

    async fn spawn_named(
        self: &Arc<Self>,
        name: &str,
        command: PathBuf,
        args: Vec<String>,
        cwd: PathBuf,
        extra_env: HashMap<String, String>,
    ) -> Result<()> {
        let mut cmd = Self::build_command(&command, &args, &cwd, &extra_env);
        let mut child = cmd
            .spawn()
            .with_context(|| format!("failed to spawn {name}: {}", command.display()))?;

        let pid = child.id();
        if let Some(pid) = pid {
            self.save_pid(name, pid);
        }

        self.attach_logger(name, &mut child);

        {
            let mut guard = self.processes.lock();
            guard.insert(name.to_string(), Some(child));
        }
        self.spawn_exit_watcher(name, pid);
        Ok(())
    }

    /// Start backend: Redis → Nest `dist/main.js` → wait /health → queue worker.
    /// Business DB is SQLite under VERTAX_DATA_DIR.
    pub async fn start_all(
        self: &Arc<Self>,
        mut on_phase: Option<&mut (dyn FnMut(BackendStartPhase) + Send)>,
    ) -> Result<()> {
        let emit = |phase: BackendStartPhase,
                    on_phase: &mut Option<&mut (dyn FnMut(BackendStartPhase) + Send)>| {
            if let Some(cb) = on_phase.as_mut() {
                cb(phase);
            }
        };

        let redis_portable_dir = self.get_portable_redis_dir();
        let node_service_dir = self.get_node_service_dir();
        let node_bin = self.get_node_path();

        println!("[backend] starting... {}", self.root_dir.display());
        self.write_supervisor_log("=== backend startup (nest + queue worker) ===");
        println!("[backend] node path: {}", node_bin.display());
        println!(
            "[backend] redis portable dir: {}",
            redis_portable_dir.display()
        );
        println!(
            "[backend] node-service dir: {}",
            node_service_dir.display()
        );

        if !Self::env_disabled("DESKTOP_DISABLE_REDIS") {
            emit(BackendStartPhase::Redis, &mut on_phase);
            let redis_server = redis_portable_dir.join("redis-server.exe");
            self.spawn_named(
                "redis",
                redis_server,
                vec!["redis.conf".into()],
                redis_portable_dir.clone(),
                HashMap::new(),
            )
            .await?;
            emit(BackendStartPhase::RedisDone, &mut on_phase);
        } else {
            emit(BackendStartPhase::RedisDone, &mut on_phase);
        }

        let mut node_env = self.node_child_env();
        if let Some(data_dir) = node_env.get("VERTAX_DATA_DIR") {
            println!("[backend] VERTAX_DATA_DIR={data_dir} (sqlite={data_dir}/vertax.db)");
        }

        // Nest API (prod also ServeStatic SPA on APP_PORT).
        let disable_node = env_flag_true(&["DESKTOP_DISABLE_BACKEND"]);
        if !disable_node {
            emit(BackendStartPhase::ApiSpawn, &mut on_phase);
            let main_js = node_service_dir.join("dist").join("main.js");
            if !main_js.is_file() {
                anyhow::bail!(
                    "node-service dist missing: {} (run npm --prefix node-service run build)",
                    main_js.display()
                );
            }
            if !self.is_dev {
                node_env.insert("NODE_ENV".into(), "production".into());
                node_env.insert("PORT".into(), app_env::app_port().to_string());
                node_env.insert("BACKEND_PORT".into(), app_env::app_port().to_string());
            } else {
                node_env
                    .entry("PORT".into())
                    .or_insert_with(|| self.backend_port.to_string());
                node_env
                    .entry("BACKEND_PORT".into())
                    .or_insert_with(|| self.backend_port.to_string());
            }
            self.spawn_named(
                "main",
                node_bin.clone(),
                vec![main_js.to_string_lossy().into_owned()],
                node_service_dir.clone(),
                node_env.clone(),
            )
            .await?;
            emit(BackendStartPhase::ApiSpawned, &mut on_phase);

            let health_base = if self.is_dev {
                self.backend_url.clone()
            } else {
                format!("http://127.0.0.1:{}", app_env::app_port())
            };
            let health_url = format!("{}/health", health_base.trim_end_matches('/'));
            let mut tick = |fraction: f32| {
                emit(
                    BackendStartPhase::ApiHealth { fraction },
                    &mut on_phase,
                );
            };
            self.wait_for_url_with_tick(
                &health_url,
                "backend",
                self.backend_ready_timeout_ms,
                Some(&mut tick),
            )
            .await?;
            emit(BackendStartPhase::ApiReady, &mut on_phase);
        } else {
            emit(BackendStartPhase::ApiReady, &mut on_phase);
        }

        // Single queue worker.
        let disable_worker = env_flag_true(&["DESKTOP_DISABLE_WORKER"]);
        if !disable_worker {
            emit(BackendStartPhase::WorkerBackground, &mut on_phase);
            let this = Arc::clone(self);
            let node_bin = node_bin.clone();
            let node_service_dir = node_service_dir.clone();
            let node_env = node_env.clone();
            tokio::spawn(async move {
                if let Err(e) = this
                    .start_queue_worker(node_bin, node_service_dir, node_env)
                    .await
                {
                    eprintln!("[backend] queue worker failed: {e:#}");
                    this.write_supervisor_log(&format!("queue worker failed: {e:#}"));
                }
            });
        }

        println!("[backend] core services started (queue worker spawning in background)");
        Ok(())
    }

    fn get_node_service_dir(&self) -> PathBuf {
        let candidates = [
            self.root_dir.join("node-service"),
            self.resources_path.join("app").join("node-service"),
            self.resources_path.join("node-service"),
        ];
        for c in candidates {
            if c.join("package.json").is_file() || c.join("dist").join("main.js").is_file() {
                return c;
            }
        }
        self.root_dir.join("node-service")
    }

    /// Portable Node: `NODE_EXECUTABLE`/`NODE_BINARY` → portable\node\node.exe → PATH `node`.
    fn get_node_path(&self) -> PathBuf {
        for key in ["NODE_EXECUTABLE", "NODE_BINARY"] {
            if let Ok(configured) = std::env::var(key) {
                let trimmed = configured.trim();
                if !trimmed.is_empty() {
                    let path = PathBuf::from(trimmed);
                    if path.is_file() {
                        return path;
                    }
                }
            }
        }

        #[cfg(windows)]
        {
            let portable_node = self.get_portable_dir().join("node").join("node.exe");
            if portable_node.is_file() {
                return portable_node;
            }
        }

        PathBuf::from("node")
    }

    fn node_child_env(&self) -> HashMap<String, String> {
        let mut env: HashMap<String, String> = std::env::vars().collect();
        // App root first; data/logs under app root.
        // Dev: repo root; prod: `<exe>/resources`.
        let app_root = self.get_app_root();
        let data_dir = app_root.join("data");
        if let Err(err) = fs::create_dir_all(&data_dir) {
            eprintln!(
                "[backend] create data dir warning {}: {err}",
                data_dir.display()
            );
        }
        let log_dir = app_root.join("logs");
        // Prefer portable node on PATH
        let node_bin = self.get_node_path();
        if let Some(node_dir) = node_bin.parent() {
            let node_dir_s = node_dir.to_string_lossy().into_owned();
            let path_key = env
                .keys()
                .find(|k| k.eq_ignore_ascii_case("PATH"))
                .cloned();
            if let Some(key) = path_key {
                let prev = env.get(&key).cloned().unwrap_or_default();
                env.insert(key, format!("{};{}", node_dir_s, prev));
            } else {
                env.insert("PATH".into(), node_dir_s);
            }
            env.insert(
                "NODE_EXECUTABLE".into(),
                node_bin.to_string_lossy().into_owned(),
            );
            env.insert(
                "NODE_BINARY".into(),
                node_bin.to_string_lossy().into_owned(),
            );
        }
        env.insert(
            "VERTAX_APP_ROOT".into(),
            app_root.to_string_lossy().into_owned(),
        );
        env.insert(
            "VERTAX_DATA_DIR".into(),
            data_dir.to_string_lossy().into_owned(),
        );
        env.insert(
            "VERTAX_LOG_DIR".into(),
            log_dir.to_string_lossy().into_owned(),
        );
        // Nest resolves DB as `<VERTAX_DATA_DIR>/vertax.db` (no SQLITE_PATH / DATABASE_URL).
        if !env.contains_key("REDIS_URL") {
            env.insert("REDIS_URL".into(), "redis://127.0.0.1:6380/0".into());
        }
        if !env.contains_key("WORKER_CONCURRENCY") {
            env.insert("WORKER_CONCURRENCY".into(), "16".into());
        }
        env.insert("WEB_ORIGIN".into(), format!("http://127.0.0.1:{}", app_env::app_port()));
        // Business timezone: prefer process/env APP_TIMEZONE, else Asia/Shanghai.
        // Nest `nowIso()` reads APP_TIMEZONE (TZ alone does not affect Date.toISOString).
        let app_tz = env
            .get("APP_TIMEZONE")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Asia/Shanghai".into());
        env.insert("APP_TIMEZONE".into(), app_tz.clone());
        env.insert("TZ".into(), app_tz);
        env
    }

    async fn start_queue_worker(
        self: &Arc<Self>,
        node_bin: PathBuf,
        node_service_dir: PathBuf,
        node_env: HashMap<String, String>,
    ) -> Result<()> {
        let worker_js = node_service_dir.join("dist").join("worker.js");
        if !worker_js.is_file() {
            anyhow::bail!("node-service worker missing: {}", worker_js.display());
        }
        self.spawn_named(
            "queueWorker",
            node_bin,
            vec![worker_js.to_string_lossy().into_owned()],
            node_service_dir,
            node_env,
        )
        .await?;
        println!("[backend] queue worker started");
        Ok(())
    }
}

/// Non-Windows process existence check without pulling in the `libc` crate.
#[cfg(not(windows))]
fn libc_kill_exists(pid: u32) -> bool {
    std::process::Command::new("kill")
        .args(["-0", &pid.to_string()])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}
