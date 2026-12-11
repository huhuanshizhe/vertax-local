//! Ed25519 PEM helpers — ensure `ed25519-dalek` pkcs8 feature is used.

use ed25519_dalek::pkcs8::DecodePublicKey;
use ed25519_dalek::VerifyingKey;

pub(crate) fn verifying_key_from_pem(pem: &str) -> anyhow::Result<VerifyingKey> {
    VerifyingKey::from_public_key_pem(pem)
        .map_err(|e| anyhow::anyhow!("Invalid public key PEM: {e}"))
}
