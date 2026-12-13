use std::io::{Read, Write};

use ed25519_dalek::{Signature as EdSignature, Signer as EdSigner, SigningKey, Verifier as EdVerifier, VerifyingKey};
use fips203::ml_kem_1024;
use fips203::traits::{Decaps, Encaps, KeyGen as KemKeyGen, SerDes as KemSerDes};
use fips204::ml_dsa_87;
use fips204::traits::{SerDes as DsaSerDes, Signer as DsaSigner, Verifier as DsaVerifier};
use flate2::{read::ZlibDecoder, write::ZlibEncoder, Compression};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use sha3::{Digest, Sha3_512};
use zeroize::Zeroizing;

use crate::aead::{decrypt_xchacha20, encrypt_xchacha20};
use crate::error::{CryptexError, Result};
use crate::kdf::{derive_kek_argon2id, KdfParams, KdfProfile};
use crate::models::{
    AttachmentMeta, BackupVerificationReport, CalendarEvent, DoubleLockSlot, Note, NoteVersion,
    Notebook, Section, VaultSettings,
};

/// Magic bytes for the Post-Quantum CryptexNotes backup container (`.cxnotes.pq`).
pub const PQ_BACKUP_MAGIC: &[u8; 8] = b"CXNPQ001";
pub const PQ_BACKUP_VERSION: u16 = 1;
pub const PQ_CIPHER_SUITE: &str = "ML-KEM-1024+Argon2id+XChaCha20Poly1305+Ed25519+ML-DSA-87";
const ML_DSA_CONTEXT: &[u8] = b"cryptexnotes-pq-backup-v1";

/// Complete decrypted snapshot serialized inside a `.cxnotes.pq` backup.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultSnapshot {
    pub exported_at_ms: i64,
    pub settings: VaultSettings,
    pub notebooks: Vec<Notebook>,
    pub sections: Vec<Section>,
    pub notes: Vec<Note>,
    pub versions: Vec<NoteVersion>,
    pub events: Vec<CalendarEvent>,
    pub double_lock_slots: Vec<DoubleLockSlot>,
    pub attachments: Vec<SnapshotAttachment>,
}

/// Attachment entry bundled inside a `.cxnotes.pq` snapshot.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotAttachment {
    pub meta: AttachmentMeta,
    pub data_b64: String,
}

/// Authenticated summary manifest stored encrypted inside the container so the
/// Dry-Run Backup Verifier can validate decryption and display counts cleanly.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct BackupManifest {
    created_at_ms: i64,
    notebook_count: usize,
    section_count: usize,
    note_count: usize,
    version_count: usize,
    event_count: usize,
    attachment_count: usize,
}

/// Unencrypted canonical header bound as AAD for the backup payload and covered by both signatures.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct PqBackupHeader {
    magic: [u8; 8],
    format_version: u16,
    cipher_suite: String,
    created_at_ms: i64,
    kdf_params: KdfParams,
    /// NIST FIPS 203 ML-KEM-1024 encapsulation public key (1,568 bytes).
    ml_kem_ek: Vec<u8>,
    /// NIST FIPS 203 ML-KEM-1024 ciphertext (1,568 bytes).
    ml_kem_ct: Vec<u8>,
    /// ML-KEM-1024 decapsulation key encrypted under `Argon2id(passphrase)` so a
    /// passphrase-protected self-contained `.cxnotes.pq` backup is portable across devices
    /// while still combining full ML-KEM-1024 encapsulation + Argon2id hybrid secrecy.
    wrapped_ml_kem_dk: Vec<u8>,
    /// Classical Ed25519 verifying key (32 bytes).
    ed25519_pk: Vec<u8>,
    /// NIST FIPS 204 ML-DSA-87 verifying key (2,592 bytes).
    ml_dsa_87_pk: Vec<u8>,
}

/// Wire format of a `.cxnotes.pq` Post-Quantum backup container.
#[derive(Debug, Clone, Serialize, Deserialize)]
struct PqBackupEnvelope {
    /// Canonical JSON bytes of `PqBackupHeader` (used verbatim as AAD & transcript prefix).
    header_bytes: Vec<u8>,
    /// Encrypted `BackupManifest` (`XChaCha20-Poly1305` under hybrid backup key, AAD = header_bytes + "manifest").
    manifest_ct: Vec<u8>,
    /// Compressed + encrypted `VaultSnapshot` (`XChaCha20-Poly1305` under hybrid backup key, AAD = header_bytes + "payload").
    payload_ct: Vec<u8>,
    /// Classical Ed25519 signature over `SHA3-512(transcript)` (64 bytes).
    ed25519_sig: Vec<u8>,
    /// Post-Quantum NIST FIPS 204 ML-DSA-87 signature over `SHA3-512(transcript)` (4,627 bytes).
    ml_dsa_87_sig: Vec<u8>,
}

