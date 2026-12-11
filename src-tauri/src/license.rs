//! License code verification — port of `electron/verify-license.cjs`.

use anyhow::{anyhow, bail, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine as _};
use crate::license_key::verifying_key_from_pem;
use ed25519_dalek::{Signature, Verifier};
use serde_json::Value;

const LICENSE_PREFIX: &str = "VERTAX1";
const MAX_SUPPORTED_PAYLOAD_VERSION: i64 = 1;
const MIN_SUPPORTED_PAYLOAD_VERSION: i64 = 1;

fn base64url_decode(input: &str) -> Result<Vec<u8>> {
    // Accept both padded and unpadded base64url.
    let mut s = input.replace('-', "+").replace('_', "/");
    while s.len() % 4 != 0 {
        s.push('=');
    }
    base64::Engine::decode(&base64::engine::general_purpose::STANDARD, &s)
        .or_else(|_| URL_SAFE_NO_PAD.decode(input.trim_end_matches('=')))
        .map_err(|e| anyhow!("base64 decode failed: {e}"))
}

pub fn read_pem_from_env(value: Option<&str>, label: &str) -> Result<String> {
    let trimmed = value.unwrap_or("").trim();
    if trimmed.is_empty() {
        bail!("Missing {label}");
    }
    Ok(trimmed.replace("\\n", "\n"))
}

fn assert_payload_shape(payload: &Value) -> Result<()> {
    let obj = payload
        .as_object()
        .ok_or_else(|| anyhow!("Invalid license payload"))?;

    let v = obj
        .get("v")
        .and_then(|x| x.as_i64())
        .ok_or_else(|| anyhow!("Invalid license payload version"))?;
    if v < MIN_SUPPORTED_PAYLOAD_VERSION || v > MAX_SUPPORTED_PAYLOAD_VERSION {
        bail!("Unsupported license payload version: {v}");
    }
    if !obj.get("salt").map(|x| x.is_string()).unwrap_or(false) {
        bail!("Invalid license salt");
    }
    if !obj
        .get("customer_name")
        .map(|x| x.is_string())
        .unwrap_or(false)
    {
        bail!("Invalid customer_name");
    }
    let modules = obj
        .get("modules")
        .and_then(|x| x.as_array())
        .ok_or_else(|| anyhow!("Invalid modules"))?;
    if !modules.iter().all(|m| m.is_string()) {
        bail!("Invalid modules");
    }
    if !obj.get("period").map(|x| x.is_string()).unwrap_or(false) {
        bail!("Invalid period");
    }
    if !obj
        .get("expires_at")
        .map(|x| x.is_string())
        .unwrap_or(false)
    {
        bail!("Invalid expires_at");
    }
    if !obj
        .get("monthly_leads_limit")
        .map(|x| x.is_number())
        .unwrap_or(false)
    {
        bail!("Invalid monthly_leads_limit");
    }
    if let Some(issued) = obj.get("issued_at") {
        if !issued.is_string() {
            bail!("Invalid issued_at");
        }
    }
    if let Some(months) = obj.get("usage_limit_months") {
        if !months.is_number() {
            bail!("Invalid usage_limit_months");
        }
    }
    if let Some(ue) = obj.get("usage_expires_at") {
        if !ue.is_string() {
            bail!("Invalid usage_expires_at");
        }
    }
    if let Some(ext) = obj.get("ext") {
        if !ext.is_object() {
            bail!("Invalid ext");
        }
    }
    Ok(())
}

pub fn verify_license_code(
    code: &str,
    public_key_pem: &str,
    expected_salt: &str,
) -> Result<Value> {
    let parts: Vec<&str> = code.trim().split('.').collect();
    if parts.len() != 3 || parts[0] != LICENSE_PREFIX {
        bail!("Invalid license code format");
    }

    let payload_bytes = base64url_decode(parts[1])?;
    let signature_bytes = base64url_decode(parts[2])?;
    let payload_json = String::from_utf8(payload_bytes.clone())
        .map_err(|_| anyhow!("Invalid license payload encoding"))?;

    let verifying_key = verifying_key_from_pem(public_key_pem)?;
    let signature = Signature::from_slice(&signature_bytes)
        .map_err(|_| anyhow!("Invalid license signature encoding"))?;

    verifying_key
        .verify(payload_json.as_bytes(), &signature)
        .map_err(|_| anyhow!("Invalid license signature"))?;

    let payload: Value = serde_json::from_str(&payload_json)?;
    assert_payload_shape(&payload)?;

    let salt = payload
        .get("salt")
        .and_then(|x| x.as_str())
        .unwrap_or_default();
    if salt != expected_salt {
        bail!("License salt mismatch");
    }

    Ok(payload)
}
