use std::path::Path;

use rand_core::{OsRng, RngCore};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use subtle::ConstantTimeEq;
use uuid::Uuid;
use zeroize::{Zeroize, Zeroizing};

use crate::aead::{
    build_header_aad, build_record_aad, decrypt_attachment_chunk, decrypt_xchacha20,
    encrypt_attachment_chunk, encrypt_xchacha20, pad_to_bucket, unpad_from_bucket,
};
use crate::error::{CryptexError, Result};
use crate::kdf::{
    derive_kek_argon2id, generate_random_key_256, KdfParams, KdfProfile, VaultKeySet,
};
use crate::models::{
    CiphertextSyncBundle, CURRENT_SCHEMA_VERSION, OpaqueSyncChunk, OpaqueSyncRecord, RecordType,
    VaultCompartmentKind,
};

/// Magic bytes identifying a CryptexNotes Zero-Knowledge SQLite Vault header.
pub const VAULT_MAGIC: &[u8; 8] = b"CXNVLT01";
pub const VAULT_FORMAT_VERSION: u16 = 1;

/// Fixed number of key slots (Real, Decoy, Recovery, Chaff) for plausible deniability.
pub const KEY_SLOT_COUNT: usize = 4;
/// Fixed byte size of every key slot in `vault_header.slots_blob`.
pub const KEY_SLOT_BYTES: usize = 256;
/// Streaming attachment chunk size (64 KiB).
pub const ATTACHMENT_CHUNK_SIZE: usize = 65_536;

/// Plaintext content of an unlocked key slot (zeroized after unwrap).
#[derive(Serialize, Deserialize, Zeroize)]
pub struct DecryptedKeySlot {
    pub slot_id: [u8; 16],
    pub compartment_kind: u8, // 1 = Real, 2 = Decoy
    pub master_key: [u8; 32],
}

impl DecryptedKeySlot {
    pub fn kind(&self) -> VaultCompartmentKind {
        match self.compartment_kind {
            2 => VaultCompartmentKind::Decoy,
            _ => VaultCompartmentKind::Real,
        }
    }
}

/// Encrypted envelope header stored per row in `records.header_ct`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordHeader {
    pub dek: [u8; 32],
    pub record_type: RecordType,
    pub schema_version: u16,
    pub created_at_ms: i64,
    /// When `Some`, `dek` is NOT plaintext — it is wrapped with the DoubleLockSlot's KEK
    /// inside `wrapped_dek`, and `dek` holds zeroes!
    pub double_lock_id: Option<Uuid>,
    pub wrapped_dek: Option<Vec<u8>>,
}

/// Raw unencrypted metadata stored in `vault_header` (contains ZERO user data).
#[derive(Debug, Clone)]
pub struct VaultHeaderRow {
    pub format_version: u16,
    pub kdf_params: KdfParams,
    pub slots_blob: Vec<u8>,
    pub has_hardware_pepper: bool,
}

/// Raw decrypted row returned when scanning a vault compartment.
pub struct RawDecryptedRecord {
    pub id: Uuid,
    pub header: RecordHeader,
    /// `None` if this record is protected by a Double-Lock that hasn't been unlocked yet.
    pub payload_json: Option<Zeroizing<Vec<u8>>>,
    pub raw_payload_ct: Vec<u8>,
}

/// Zero-Leak SQLite opaque blob store (`vault.cxdb`).
///
/// Enforces:
/// - `PRAGMA secure_delete = ON` (overwrites freed pages with zeroes)
/// - `PRAGMA temp_store = MEMORY` (no temporary files on disk)
/// - `PRAGMA journal_mode = WAL` + `wal_checkpoint(TRUNCATE)` on lock
/// - Zero plaintext columns, zero FTS5 tables.
pub struct ZeroLeakStore {
    conn: Connection,
}