/// Exports a `VaultSnapshot` into a signed, Post-Quantum `.cxnotes.pq` binary container.
///
/// Cryptographic construction (NSA CNSA 2.0):
/// 1. Derives classical `argon2id_key` via `Argon2id v19` (enforcing anti-downgrade & anti-OOM).
/// 2. Generates fresh `NIST FIPS 203 ML-KEM-1024` keypair `(ek, dk)` and encapsulates `(ss, ct)`.
/// 3. Wraps `dk` with `argon2id_key` (`XChaCha20-Poly1305`), binding `ek || ct` as AAD.
/// 4. Combines secrets via `SHA3-512("cryptex-pq-backup-v1" || argon2id_key || ml_kem_ss || header_hash)`
///    to derive the 256-bit hybrid `XChaCha20-Poly1305` encryption key.
/// 5. Compresses (`zlib` pure-Rust) and encrypts the snapshot + manifest with `XChaCha20-Poly1305`.
/// 6. Signs the full transcript hash (`SHA3-512(header_bytes || manifest_ct || payload_ct)`)
///    with **both** `Ed25519` and `NIST FIPS 204 ML-DSA-87`.
pub fn export_pq_backup(
    snapshot: &VaultSnapshot,
    backup_passphrase: &[u8],
    kdf_profile: KdfProfile,
) -> Result<Vec<u8>> {
    let kdf_params = KdfParams::for_profile(kdf_profile);
    let argon_key = derive_kek_argon2id(backup_passphrase, None, &kdf_params, kdf_profile)?;

    // 1. NIST FIPS 203 ML-KEM-1024 key generation & encapsulation
    let (ek, dk) = ml_kem_1024::KG::try_keygen()
        .map_err(|e| CryptexError::PostQuantumError(format!("ML-KEM-1024 keygen failed: {e}")))?;
    let (ss, ct) = ek
        .try_encaps()
        .map_err(|e| CryptexError::PostQuantumError(format!("ML-KEM-1024 encaps failed: {e}")))?;

    let ek_bytes = ek.into_bytes().to_vec();
    let ct_bytes = ct.into_bytes().to_vec();
    let dk_bytes = Zeroizing::new(dk.into_bytes().to_vec());
    let ss_bytes = Zeroizing::new(ss.into_bytes().to_vec());

    // Wrap ML-KEM decapsulation key with Argon2id key, binding ek || ct as AAD.
    let mut wrap_aad = Vec::with_capacity(16 + ek_bytes.len() + ct_bytes.len());
    wrap_aad.extend_from_slice(b"CXNPQ-DK-WRAP-V1");
    wrap_aad.extend_from_slice(&ek_bytes);
    wrap_aad.extend_from_slice(&ct_bytes);
    let wrapped_ml_kem_dk = encrypt_xchacha20(&argon_key, &dk_bytes, &wrap_aad)?;

    // 2. Hybrid Authenticity Signing Keys: Ed25519 + NIST FIPS 204 ML-DSA-87
    let ed_signing_key = SigningKey::generate(&mut OsRng);
    let ed_verifying_key = ed_signing_key.verifying_key();

    let (dsa_pk, dsa_sk) = ml_dsa_87::try_keygen()
        .map_err(|e| CryptexError::PostQuantumError(format!("ML-DSA-87 keygen failed: {e}")))?;

    let created_at_ms = snapshot.exported_at_ms;
    let header = PqBackupHeader {
        magic: *PQ_BACKUP_MAGIC,
        format_version: PQ_BACKUP_VERSION,
        cipher_suite: PQ_CIPHER_SUITE.to_string(),
        created_at_ms,
        kdf_params,
        ml_kem_ek: ek_bytes,
        ml_kem_ct: ct_bytes,
        wrapped_ml_kem_dk,
        ed25519_pk: ed_verifying_key.to_bytes().to_vec(),
        ml_dsa_87_pk: dsa_pk.into_bytes().to_vec(),
    };
    let header_bytes = serde_json::to_vec(&header)?;

    // 3. CNSA 2.0 Hybrid Key Combiner (SHA3-512)
    let hybrid_key = combine_hybrid_backup_key(&argon_key, &ss_bytes, &header_bytes);

    // 4. Encrypt Manifest + Compressed Snapshot
    let manifest = BackupManifest {
        created_at_ms,
        notebook_count: snapshot.notebooks.len(),
        section_count: snapshot.sections.len(),
        note_count: snapshot.notes.len(),
        version_count: snapshot.versions.len(),
        event_count: snapshot.events.len(),
        attachment_count: snapshot.attachments.len(),
    };
    let manifest_json = Zeroizing::new(serde_json::to_vec(&manifest)?);
    let manifest_aad = build_section_aad(&header_bytes, b"manifest");
    let manifest_ct = encrypt_xchacha20(&hybrid_key, &manifest_json, &manifest_aad)?;

    let snapshot_json = Zeroizing::new(serde_json::to_vec(snapshot)?);
    let compressed_payload = Zeroizing::new(compress_bytes(&snapshot_json)?);
    let payload_aad = build_section_aad(&header_bytes, b"payload");
    let payload_ct = encrypt_xchacha20(&hybrid_key, &compressed_payload, &payload_aad)?;

    // 5. Hybrid Signature Seal (Ed25519 + ML-DSA-87 over SHA3-512 transcript hash)
    let transcript_hash = compute_transcript_hash(&header_bytes, &manifest_ct, &payload_ct);
    let ed_sig = ed_signing_key.sign(&transcript_hash).to_bytes().to_vec();
    let dsa_sig = dsa_sk
        .try_sign(&transcript_hash, ML_DSA_CONTEXT)
        .map_err(|e| CryptexError::PostQuantumError(format!("ML-DSA-87 sign failed: {e}")))?
        .to_vec();

    let envelope = PqBackupEnvelope {
        header_bytes,
        manifest_ct,
        payload_ct,
        ed25519_sig: ed_sig,
        ml_dsa_87_sig: dsa_sig,
    };

    // Binary framing: [8-byte magic || canonical JSON envelope]
    let encoded = serde_json::to_vec(&envelope)?;
    let mut container = Vec::with_capacity(PQ_BACKUP_MAGIC.len() + encoded.len());
    container.extend_from_slice(PQ_BACKUP_MAGIC);
    container.extend_from_slice(&encoded);
    Ok(container)
}

