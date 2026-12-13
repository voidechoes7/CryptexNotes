#![forbid(unsafe_code)]

//! # `cryptex-core`
//!
//! Pure-Rust Zero-Knowledge & Post-Quantum (NSA CNSA 2.0 / NIST FIPS 203 & 204)
//! cryptographic storage and search engine for **CryptexNotes**.
//!
//! ## Security Guarantees
//! - `#![forbid(unsafe_code)]` across the entire crate.
//! - Zero plaintext on disk: notes, titles, tags, calendar events, sketches, and
//!   attachments are encrypted individually with random 256-bit DEKs (`XChaCha20-Poly1305`)
//!   with strict AAD binding `(UUID, RecordType, schema_version, created_at_ms)`.
//! - `Argon2id v19` key derivation with hard anti-downgrade floor (`>= 64 MiB, t >= 3`)
//!   and anti-OOM/DoS platform ceilings (mobile `<= 128 MiB`, desktop `<= 512 MiB`).
//! - 100% In-RAM full-text search & backlinks index purged with `Zeroize` on lock/drop.
//! - Plausible deniability Decoy / Duress vault sharing a fixed 4-slot header table.
//! - Post-Quantum `.cxnotes.pq` backup container combining `NIST FIPS 203 ML-KEM-1024`,
//!   `Argon2id`, `XChaCha20-Poly1305`, and hybrid `Ed25519 + NIST FIPS 204 ML-DSA-87`
//!   signatures with a Dry-Run Backup Verifier.

pub mod aead;
pub mod error;
pub mod kdf;
pub mod models;
pub mod pq_backup;
pub mod search;
pub mod storage;
pub mod vault;

pub use error::{CryptexError, Result};
pub use kdf::{KdfParams, KdfProfile};
pub use models::*;
pub use pq_backup::{export_pq_backup, import_pq_backup, verify_pq_backup_dry_run, VaultSnapshot};
pub use vault::CryptexVault;
