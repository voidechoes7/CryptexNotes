use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    XChaCha20Poly1305, XNonce,
};
use rand_core::{OsRng, RngCore};
use uuid::Uuid;
use zeroize::Zeroizing;

use crate::error::{CryptexError, Result};
use crate::models::RecordType;

/// XChaCha20-Poly1305 extended nonce length (192 bits).
pub const XCHACHA_NONCE_LEN: usize = 24;
/// Poly1305 authentication tag length (128 bits).
pub const POLY1305_TAG_LEN: usize = 16;

/// Size-class buckets used for length-hiding padding of encrypted records.
const PADDING_BUCKETS: &[usize] = &[
    512,
    2_048,
    8_192,
    32_768,
    131_072,
    524_288,
    1_048_576,
];

/// Builds canonical AAD binding `(UUID, RecordType, schema_version, created_at_ms)`.
///
/// Any tampering with a record's UUID, type, schema version, or creation timestamp
/// immediately invalidates the Poly1305 authentication tag.
pub fn build_record_aad(
    record_id: &Uuid,
    record_type: RecordType,
    schema_version: u16,
    created_at_ms: i64,
) -> Vec<u8> {
    let mut aad = Vec::with_capacity(40);
    aad.extend_from_slice(b"CXN-AAD-V1");
    aad.extend_from_slice(record_id.as_bytes());
    aad.push(record_type.as_u8());
    aad.extend_from_slice(&schema_version.to_le_bytes());
    aad.extend_from_slice(&created_at_ms.to_le_bytes());
    aad
}

/// Builds canonical AAD for the record header envelope.
pub fn build_header_aad(slot_id: &Uuid, record_id: &Uuid) -> Vec<u8> {
    let mut aad = Vec::with_capacity(44);
    aad.extend_from_slice(b"CXN-HDR-V1");
    aad.extend_from_slice(slot_id.as_bytes());
    aad.extend_from_slice(record_id.as_bytes());
    aad
}

/// Pads `plaintext` with a 4-byte little-endian length prefix and CSPRNG tail bytes
/// up to the next size-class bucket to resist traffic/size-fingerprinting analysis.
pub fn pad_to_bucket(plaintext: &[u8]) -> Vec<u8> {
    let raw_len = plaintext.len();
    let min_total = raw_len + 4;
    let target_len = PADDING_BUCKETS
        .iter()
        .copied()
        .find(|&b| b >= min_total)
        .unwrap_or_else(|| {
            // Round up to next 64 KiB boundary for large payloads
            min_total.div_ceil(65_536) * 65_536
        });

    let mut out = Vec::with_capacity(target_len);
    out.extend_from_slice(&(raw_len as u32).to_le_bytes());
    out.extend_from_slice(plaintext);

    let pad_len = target_len - out.len();
    if pad_len > 0 {
        let start = out.len();
        out.resize(target_len, 0);
        OsRng.fill_bytes(&mut out[start..]);
    }
    out
}

/// Removes bucket padding and recovers exact plaintext bytes.
pub fn unpad_from_bucket(padded: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if padded.len() < 4 {
        return Err(CryptexError::InvalidEnvelope(
            "padded buffer shorter than length prefix".to_string(),
        ));
    }
    let len_bytes: [u8; 4] = padded[..4]
        .try_into()
        .map_err(|_| CryptexError::InvalidEnvelope("invalid length prefix".to_string()))?;
    let raw_len = u32::from_le_bytes(len_bytes) as usize;
    if 4 + raw_len > padded.len() {
        return Err(CryptexError::InvalidEnvelope(format!(
            "declared plaintext length {raw_len} exceeds padded payload {}",
            padded.len() - 4
        )));
    }
    Ok(Zeroizing::new(padded[4..4 + raw_len].to_vec()))
}

/// Encrypts `plaintext` with `XChaCha20-Poly1305` and binds `aad`.
/// Output layout: `[24-byte random XNonce || ciphertext || 16-byte Poly1305 tag]`.
pub fn encrypt_xchacha20(key: &[u8; 32], plaintext: &[u8], aad: &[u8]) -> Result<Vec<u8>> {
    let cipher = XChaCha20Poly1305::new(key.into());
    let mut nonce_bytes = [0u8; XCHACHA_NONCE_LEN];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = XNonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, Payload { msg: plaintext, aad })
        .map_err(|_| CryptexError::AuthenticationFailed)?;

    let mut out = Vec::with_capacity(XCHACHA_NONCE_LEN + ciphertext.len());
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Decrypts a `[24-byte XNonce || ciphertext || 16-byte tag]` blob with `XChaCha20-Poly1305` and `aad`.
pub fn decrypt_xchacha20(
    key: &[u8; 32],
    blob: &[u8],
    aad: &[u8],
) -> Result<Zeroizing<Vec<u8>>> {
    if blob.len() < XCHACHA_NONCE_LEN + POLY1305_TAG_LEN {
        return Err(CryptexError::AuthenticationFailed);
    }
    let (nonce_bytes, ct) = blob.split_at(XCHACHA_NONCE_LEN);
    let cipher = XChaCha20Poly1305::new(key.into());
    let nonce = XNonce::from_slice(nonce_bytes);

    let pt = cipher
        .decrypt(nonce, Payload { msg: ct, aad })
        .map_err(|_| CryptexError::AuthenticationFailed)?;
    Ok(Zeroizing::new(pt))
}

/// Encrypts an attachment chunk using a per-chunk derived subkey and AAD binding
/// `(attachment_id, chunk_index, is_final)` to prevent reordering, splicing, or truncation.
pub fn encrypt_attachment_chunk(
    file_dek: &[u8; 32],
    attachment_id: &Uuid,
    chunk_index: u32,
    is_final: bool,
    plaintext_chunk: &[u8],
) -> Result<Vec<u8>> {
    let chunk_key = derive_chunk_key(file_dek, attachment_id, chunk_index);
    let aad = build_chunk_aad(attachment_id, chunk_index, is_final);
    encrypt_xchacha20(&chunk_key, plaintext_chunk, &aad)
}

/// Decrypts and authenticates an attachment chunk.
pub fn decrypt_attachment_chunk(
    file_dek: &[u8; 32],
    attachment_id: &Uuid,
    chunk_index: u32,
    is_final: bool,
    encrypted_chunk: &[u8],
) -> Result<Zeroizing<Vec<u8>>> {
    let chunk_key = derive_chunk_key(file_dek, attachment_id, chunk_index);
    let aad = build_chunk_aad(attachment_id, chunk_index, is_final);
    decrypt_xchacha20(&chunk_key, encrypted_chunk, &aad)
}

fn derive_chunk_key(
    file_dek: &[u8; 32],
    attachment_id: &Uuid,
    chunk_index: u32,
) -> Zeroizing<[u8; 32]> {
    let mut hasher = blake3::Hasher::new_keyed(file_dek);
    hasher.update(b"CXN-CHUNK-V1");
    hasher.update(attachment_id.as_bytes());
    hasher.update(&chunk_index.to_le_bytes());
    Zeroizing::new(*hasher.finalize().as_bytes())
}

fn build_chunk_aad(attachment_id: &Uuid, chunk_index: u32, is_final: bool) -> Vec<u8> {
    let mut aad = Vec::with_capacity(33);
    aad.extend_from_slice(b"CXN-ATT-V1");
    aad.extend_from_slice(attachment_id.as_bytes());
    aad.extend_from_slice(&chunk_index.to_le_bytes());
    aad.push(u8::from(is_final));
    aad
}
