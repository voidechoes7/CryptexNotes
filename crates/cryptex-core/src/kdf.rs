use argon2::{Algorithm, Argon2, Params, Version};
use hkdf::Hkdf;
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::Sha512;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::error::{CryptexError, Result};

/// Minimum allowed Argon2id memory cost (64 MiB) — Anti-Downgrade Floor.
pub const MIN_KDF_M_KIB: u32 = 65_536;
/// Minimum allowed Argon2id time iterations — Anti-Downgrade Floor.
pub const MIN_KDF_T_COST: u32 = 3;
/// Minimum parallelism lanes.
pub const MIN_KDF_P_COST: u32 = 1;

/// Mobile safety ceiling (128 MiB) — Anti-OOM / iOS Jetsam protection.
pub const MAX_MOBILE_KDF_M_KIB: u32 = 131_072;
/// Mobile time cost ceiling — Anti-DoS protection.
pub const MAX_MOBILE_KDF_T_COST: u32 = 12;

/// Desktop safety ceiling (512 MiB) — Anti-OOM / Anti-DoS protection.
pub const MAX_DESKTOP_KDF_M_KIB: u32 = 524_288;
/// Desktop time cost ceiling.
pub const MAX_DESKTOP_KDF_T_COST: u32 = 20;
/// Maximum parallelism lanes.
pub const MAX_KDF_P_COST: u32 = 16;

/// Target platform profile for KDF parameter policy enforcement.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum KdfProfile {
    /// Mobile default: 64 MiB, t=4, p=2 (safe under iOS Jetsam & Android RAM budgets).
    Mobile,
    /// Desktop default: 128 MiB, t=5, p=4 (high resistance against offline brute-force).
    Desktop,
}

impl KdfProfile {
    /// Returns the compile-time platform default profile.
    pub fn current_platform() -> Self {
        #[cfg(any(target_os = "ios", target_os = "android"))]
        {
            Self::Mobile
        }
        #[cfg(not(any(target_os = "ios", target_os = "android")))]
        {
            Self::Desktop
        }
    }

    /// Maximum allowed memory cost in KiB for this profile.
    pub const fn max_m_kib(self) -> u32 {
        match self {
            Self::Mobile => MAX_MOBILE_KDF_M_KIB,
            Self::Desktop => MAX_DESKTOP_KDF_M_KIB,
        }
    }

    /// Maximum allowed time cost for this profile.
    pub const fn max_t_cost(self) -> u32 {
        match self {
            Self::Mobile => MAX_MOBILE_KDF_T_COST,
            Self::Desktop => MAX_DESKTOP_KDF_T_COST,
        }
    }
}

/// Argon2id v19 KDF parameter descriptor stored in vault/backup headers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct KdfParams {
    /// Memory cost in KiB (e.g., 65_536 = 64 MiB, 131_072 = 128 MiB).
    pub m_cost_kib: u32,
    /// Time cost (iterations).
    pub t_cost: u32,
    /// Parallelism degree (lanes).
    pub p_cost: u32,
    /// 32-byte CSPRNG salt.
    pub salt: [u8; 32],
}

impl KdfParams {
    /// Creates recommended Argon2id v19 parameters for the given platform profile.
    pub fn for_profile(profile: KdfProfile) -> Self {
        let mut salt = [0u8; 32];
        OsRng.fill_bytes(&mut salt);
        match profile {
            KdfProfile::Mobile => Self {
                m_cost_kib: 65_536, // 64 MiB
                t_cost: 4,
                p_cost: 2,
                salt,
            },
            KdfProfile::Desktop => Self {
                m_cost_kib: 131_072, // 128 MiB
                t_cost: 5,
                p_cost: 4,
                salt,
            },
        }
    }

    /// Validates parameters against both anti-downgrade floor and anti-OOM/DoS ceiling.
    pub fn validate(&self, profile: KdfProfile) -> Result<()> {
        if self.m_cost_kib < MIN_KDF_M_KIB {
            return Err(CryptexError::WeakKdfParams(format!(
                "m_cost_kib={} is below minimum floor {}",
                self.m_cost_kib, MIN_KDF_M_KIB
            )));
        }
        if self.t_cost < MIN_KDF_T_COST {
            return Err(CryptexError::WeakKdfParams(format!(
                "t_cost={} is below minimum floor {}",
                self.t_cost, MIN_KDF_T_COST
            )));
        }
        if self.p_cost < MIN_KDF_P_COST {
            return Err(CryptexError::WeakKdfParams(format!(
                "p_cost={} is below minimum floor {}",
                self.p_cost, MIN_KDF_P_COST
            )));
        }

        if self.m_cost_kib > profile.max_m_kib() {
            return Err(CryptexError::ExcessiveKdfParams(format!(
                "m_cost_kib={} exceeds {:?} ceiling {}",
                self.m_cost_kib,
                profile,
                profile.max_m_kib()
            )));
        }
        if self.t_cost > profile.max_t_cost() {
            return Err(CryptexError::ExcessiveKdfParams(format!(
                "t_cost={} exceeds {:?} ceiling {}",
                self.t_cost,
                profile,
                profile.max_t_cost()
            )));
        }
        if self.p_cost > MAX_KDF_P_COST {
            return Err(CryptexError::ExcessiveKdfParams(format!(
                "p_cost={} exceeds maximum {}",
                self.p_cost, MAX_KDF_P_COST
            )));
        }

        Ok(())
    }
}