impl ZeroLeakStore {
    /// Opens or creates the SQLite database file and applies zero-leak pragmas.
    pub fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open(path)?;
        Self::configure_and_init(conn)
    }

    /// Opens an in-memory SQLite store (useful for ephemeral dry-run / testing).
    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        Self::configure_and_init(conn)
    }

    fn configure_and_init(conn: Connection) -> Result<Self> {
        conn.execute_batch(
            "
            PRAGMA secure_delete = ON;
            PRAGMA temp_store = MEMORY;
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = FULL;
            PRAGMA foreign_keys = OFF;

            CREATE TABLE IF NOT EXISTS vault_header (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                magic BLOB NOT NULL,
                format_version INTEGER NOT NULL,
                salt BLOB NOT NULL,
                kdf_m_kib INTEGER NOT NULL,
                kdf_t INTEGER NOT NULL,
                kdf_p INTEGER NOT NULL,
                slots_blob BLOB NOT NULL,
                hw_pepper_hint INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS records (
                id BLOB PRIMARY KEY NOT NULL,
                routing_tag BLOB NOT NULL,
                header_ct BLOB NOT NULL,
                payload_ct BLOB NOT NULL,
                cipher_hash BLOB NOT NULL,
                sync_epoch INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_records_routing_tag ON records(routing_tag);

            CREATE TABLE IF NOT EXISTS attachment_chunks (
                attachment_id BLOB NOT NULL,
                chunk_index INTEGER NOT NULL,
                routing_tag BLOB NOT NULL,
                chunk_ct BLOB NOT NULL,
                PRIMARY KEY (attachment_id, chunk_index)
            );
            ",
        )?;
        Ok(Self { conn })
    }

    /// Forces WAL checkpoint truncation so no stale frames remain outside the main DB file.
    pub fn checkpoint_and_scrub_wal(&self) -> Result<()> {
        let _ = self.conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        Ok(())
    }

    /// Returns `true` if `vault_header` has already been initialized.
    pub fn is_initialized(&self) -> Result<bool> {
        let count: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM vault_header WHERE id = 1", [], |r| {
                r.get(0)
            })?;
        Ok(count > 0)
    }

    /// Reads the opaque `vault_header` row.
    pub fn read_header(&self) -> Result<VaultHeaderRow> {
        let row = self
            .conn
            .query_row(
                "SELECT magic, format_version, salt, kdf_m_kib, kdf_t, kdf_p, slots_blob, hw_pepper_hint
                 FROM vault_header WHERE id = 1",
                [],
                |r| {
                    let magic: Vec<u8> = r.get(0)?;
                    let format_version: u16 = r.get(1)?;
                    let salt: Vec<u8> = r.get(2)?;
                    let m: u32 = r.get(3)?;
                    let t: u32 = r.get(4)?;
                    let p: u32 = r.get(5)?;
                    let slots_blob: Vec<u8> = r.get(6)?;
                    let hw_hint: i64 = r.get(7)?;
                    Ok((magic, format_version, salt, m, t, p, slots_blob, hw_hint))
                },
            )
            .optional()?
            .ok_or(CryptexError::VaultNotFound)?;

        if row.0.as_slice() != VAULT_MAGIC {
            return Err(CryptexError::InvalidEnvelope(
                "vault header magic mismatch".to_string(),
            ));
        }
        if row.2.len() != 32 {
            return Err(CryptexError::InvalidEnvelope(
                "vault header salt must be 32 bytes".to_string(),
            ));
        }
        if row.6.len() != KEY_SLOT_COUNT * KEY_SLOT_BYTES {
            return Err(CryptexError::InvalidEnvelope(
                "vault key slot table corrupted".to_string(),
            ));
        }
        let mut salt = [0u8; 32];
        salt.copy_from_slice(&row.2);

        Ok(VaultHeaderRow {
            format_version: row.1,
            kdf_params: KdfParams {
                m_cost_kib: row.3,
                t_cost: row.4,
                p_cost: row.5,
                salt,
            },
            slots_blob: row.6,
            has_hardware_pepper: row.7 != 0,
        })
    }

    /// Initializes a brand-new vault with 4 fixed-size key slots (slot 0 = Real, slots 1..3 = CSPRNG chaff).
    pub fn initialize_vault(
        &self,
        passphrase: &[u8],
        hardware_pepper: Option<&[u8]>,
        kdf_params: &KdfParams,
        profile: KdfProfile,
    ) -> Result<(Uuid, VaultKeySet)> {
        if self.is_initialized()? {
            return Err(CryptexError::VaultAlreadyExists);
        }

        let slot_kek = derive_kek_argon2id(passphrase, hardware_pepper, kdf_params, profile)?;
        let master_key = generate_random_key_256();
        let slot_id = Uuid::new_v4();

        // Fill all 4 slots with CSPRNG chaff so inactive slots are indistinguishable from active ones.
        let mut slots_blob = vec![0u8; KEY_SLOT_COUNT * KEY_SLOT_BYTES];
        OsRng.fill_bytes(&mut slots_blob);

        let encoded_slot = encode_key_slot(
            0,
            &slot_kek,
            &DecryptedKeySlot {
                slot_id: *slot_id.as_bytes(),
                compartment_kind: 1,
                master_key: *master_key,
            },
        )?;
        slots_blob[..KEY_SLOT_BYTES].copy_from_slice(&encoded_slot);

        self.conn.execute(
            "INSERT INTO vault_header (id, magic, format_version, salt, kdf_m_kib, kdf_t, kdf_p, slots_blob, hw_pepper_hint)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                VAULT_MAGIC.as_slice(),
                VAULT_FORMAT_VERSION,
                kdf_params.salt.as_slice(),
                kdf_params.m_cost_kib,
                kdf_params.t_cost,
                kdf_params.p_cost,
                slots_blob.as_slice(),
                i64::from(hardware_pepper.is_some()),
            ],
        )?;

        Ok((slot_id, VaultKeySet::from_master_key(*master_key)))
    }

    /// Installs or replaces the Decoy / Duress Vault key slot (slot index 1) without
    /// changing the total size of `slots_blob` or exposing any plaintext indicator.
    pub fn install_decoy_slot(
        &self,
        decoy_passphrase: &[u8],
        hardware_pepper: Option<&[u8]>,
        profile: KdfProfile,
    ) -> Result<(Uuid, VaultKeySet)> {
        let mut header = self.read_header()?;
        let decoy_kek =
            derive_kek_argon2id(decoy_passphrase, hardware_pepper, &header.kdf_params, profile)?;
        let decoy_master_key = generate_random_key_256();
        let decoy_slot_id = Uuid::new_v4();

        let encoded_slot = encode_key_slot(
            1,
            &decoy_kek,
            &DecryptedKeySlot {
                slot_id: *decoy_slot_id.as_bytes(),
                compartment_kind: 2,
                master_key: *decoy_master_key,
            },
        )?;
        let offset = KEY_SLOT_BYTES;
        header.slots_blob[offset..offset + KEY_SLOT_BYTES].copy_from_slice(&encoded_slot);

        self.conn.execute(
            "UPDATE vault_header SET slots_blob = ?1 WHERE id = 1",
            params![header.slots_blob.as_slice()],
        )?;

        Ok((decoy_slot_id, VaultKeySet::from_master_key(*decoy_master_key)))
    }

    /// Attempts to unlock any valid slot in the fixed 4-slot table using `passphrase`.
    /// Transparently returns either the Real Vault or the Decoy Vault depending on which slot authenticates.
    pub fn unlock_slot(
        &self,
        passphrase: &[u8],
        hardware_pepper: Option<&[u8]>,
        profile: KdfProfile,
    ) -> Result<(Uuid, VaultCompartmentKind, VaultKeySet, VaultHeaderRow)> {
        let header = self.read_header()?;
        let candidate_kek =
            derive_kek_argon2id(passphrase, hardware_pepper, &header.kdf_params, profile)?;

        for slot_idx in 0..KEY_SLOT_COUNT {
            let start = slot_idx * KEY_SLOT_BYTES;
            let slot_slice = &header.slots_blob[start..start + KEY_SLOT_BYTES];
            if let Ok(mut decrypted) = decode_key_slot(slot_idx as u8, &candidate_kek, slot_slice) {
                let slot_id = Uuid::from_bytes(decrypted.slot_id);
                let kind = decrypted.kind();
                let keyset = VaultKeySet::from_master_key(decrypted.master_key);
                decrypted.zeroize();
                return Ok((slot_id, kind, keyset, header));
            }
        }

        Err(CryptexError::InvalidPassphrase)
    }

    /// Encrypts and persists a record into `records` with a fresh random 256-bit DEK,
    /// strict AAD `(UUID, RecordType, schema_version, created_at_ms)`, and bucket padding.
    #[allow(clippy::too_many_arguments)]
    pub fn put_encrypted_record(
        &self,
        slot_id: &Uuid,
        keyset: &VaultKeySet,
        record_id: &Uuid,
        record_type: RecordType,
        created_at_ms: i64,
        plaintext_json: &[u8],
        double_lock: Option<(Uuid, &[u8; 32])>,
    ) -> Result<()> {
        let dek = generate_random_key_256();
        let payload_aad =
            build_record_aad(record_id, record_type, CURRENT_SCHEMA_VERSION, created_at_ms);
        let padded = Zeroizing::new(pad_to_bucket(plaintext_json));
        let payload_ct = encrypt_xchacha20(&dek, &padded, &payload_aad)?;

        let header = match double_lock {
            Some((dl_id, dl_kek)) => {
                // Wrap record DEK with the independent Double-Lock KEK.
                let dl_aad = build_double_lock_dek_aad(&dl_id, record_id);
                let wrapped_dek = encrypt_xchacha20(dl_kek, &*dek, &dl_aad)?;
                RecordHeader {
                    dek: [0u8; 32],
                    record_type,
                    schema_version: CURRENT_SCHEMA_VERSION,
                    created_at_ms,
                    double_lock_id: Some(dl_id),
                    wrapped_dek: Some(wrapped_dek),
                }
            }
            None => RecordHeader {
                dek: *dek,
                record_type,
                schema_version: CURRENT_SCHEMA_VERSION,
                created_at_ms,
                double_lock_id: None,
                wrapped_dek: None,
            },
        };

        let header_bytes = Zeroizing::new(serde_json::to_vec(&header)?);
        let header_aad = build_header_aad(slot_id, record_id);
        let header_ct = encrypt_xchacha20(&keyset.header_key, &header_bytes, &header_aad)?;

        let routing_tag = keyset.compute_routing_tag(record_id.as_bytes());
        let cipher_hash = compute_cipher_hash(&header_ct, &payload_ct);
        let sync_epoch = chrono::Utc::now().timestamp_millis();

        self.conn.execute(
            "INSERT OR REPLACE INTO records (id, routing_tag, header_ct, payload_ct, cipher_hash, sync_epoch)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                record_id.as_bytes().as_slice(),
                routing_tag.as_slice(),
                header_ct.as_slice(),
                payload_ct.as_slice(),
                cipher_hash.as_slice(),
                sync_epoch,
            ],
        )?;

        Ok(())
    }

    /// Loads and decrypts all records belonging to the unlocked compartment (`slot_id` + `keyset`).
    ///
    /// Records from another compartment (e.g. Real records when unlocked as Decoy) fail
    /// `routing_tag` matching and are silently skipped — never leaked.
    pub fn load_compartment_records(
        &self,
        slot_id: &Uuid,
        keyset: &VaultKeySet,
        unlocked_double_locks: &std::collections::HashMap<Uuid, Zeroizing<[u8; 32]>>,
    ) -> Result<Vec<RawDecryptedRecord>> {
        let mut stmt = self.conn.prepare(
            "SELECT id, routing_tag, header_ct, payload_ct, cipher_hash FROM records",
        )?;
        let rows = stmt.query_map([], |r| {
            let id: Vec<u8> = r.get(0)?;
            let routing_tag: Vec<u8> = r.get(1)?;
            let header_ct: Vec<u8> = r.get(2)?;
            let payload_ct: Vec<u8> = r.get(3)?;
            let cipher_hash: Vec<u8> = r.get(4)?;
            Ok((id, routing_tag, header_ct, payload_ct, cipher_hash))
        })?;

        let mut results = Vec::new();
        for row_res in rows {
            let (id_bytes, routing_tag, header_ct, payload_ct, cipher_hash) = row_res?;
            if id_bytes.len() != 16 || routing_tag.len() != 16 || cipher_hash.len() != 32 {
                continue;
            }
            let mut id_arr = [0u8; 16];
            id_arr.copy_from_slice(&id_bytes);
            let expected_tag = keyset.compute_routing_tag(&id_arr);

            // Constant-time compartment membership check (silently ignores other vaults' rows).
            if expected_tag.ct_eq(routing_tag.as_slice()).unwrap_u8() != 1 {
                continue;
            }

            // Verify record hash integrity before decryption.
            let computed_hash = compute_cipher_hash(&header_ct, &payload_ct);
            if computed_hash.ct_eq(cipher_hash.as_slice()).unwrap_u8() != 1 {
                return Err(CryptexError::AuthenticationFailed);
            }

            let record_id = Uuid::from_bytes(id_arr);
            let header_aad = build_header_aad(slot_id, &record_id);
            let header_pt = decrypt_xchacha20(&keyset.header_key, &header_ct, &header_aad)?;
            let header: RecordHeader = serde_json::from_slice(&header_pt)?;

            let payload_json = match header.double_lock_id {
                None => {
                    let payload_aad = build_record_aad(
                        &record_id,
                        header.record_type,
                        header.schema_version,
                        header.created_at_ms,
                    );
                    let padded_pt = decrypt_xchacha20(&header.dek, &payload_ct, &payload_aad)?;
                    Some(unpad_from_bucket(&padded_pt)?)
                }
                Some(dl_id) => {
                    if let (Some(dl_kek), Some(wrapped_dek)) =
                        (unlocked_double_locks.get(&dl_id), header.wrapped_dek.as_ref())
                    {
                        let dek = unwrap_double_lock_dek(dl_kek, &dl_id, &record_id, wrapped_dek)?;
                        let payload_aad = build_record_aad(
                            &record_id,
                            header.record_type,
                            header.schema_version,
                            header.created_at_ms,
                        );
                        let padded_pt = decrypt_xchacha20(&dek, &payload_ct, &payload_aad)?;
                        Some(unpad_from_bucket(&padded_pt)?)
                    } else {
                        None
                    }
                }
            };

            results.push(RawDecryptedRecord {
                id: record_id,
                header,
                payload_json,
                raw_payload_ct: payload_ct,
            });
        }

        Ok(results)
    }

    /// Securely deletes a record from `records` (triggers SQLite `secure_delete = ON` zero-overwrite).
    pub fn zero_wipe_record(&self, keyset: &VaultKeySet, record_id: &Uuid) -> Result<()> {
        let routing_tag = keyset.compute_routing_tag(record_id.as_bytes());
        self.conn.execute(
            "DELETE FROM records WHERE id = ?1 AND routing_tag = ?2",
            params![record_id.as_bytes().as_slice(), routing_tag.as_slice()],
        )?;
        Ok(())
    }

    /// Streams and encrypts attachment bytes in 64 KiB chunks with per-chunk derived keys & AAD.
    pub fn store_attachment_chunks(
        &self,
        keyset: &VaultKeySet,
        attachment_id: &Uuid,
        file_dek: &[u8; 32],
        plaintext_bytes: &[u8],
    ) -> Result<u32> {
        let routing_tag = keyset.compute_routing_tag(attachment_id.as_bytes());
        let total_chunks = if plaintext_bytes.is_empty() {
            1
        } else {
            plaintext_bytes.len().div_ceil(ATTACHMENT_CHUNK_SIZE)
        };

        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "DELETE FROM attachment_chunks WHERE attachment_id = ?1",
            params![attachment_id.as_bytes().as_slice()],
        )?;

        for chunk_idx in 0..total_chunks {
            let start = chunk_idx * ATTACHMENT_CHUNK_SIZE;
            let end = (start + ATTACHMENT_CHUNK_SIZE).min(plaintext_bytes.len());
            let slice = if plaintext_bytes.is_empty() {
                &[][..]
            } else {
                &plaintext_bytes[start..end]
            };
            let is_final = chunk_idx + 1 == total_chunks;
            let chunk_ct = encrypt_attachment_chunk(
                file_dek,
                attachment_id,
                chunk_idx as u32,
                is_final,
                slice,
            )?;
            tx.execute(
                "INSERT INTO attachment_chunks (attachment_id, chunk_index, routing_tag, chunk_ct)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    attachment_id.as_bytes().as_slice(),
                    chunk_idx as u32,
                    routing_tag.as_slice(),
                    chunk_ct.as_slice(),
                ],
            )?;
        }
        tx.commit()?;
        Ok(total_chunks as u32)
    }

    /// Reads and authenticates all chunks of an attachment strictly into RAM (`Zeroizing<Vec<u8>>`).
    pub fn load_attachment_bytes(
        &self,
        keyset: &VaultKeySet,
        attachment_id: &Uuid,
        file_dek: &[u8; 32],
        expected_chunks: u32,
    ) -> Result<Zeroizing<Vec<u8>>> {
        let routing_tag = keyset.compute_routing_tag(attachment_id.as_bytes());
        let mut stmt = self.conn.prepare(
            "SELECT chunk_index, chunk_ct FROM attachment_chunks
             WHERE attachment_id = ?1 AND routing_tag = ?2
             ORDER BY chunk_index ASC",
        )?;

        let rows: Vec<(u32, Vec<u8>)> = stmt
            .query_map(
                params![attachment_id.as_bytes().as_slice(), routing_tag.as_slice()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        if rows.len() as u32 != expected_chunks {
            return Err(CryptexError::AuthenticationFailed);
        }

        let mut output = Zeroizing::new(Vec::new());
        for (idx, (stored_idx, chunk_ct)) in rows.into_iter().enumerate() {
            if stored_idx != idx as u32 {
                return Err(CryptexError::AuthenticationFailed);
            }
            let is_final = stored_idx + 1 == expected_chunks;
            let pt_chunk =
                decrypt_attachment_chunk(file_dek, attachment_id, stored_idx, is_final, &chunk_ct)?;
            output.extend_from_slice(&pt_chunk);
        }

        Ok(output)
    }

    /// Deletes all encrypted chunks for an attachment (Zero-Wipe via `secure_delete = ON`).
    pub fn zero_wipe_attachment(&self, keyset: &VaultKeySet, attachment_id: &Uuid) -> Result<()> {
        let routing_tag = keyset.compute_routing_tag(attachment_id.as_bytes());
        self.conn.execute(
            "DELETE FROM attachment_chunks WHERE attachment_id = ?1 AND routing_tag = ?2",
            params![attachment_id.as_bytes().as_slice(), routing_tag.as_slice()],
        )?;
        Ok(())
    }

    /// Exports ONLY opaque ciphertext rows belonging to the active compartment for
    /// Zero-Knowledge sync (local folder / iCloud / Drive / WebDAV / Syncthing).
    pub fn export_ciphertext_sync_bundle(
        &self,
        keyset: &VaultKeySet,
    ) -> Result<CiphertextSyncBundle> {
        let mut records = Vec::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT id, routing_tag, header_ct, payload_ct, cipher_hash, sync_epoch FROM records",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, Vec<u8>>(0)?,
                    r.get::<_, Vec<u8>>(1)?,
                    r.get::<_, Vec<u8>>(2)?,
                    r.get::<_, Vec<u8>>(3)?,
                    r.get::<_, Vec<u8>>(4)?,
                    r.get::<_, i64>(5)?,
                ))
            })?;

            for row in rows {
                let (id_b, tag_b, header_ct, payload_ct, hash_b, sync_epoch) = row?;
                if id_b.len() != 16 || tag_b.len() != 16 || hash_b.len() != 32 {
                    continue;
                }
                let mut id = [0u8; 16];
                id.copy_from_slice(&id_b);
                let expected = keyset.compute_routing_tag(&id);
                if expected.ct_eq(tag_b.as_slice()).unwrap_u8() != 1 {
                    continue;
                }
                let mut routing_tag = [0u8; 16];
                routing_tag.copy_from_slice(&tag_b);
                let mut cipher_hash = [0u8; 32];
                cipher_hash.copy_from_slice(&hash_b);

                records.push(OpaqueSyncRecord {
                    id,
                    routing_tag,
                    header_ct,
                    payload_ct,
                    cipher_hash,
                    sync_epoch,
                });
            }
        }

        let mut chunks = Vec::new();
        {
            let mut stmt = self.conn.prepare(
                "SELECT attachment_id, chunk_index, routing_tag, chunk_ct FROM attachment_chunks",
            )?;
            let rows = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, Vec<u8>>(0)?,
                    r.get::<_, u32>(1)?,
                    r.get::<_, Vec<u8>>(2)?,
                    r.get::<_, Vec<u8>>(3)?,
                ))
            })?;

            for row in rows {
                let (att_b, chunk_index, tag_b, chunk_ct) = row?;
                if att_b.len() != 16 || tag_b.len() != 16 {
                    continue;
                }
                let mut attachment_id = [0u8; 16];
                attachment_id.copy_from_slice(&att_b);
                let expected = keyset.compute_routing_tag(&attachment_id);
                if expected.ct_eq(tag_b.as_slice()).unwrap_u8() != 1 {
                    continue;
                }
                let mut routing_tag = [0u8; 16];
                routing_tag.copy_from_slice(&tag_b);

                chunks.push(OpaqueSyncChunk {
                    attachment_id,
                    chunk_index,
                    routing_tag,
                    chunk_ct,
                });
            }
        }

        let bundle_hash = compute_sync_bundle_hash(&records, &chunks);
        Ok(CiphertextSyncBundle {
            format_version: 1,
            bundle_hash,
            records,
            chunks,
        })
    }

    /// Merges an incoming Ciphertext-Only sync bundle into the local SQLite database
    /// after verifying integrity hashes and compartment routing tags (LWW by `sync_epoch`).
    pub fn import_ciphertext_sync_bundle(
        &self,
        keyset: &VaultKeySet,
        bundle: &CiphertextSyncBundle,
    ) -> Result<usize> {
        let computed = compute_sync_bundle_hash(&bundle.records, &bundle.chunks);
        if computed.ct_eq(&bundle.bundle_hash).unwrap_u8() != 1 {
            return Err(CryptexError::AuthenticationFailed);
        }

        let tx = self.conn.unchecked_transaction()?;
        let mut applied = 0usize;

        for rec in &bundle.records {
            let expected_tag = keyset.compute_routing_tag(&rec.id);
            if expected_tag.ct_eq(&rec.routing_tag).unwrap_u8() != 1 {
                continue;
            }
            let expected_hash = compute_cipher_hash(&rec.header_ct, &rec.payload_ct);
            if expected_hash.ct_eq(&rec.cipher_hash).unwrap_u8() != 1 {
                return Err(CryptexError::AuthenticationFailed);
            }

            let existing_epoch: Option<i64> = tx
                .query_row(
                    "SELECT sync_epoch FROM records WHERE id = ?1",
                    params![rec.id.as_slice()],
                    |r| r.get(0),
                )
                .optional()?;

            if existing_epoch.map_or(true, |e| rec.sync_epoch > e) {
                tx.execute(
                    "INSERT OR REPLACE INTO records (id, routing_tag, header_ct, payload_ct, cipher_hash, sync_epoch)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![
                        rec.id.as_slice(),
                        rec.routing_tag.as_slice(),
                        rec.header_ct.as_slice(),
                        rec.payload_ct.as_slice(),
                        rec.cipher_hash.as_slice(),
                        rec.sync_epoch,
                    ],
                )?;
                applied += 1;
            }
        }

        for chunk in &bundle.chunks {
            let expected_tag = keyset.compute_routing_tag(&chunk.attachment_id);
            if expected_tag.ct_eq(&chunk.routing_tag).unwrap_u8() != 1 {
                continue;
            }
            tx.execute(
                "INSERT OR REPLACE INTO attachment_chunks (attachment_id, chunk_index, routing_tag, chunk_ct)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    chunk.attachment_id.as_slice(),
                    chunk.chunk_index,
                    chunk.routing_tag.as_slice(),
                    chunk.chunk_ct.as_slice(),
                ],
            )?;
        }

        tx.commit()?;
        Ok(applied)
    }
}