/// **Dry-Run Backup Verifier**: inspects and cryptographically verifies a `.cxnotes.pq`
/// container (KDF bounds, Ed25519 signature, ML-DSA-87 signature, ML-KEM-1024 decapsulation,
/// and AEAD manifest + payload authentication) WITHOUT modifying the active vault.
pub fn verify_pq_backup_dry_run(
    container_bytes: &[u8],
    backup_passphrase: &[u8],
    kdf_profile: KdfProfile,
) -> Result<BackupVerificationReport> {
    let (_, report) = verify_and_decrypt_internal(container_bytes, backup_passphrase, kdf_profile, false)?;
    Ok(report)
}

/// Verifies all Post-Quantum + Classical signatures and decrypts the full `VaultSnapshot`.
pub fn import_pq_backup(
    container_bytes: &[u8],
    backup_passphrase: &[u8],
    kdf_profile: KdfProfile,
) -> Result<(VaultSnapshot, BackupVerificationReport)> {
    let (snapshot_opt, report) =
        verify_and_decrypt_internal(container_bytes, backup_passphrase, kdf_profile, true)?;
    let snapshot = snapshot_opt.ok_or_else(|| {
        CryptexError::InvalidBackupFormat("missing decrypted snapshot".to_string())
    })?;
    Ok((snapshot, report))
}

