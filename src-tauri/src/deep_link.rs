//! Deep link parsing for vertax:// protocol.

use serde_json::{json, Value};
use url::Url;

pub fn extract_vertax_deep_link(args: &[String]) -> Option<String> {
    args.iter()
        .find(|a| a.starts_with("vertax://"))
        .cloned()
}

pub fn handle_deep_link(raw_url: &str) -> Option<(String, Value)> {
    let parsed = Url::parse(raw_url).ok()?;
    if parsed.scheme() != "vertax" {
        return None;
    }

    let host = parsed.host_str().unwrap_or("");
    let path = parsed.path().trim_matches('/');
    let route = if path.is_empty() {
        host.to_string()
    } else if host.is_empty() {
        path.to_string()
    } else {
        format!("{host}/{path}")
    };

    // Normalize: account/login, facebook/authorization, ...
    let parts: Vec<&str> = route.split('/').filter(|p| !p.is_empty()).collect();
    if parts.is_empty() {
        return None;
    }

    match parts.as_slice() {
        ["account", "login"] => Some((
            "deep-link:account-login".into(),
            json!({
                "userId": query(&parsed, "user_id"),
                "name": query(&parsed, "name"),
                "email": query(&parsed, "email"),
                "phone": query(&parsed, "phone"),
                "company": query(&parsed, "company"),
                "issuedAt": query(&parsed, "issued_at"),
                "error": query(&parsed, "error"),
                "errorDescription": query(&parsed, "error_description"),
            }),
        )),
        ["facebook", "authorization"] => Some((
            "deep-link:facebook-oauth".into(),
            oauth_payload(&parsed),
        )),
        ["linkedin", "authorization"] => Some((
            "deep-link:linkedin-oauth".into(),
            oauth_payload(&parsed),
        )),
        ["tiktok", "authorization"] => Some((
            "deep-link:tiktok-oauth".into(),
            oauth_payload(&parsed),
        )),
        ["twitter", "authorization"] => Some((
            "deep-link:twitter-oauth".into(),
            oauth_payload(&parsed),
        )),
        ["youtube", "authorization"] => Some((
            "deep-link:youtube-oauth".into(),
            oauth_payload(&parsed),
        )),
        _ => None,
    }
}

fn query(url: &Url, key: &str) -> String {
    url.query_pairs()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.into_owned())
        .unwrap_or_default()
}

fn oauth_payload(parsed: &Url) -> Value {
    json!({
        "accessToken": query(parsed, "access_token"),
        "refreshToken": query(parsed, "refresh_token"),
        "openId": query(parsed, "open_id"),
        "expiresIn": query(parsed, "expires_in"),
        "error": query(parsed, "error"),
        "errorDescription": query(parsed, "error_description"),
    })
}