fn encode_key_slot(
    slot_idx: u8,
    slot_kek: &[u8; 32],
    slot: &DecryptedKeySlot,
) -> Result<[u8; KEY_SLOT_BYTES]> {
    // Fixed inner plaintext size: KEY_SLOT_BYTES - 24 (nonce) - 16 (tag) = 216 bytes
    // Binary layout: [magic 4B "KSL1" | slot_id 16B | compartment_kind 1B | master_key 32B | CSPRNG pad 163B]
    const INNER_LEN: usize = KEY_SLOT_BYTES - 24 - 16;
    let mut padded = Zeroizing::new(vec![0u8; INNER_LEN]);
    OsRng.fill_bytes(&mut padded[53..]);
    padded[0..4].copy_from_slice(b"KSL1");
    padded[4..20].copy_from_slice(&slot.slot_id);
    padded[20] = slot.compartment_kind;
    padded[21..53].copy_from_slice(&slot.master_key);

    let aad = build_slot_aad(slot_idx);
    let ct = encrypt_xchacha20(slot_kek, &padded, &aad)?;
    if ct.len() != KEY_SLOT_BYTES {
        return Err(CryptexError::InvalidEnvelope(
            "encoded key slot length mismatch".to_string(),
        ));
    }
    let mut out = [0u8; KEY_SLOT_BYTES];
    out.copy_from_slice(&ct);
    Ok(out)
}

