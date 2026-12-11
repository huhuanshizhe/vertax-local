//! Desktop UI bind host/port — single source for Rust shell code.

/// Loopback host for the embedded SPA (not read from environment).
pub const APP_HOST: &str = "127.0.0.1";

/// Default UI port when `APP_PORT` is unset or invalid.
pub const DEFAULT_APP_PORT: u16 = 3375;

/// Environment variable name for the UI port (change only here).
pub const APP_PORT_ENV: &str = "APP_PORT";

/// Resolved UI port from process environment.
pub fn app_port() -> u16 {
    std::env::var(APP_PORT_ENV)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(DEFAULT_APP_PORT)
}

/// `http://127.0.0.1:{app_port()}`
pub fn app_url() -> String {
    format!("http://{APP_HOST}:{}", app_port())
}

/// String value for injecting `APP_PORT` into child processes.
pub fn app_port_env_value() -> String {
    app_port().to_string()
}
