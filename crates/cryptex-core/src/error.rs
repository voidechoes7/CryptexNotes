use thiserror::Error;

/// Unified error type for `cryptex-core` cryptographic and vault operations.
#[derive(Debug, Error)]
pub enum CryptexError {
    #[error("invalid passphrase or corrupted key slot")]
    InvalidPassphrase,

    #[error("vault is currently locked")]
    VaultLocked,

    #[error("vault already exists at target location")]
    VaultAlreadyExists,

    #[error("vault not found or uninitialized")]
    VaultNotFound,

    #[error("double-locked resource requires secondary passphrase")]
    DoubleLockRequired,

    #[error("invalid double-lock passphrase")]
    InvalidDoubleLockPassphrase,

    #[error("weak KDF parameters rejected (anti-downgrade policy): {0}")]
    WeakKdfParams(String),

    #[error("excessive KDF parameters rejected (anti-OOM/DoS policy): {0}")]
    ExcessiveKdfParams(String),

    #[error("AEAD authentication failed (ciphertext or AAD tampered)")]
    AuthenticationFailed,

    #[error("invalid padding or corrupted envelope")]
    InvalidEnvelope(String),

    #[error("post-quantum cryptographic error: {0}")]
    PostQuantumError(String),

    #[error("backup signature verification failed: {0}")]
    SignatureVerificationFailed(String),

    #[error("invalid backup container format: {0}")]
    InvalidBackupFormat(String),

    #[error("record not found: {0}")]
    NotFound(String),

    #[error("invalid input: {0}")]
    InvalidInput(String),

    #[error("storage error: {0}")]
    Storage(String),

    #[error("serialization error: {0}")]
    Serialization(String),

    #[error("I/O error: {0}")]
    Io(String),
}

pub type Result<T> = std::result::Result<T, CryptexError>;

impl From<rusqlite::Error> for CryptexError {
    fn from(err: rusqlite::Error) -> Self {
        Self::Storage(err.to_string())
    }
}

impl From<serde_json::Error> for CryptexError {
    fn from(err: serde_json::Error) -> Self {
        Self::Serialization(err.to_string())
    }
}

impl From<std::io::Error> for CryptexError {
    fn from(err: std::io::Error) -> Self {
        Self::Io(err.to_string())
    }
}