fn decode_key_slot(
    slot_idx: u8,
    slot_kek: &[u8; 32],
    slot_bytes: &[u8],
) -> Result<DecryptedKeySlot> {
    let aad = build_slot_aad(slot_idx);
    let pt = decrypt_xchacha20(slot_kek, slot_bytes, &aad)?;
    if pt.len() < 53 || &pt[0..4] != b"KSL1" {
        return Err(CryptexError::InvalidPassphrase);
    }
    let mut slot_id = [0u8; 16];
    slot_id.copy_from_slice(&pt[4..20]);
    let compartment_kind = pt[20];
    let mut master_key = [0u8; 32];
    master_key.copy_from_slice(&pt[21..53]);
    Ok(DecryptedKeySlot {
        slot_id,
        compartment_kind,
        master_key,
    })
}

fn build_slot_aad(slot_idx: u8) -> [u8; 13] {
    let mut aad = [0u8; 13];
    aad[..12].copy_from_slice(b"CXN-SLOT-V01");
    aad[12] = slot_idx;
    aad
}

pub fn build_double_lock_dek_aad(double_lock_id: &Uuid, record_id: &Uuid) -> Vec<u8> {
    let mut aad = Vec::with_capacity(44);
    aad.extend_from_slice(b"CXN-DLK-V001");
    aad.extend_from_slice(double_lock_id.as_bytes());
    aad.extend_from_slice(record_id.as_bytes());
    aad
}