fn verify_and_decrypt_internal(
    container_bytes: &[u8],
    backup_passphrase: &[u8],
    kdf_profile: KdfProfile,
    parse_full_snapshot: bool,
) -> Result<(Option<VaultSnapshot>, BackupVerificationReport)> {
    if container_bytes.len() < PQ_BACKUP_MAGIC.len()
        || &container_bytes[..PQ_BACKUP_MAGIC.len()] != PQ_BACKUP_MAGIC
    {
        return Err(CryptexError::InvalidBackupFormat(
            "invalid .cxnotes.pq magic bytes".to_string(),
        ));
    }

    let envelope: PqBackupEnvelope =
        serde_json::from_slice(&container_bytes[PQ_BACKUP_MAGIC.len()..]).map_err(|e| {
            CryptexError::InvalidBackupFormat(format!("corrupted backup envelope: {e}"))
        })?;

    let header: PqBackupHeader = serde_json::from_slice(&envelope.header_bytes).map_err(|e| {
        CryptexError::InvalidBackupFormat(format!("corrupted backup header: {e}"))
    })?;

    if &header.magic != PQ_BACKUP_MAGIC || header.format_version != PQ_BACKUP_VERSION {
        return Err(CryptexError::InvalidBackupFormat(
            "unsupported backup header magic or version".to_string(),
        ));
    }

    // 1. Verify KDF anti-downgrade & anti-OOM constraints
    header.kdf_params.validate(kdf_profile)?;

    // 2. Compute transcript hash and verify BOTH Ed25519 and NIST FIPS 204 ML-DSA-87 signatures
    let transcript_hash =
        compute_transcript_hash(&envelope.header_bytes, &envelope.manifest_ct, &envelope.payload_ct);

    let ed_pk_arr: [u8; 32] = header.ed25519_pk.as_slice().try_into().map_err(|_| {
        CryptexError::SignatureVerificationFailed("invalid Ed25519 public key length".to_string())
    })?;
    let ed_vk = VerifyingKey::from_bytes(&ed_pk_arr).map_err(|e| {
        CryptexError::SignatureVerificationFailed(format!("invalid Ed25519 public key: {e}"))
    })?;
    let ed_sig_arr: [u8; 64] = envelope.ed25519_sig.as_slice().try_into().map_err(|_| {
        CryptexError::SignatureVerificationFailed("invalid Ed25519 signature length".to_string())
    })?;
    let ed_sig = EdSignature::from_bytes(&ed_sig_arr);
    ed_vk.verify(&transcript_hash, &ed_sig).map_err(|_| {
        CryptexError::SignatureVerificationFailed(
            "Ed25519 signature verification failed (file tampered)".to_string(),
        )
    })?;

    let dsa_pk_arr: [u8; ml_dsa_87::PK_LEN] =
        header.ml_dsa_87_pk.as_slice().try_into().map_err(|_| {
            CryptexError::SignatureVerificationFailed(
                "invalid ML-DSA-87 public key length".to_string(),
            )
        })?;
    let dsa_pk = ml_dsa_87::PublicKey::try_from_bytes(dsa_pk_arr).map_err(|e| {
        CryptexError::SignatureVerificationFailed(format!("invalid ML-DSA-87 public key: {e}"))
    })?;
    let dsa_sig_arr: [u8; ml_dsa_87::SIG_LEN] =
        envelope.ml_dsa_87_sig.as_slice().try_into().map_err(|_| {
            CryptexError::SignatureVerificationFailed(
                "invalid ML-DSA-87 signature length".to_string(),
            )
        })?;
    if !dsa_pk.verify(&transcript_hash, &dsa_sig_arr, ML_DSA_CONTEXT) {
        return Err(CryptexError::SignatureVerificationFailed(
            "NIST FIPS 204 ML-DSA-87 post-quantum signature verification failed".to_string(),
        ));
    }

    // 3. Derive Argon2id KEK and unwrap ML-KEM-1024 decapsulation key
    let argon_key =
        derive_kek_argon2id(backup_passphrase, None, &header.kdf_params, kdf_profile)?;

    let mut wrap_aad = Vec::with_capacity(16 + header.ml_kem_ek.len() + header.ml_kem_ct.len());
    wrap_aad.extend_from_slice(b"CXNPQ-DK-WRAP-V1");
    wrap_aad.extend_from_slice(&header.ml_kem_ek);
    wrap_aad.extend_from_slice(&header.ml_kem_ct);
    let dk_bytes = decrypt_xchacha20(&argon_key, &header.wrapped_ml_kem_dk, &wrap_aad)
        .map_err(|_| CryptexError::InvalidPassphrase)?;

    let dk_arr: [u8; ml_kem_1024::DK_LEN] = dk_bytes.as_slice().try_into().map_err(|_| {
        CryptexError::PostQuantumError("invalid ML-KEM-1024 decapsulation key length".to_string())
    })?;
    let dk = ml_kem_1024::DecapsKey::try_from_bytes(dk_arr).map_err(|e| {
        CryptexError::PostQuantumError(format!("invalid ML-KEM-1024 decapsulation key: {e}"))
    })?;

    let ct_arr: [u8; ml_kem_1024::CT_LEN] =
        header.ml_kem_ct.as_slice().try_into().map_err(|_| {
            CryptexError::PostQuantumError("invalid ML-KEM-1024 ciphertext length".to_string())
        })?;
    let ct = ml_kem_1024::CipherText::try_from_bytes(ct_arr).map_err(|e| {
        CryptexError::PostQuantumError(format!("invalid ML-KEM-1024 ciphertext: {e}"))
    })?;

    let ss = dk
        .try_decaps(&ct)
        .map_err(|e| CryptexError::PostQuantumError(format!("ML-KEM-1024 decaps failed: {e}")))?;
    let ss_bytes = Zeroizing::new(ss.into_bytes().to_vec());

    // 4. Recompute hybrid key & authenticate BOTH manifest and payload AEAD tags
    let hybrid_key = combine_hybrid_backup_key(&argon_key, &ss_bytes, &envelope.header_bytes);

    let manifest_aad = build_section_aad(&envelope.header_bytes, b"manifest");
    let manifest_pt = decrypt_xchacha20(&hybrid_key, &envelope.manifest_ct, &manifest_aad)?;
    let manifest: BackupManifest = serde_json::from_slice(&manifest_pt)?;

    let payload_aad = build_section_aad(&envelope.header_bytes, b"payload");
    let compressed_pt = decrypt_xchacha20(&hybrid_key, &envelope.payload_ct, &payload_aad)?;

    let snapshot = if parse_full_snapshot {
        let json_bytes = Zeroizing::new(decompress_bytes(&compressed_pt)?);
        let snap: VaultSnapshot = serde_json::from_slice(&json_bytes)?;
        Some(snap)
    } else {
        None
    };

    let report = BackupVerificationReport {
        format_version: header.format_version,
        cipher_suite: header.cipher_suite,
        created_at_ms: manifest.created_at_ms,
        ed25519_valid: true,
        ml_dsa_87_valid: true,
        ml_kem_1024_valid: true,
        aead_integrity_valid: true,
        kdf_m_kib: header.kdf_params.m_cost_kib,
        kdf_t: header.kdf_params.t_cost,
        notebook_count: manifest.notebook_count,
        section_count: manifest.section_count,
        note_count: manifest.note_count,
        version_count: manifest.version_count,
        event_count: manifest.event_count,
        attachment_count: manifest.attachment_count,
        sha3_512_fingerprint: hex::encode(&transcript_hash[..32]),
    };

    Ok((snapshot, report))
}