/// Derives a 256-bit key using Argon2id v19 with optional hardware keystore pepper.
///
/// Enforces anti-downgrade and anti-OOM policy for `profile` before allocating memory.
pub fn derive_kek_argon2id(
    passphrase: &[u8],
    hardware_pepper: Option<&[u8]>,
    params: &KdfParams,
    profile: KdfProfile,
) -> Result<Zeroizing<[u8; 32]>> {
    if passphrase.is_empty() {
        return Err(CryptexError::InvalidInput(
            "passphrase must not be empty".to_string(),
        ));
    }
    params.validate(profile)?;

    // Mix optional hardware-backed pepper (Android Keystore / iOS Keychain) using BLAKE3
    // with strict domain separation before Argon2id hashing.
    let mixed_input: Zeroizing<Vec<u8>> = match hardware_pepper {
        Some(pepper) if !pepper.is_empty() => {
            let mut hasher = blake3::Hasher::new_derive_key("cryptexnotes/v1/hw-pepper-mix");
            hasher.update(&(passphrase.len() as u64).to_le_bytes());
            hasher.update(passphrase);
            hasher.update(&(pepper.len() as u64).to_le_bytes());
            hasher.update(pepper);
            Zeroizing::new(hasher.finalize().as_bytes().to_vec())
        }
        _ => Zeroizing::new(passphrase.to_vec()),
    };

    let argon_params = Params::new(params.m_cost_kib, params.t_cost, params.p_cost, Some(32))
        .map_err(|e| CryptexError::InvalidInput(format!("invalid argon2 params: {e}")))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, argon_params);

    let mut out = Zeroizing::new([0u8; 32]);
    argon2
        .hash_password_into(&mixed_input, &params.salt, &mut *out)
        .map_err(|e| CryptexError::InvalidInput(format!("argon2id derivation failed: {e}")))?;

    Ok(out)
}

/// Complete domain-separated key hierarchy derived in RAM from `VaultMasterKey`.
/// Automatically zeroized on drop.
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct VaultKeySet {
    pub master_key: [u8; 32],
    pub header_key: [u8; 32],
    pub routing_key: [u8; 32],
    pub double_lock_binding_key: [u8; 32],
    pub sync_key: [u8; 32],
}

impl VaultKeySet {
    /// Derives all domain-separated subkeys from a 256-bit `VaultMasterKey` via HKDF-SHA512.
    pub fn from_master_key(master_key: [u8; 32]) -> Self {
        let hk = Hkdf::<Sha512>::new(Some(b"cryptexnotes-hkdf-salt-v1"), &master_key);

        let mut header_key = [0u8; 32];
        let mut routing_key = [0u8; 32];
        let mut double_lock_binding_key = [0u8; 32];
        let mut sync_key = [0u8; 32];

        hk.expand(b"cryptex/v1/header-aead", &mut header_key)
            .expect("32-byte HKDF expand cannot fail");
        hk.expand(b"cryptex/v1/routing-mac", &mut routing_key)
            .expect("32-byte HKDF expand cannot fail");
        hk.expand(b"cryptex/v1/double-lock-binding", &mut double_lock_binding_key)
            .expect("32-byte HKDF expand cannot fail");
        hk.expand(b"cryptex/v1/sync-envelope", &mut sync_key)
            .expect("32-byte HKDF expand cannot fail");

        Self {
            master_key,
            header_key,
            routing_key,
            double_lock_binding_key,
            sync_key,
        }
    }

    /// Computes a 16-byte opaque `routing_tag = BLAKE3_keyed(routing_key, record_id)`
    /// that binds a record to this vault compartment without revealing compartment identity.
    pub fn compute_routing_tag(&self, record_id: &[u8; 16]) -> [u8; 16] {
        let hash = blake3::keyed_hash(&self.routing_key, record_id);
        let mut tag = [0u8; 16];
        tag.copy_from_slice(&hash.as_bytes()[..16]);
        tag
    }
}

/// Generates 32 random bytes from the OS CSPRNG wrapped in `Zeroizing`.
pub fn generate_random_key_256() -> Zeroizing<[u8; 32]> {
    let mut key = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(&mut *key);
    key
}