pub fn unwrap_double_lock_dek(
    dl_kek: &[u8; 32],
    double_lock_id: &Uuid,
    record_id: &Uuid,
    wrapped_dek: &[u8],
) -> Result<Zeroizing<[u8; 32]>> {
    let aad = build_double_lock_dek_aad(double_lock_id, record_id);
    let raw = decrypt_xchacha20(dl_kek, wrapped_dek, &aad)?;
    if raw.len() != 32 {
        return Err(CryptexError::AuthenticationFailed);
    }
    let mut dek = Zeroizing::new([0u8; 32]);
    dek.copy_from_slice(&raw);
    Ok(dek)
}

fn compute_cipher_hash(header_ct: &[u8], payload_ct: &[u8]) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"CXN-REC-HASH-V1");
    hasher.update(&(header_ct.len() as u64).to_le_bytes());
    hasher.update(header_ct);
    hasher.update(&(payload_ct.len() as u64).to_le_bytes());
    hasher.update(payload_ct);
    *hasher.finalize().as_bytes()
}

fn compute_sync_bundle_hash(
    records: &[OpaqueSyncRecord],
    chunks: &[OpaqueSyncChunk],
) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"CXN-SYNC-BUNDLE-V1");
    hasher.update(&(records.len() as u64).to_le_bytes());
    for r in records {
        hasher.update(&r.id);
        hasher.update(&r.routing_tag);
        hasher.update(&r.cipher_hash);
        hasher.update(&r.sync_epoch.to_le_bytes());
    }
    hasher.update(&(chunks.len() as u64).to_le_bytes());
    for c in chunks {
        hasher.update(&c.attachment_id);
        hasher.update(&c.chunk_index.to_le_bytes());
        hasher.update(&c.routing_tag);
        hasher.update(&(c.chunk_ct.len() as u64).to_le_bytes());
        hasher.update(&c.chunk_ct);
    }
    *hasher.finalize().as_bytes()
}