fn combine_hybrid_backup_key(
    argon_key: &[u8; 32],
    ml_kem_ss: &[u8],
    header_bytes: &[u8],
) -> Zeroizing<[u8; 32]> {
    let mut header_hasher = Sha3_512::new();
    header_hasher.update(header_bytes);
    let header_digest = header_hasher.finalize();

    let mut combiner = Sha3_512::new();
    combiner.update(b"cryptexnotes-pq-hybrid-combiner-v1");
    combiner.update(argon_key);
    combiner.update(ml_kem_ss);
    combiner.update(header_digest);
    let digest = combiner.finalize();

    let mut key = Zeroizing::new([0u8; 32]);
    key.copy_from_slice(&digest[..32]);
    key
}

fn compute_transcript_hash(
    header_bytes: &[u8],
    manifest_ct: &[u8],
    payload_ct: &[u8],
) -> [u8; 64] {
    let mut hasher = Sha3_512::new();
    hasher.update(b"CXNPQ-TRANSCRIPT-V1");
    hasher.update(&(header_bytes.len() as u64).to_le_bytes());
    hasher.update(header_bytes);
    hasher.update(&(manifest_ct.len() as u64).to_le_bytes());
    hasher.update(manifest_ct);
    hasher.update(&(payload_ct.len() as u64).to_le_bytes());
    hasher.update(payload_ct);
    let digest = hasher.finalize();
    let mut out = [0u8; 64];
    out.copy_from_slice(&digest);
    out
}

fn build_section_aad(header_bytes: &[u8], label: &[u8]) -> Vec<u8> {
    let mut hasher = Sha3_512::new();
    hasher.update(b"CXNPQ-SEC-AAD-V1");
    hasher.update(label);
    hasher.update(header_bytes);
    hasher.finalize().to_vec()
}

fn compress_bytes(input: &[u8]) -> Result<Vec<u8>> {
    let mut encoder = ZlibEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(input)?;
    Ok(encoder.finish()?)
}

fn decompress_bytes(input: &[u8]) -> Result<Vec<u8>> {
    let mut decoder = ZlibDecoder::new(input);
    let mut out = Vec::new();
    decoder.read_to_end(&mut out)?;
    Ok(out)
}
