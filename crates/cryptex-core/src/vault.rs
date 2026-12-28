use std::collections::HashMap;
use std::path::Path;

use base64::Engine;
use chrono::Utc;
use uuid::Uuid;
use zeroize::Zeroizing;

use crate::aead::{decrypt_xchacha20, encrypt_xchacha20};
use crate::error::{CryptexError, Result};
use crate::kdf::{
    derive_kek_argon2id, generate_random_key_256, KdfParams, KdfProfile, VaultKeySet,
};
use crate::models::{
    AttachmentMeta, BacklinkRef, BackupVerificationReport, CalendarEvent, CiphertextSyncBundle,
    DoubleLockSlot, EventPriority, LockedNoteStub, Note, NoteVersion, Notebook, RecordType,
    RecurrenceRule, SearchHit, Section, VaultCompartmentKind, VaultSettings, VaultStatus,
};
use crate::pq_backup::{
    export_pq_backup, import_pq_backup, verify_pq_backup_dry_run, SnapshotAttachment,
    VaultSnapshot, PQ_CIPHER_SUITE,
};
use crate::search::{extract_wikilinks, RamSearchIndex};
use crate::storage::ZeroLeakStore;

struct ActiveSession {
    slot_id: Uuid,
    compartment_kind: VaultCompartmentKind,
    keyset: VaultKeySet,
    kdf_m_kib: u32,
    kdf_t: u32,
    kdf_p: u32,
    has_hardware_pepper: bool,
    settings: VaultSettings,
    notebooks: HashMap<Uuid, Notebook>,
    sections: HashMap<Uuid, Section>,
    notes: HashMap<Uuid, Note>,
    locked_notes: HashMap<Uuid, LockedNoteStub>,
    versions: HashMap<Uuid, NoteVersion>,
    events: HashMap<Uuid, CalendarEvent>,
    attachments: HashMap<Uuid, AttachmentMeta>,
    double_lock_slots: HashMap<Uuid, DoubleLockSlot>,
    /// Unlocked secondary passphrases held strictly in RAM and zeroized on lock.
    unlocked_double_locks: HashMap<Uuid, Zeroizing<[u8; 32]>>,
    search_index: RamSearchIndex,
}

impl ActiveSession {
    fn clear_ram(&mut self) {
        self.search_index.purge();
        self.unlocked_double_locks.clear();
        self.notebooks.clear();
        self.sections.clear();
        self.notes.clear();
        self.locked_notes.clear();
        self.versions.clear();
        self.events.clear();
        self.attachments.clear();
        self.double_lock_slots.clear();
    }
}

/// High-level Zero-Knowledge Vault Engine.
///
/// Manages SQLite opaque storage, Argon2id key slots, Real/Decoy plausible deniability,
/// Double-Lock compartments, In-RAM search index, Encrypted Calendar, Version History,
/// Streaming Attachments, Post-Quantum `.cxnotes.pq` backups, and Ciphertext-Only Sync.
pub struct CryptexVault {
    store: ZeroLeakStore,
    profile: KdfProfile,
    session: Option<ActiveSession>,
}

impl Drop for CryptexVault {
    fn drop(&mut self) {
        self.lock();
    }
}

impl CryptexVault {
    /// Opens an existing or new vault database file at `path`.
    pub fn open(path: &Path, profile: KdfProfile) -> Result<Self> {
        let store = ZeroLeakStore::open(path)?;
        Ok(Self {
            store,
            profile,
            session: None,
        })
    }

    /// Opens an in-memory vault (for unit tests or ephemeral workspaces).
    pub fn open_in_memory(profile: KdfProfile) -> Result<Self> {
        let store = ZeroLeakStore::open_in_memory()?;
        Ok(Self {
            store,
            profile,
            session: None,
        })
    }

    pub fn is_initialized(&self) -> Result<bool> {
        self.store.is_initialized()
    }

    pub fn is_unlocked(&self) -> bool {
        self.session.is_some()
    }

    /// Returns sanitized status metadata (never reveals whether a Decoy vault exists).
    pub fn status(&self) -> Result<VaultStatus> {
        let initialized = self.store.is_initialized()?;
        let (pq_live_verified, pq_fingerprint, biometric_enabled) = if initialized {
            self.store.verify_pq_vault_seal().unwrap_or((false, None, false))
        } else {
            (false, None, false)
        };
        match &self.session {
            Some(s) => Ok(VaultStatus {
                initialized,
                unlocked: true,
                has_hardware_pepper: s.has_hardware_pepper,
                biometric_enabled,
                pq_live_verified,
                pq_fingerprint,
                kdf_m_kib: s.kdf_m_kib,
                kdf_t: s.kdf_t,
                kdf_p: s.kdf_p,
                notebook_count: s.notebooks.len(),
                note_count: s.notes.values().filter(|n| !n.is_trashed).count(),
                event_count: s.events.len(),
                locked_note_count: s.locked_notes.len(),
                pq_suite: PQ_CIPHER_SUITE.to_string(),
            }),
            None => {
                let (has_hw, m, t, p) = if initialized {
                    let h = self.store.read_header()?;
                    (
                        h.has_hardware_pepper,
                        h.kdf_params.m_cost_kib,
                        h.kdf_params.t_cost,
                        h.kdf_params.p_cost,
                    )
                } else {
                    let def = KdfParams::for_profile(self.profile);
                    (false, def.m_cost_kib, def.t_cost, def.p_cost)
                };
                Ok(VaultStatus {
                    initialized,
                    unlocked: false,
                    has_hardware_pepper: has_hw,
                    biometric_enabled,
                    pq_live_verified,
                    pq_fingerprint,
                    kdf_m_kib: m,
                    kdf_t: t,
                    kdf_p: p,
                    notebook_count: 0,
                    note_count: 0,
                    event_count: 0,
                    locked_note_count: 0,
                    pq_suite: PQ_CIPHER_SUITE.to_string(),
                })
            }
        }
    }

    /// Creates and immediately unlocks a brand-new encrypted vault with a default starter notebook
    /// and a live NIST FIPS 203 ML-KEM-1024 + NIST FIPS 204 ML-DSA-87 vault seal.
    pub fn create_vault(
        &mut self,
        passphrase: &[u8],
        hardware_pepper: Option<&[u8]>,
        custom_kdf: Option<KdfParams>,
    ) -> Result<VaultStatus> {
        let kdf_params = custom_kdf.unwrap_or_else(|| KdfParams::for_profile(self.profile));
        let (slot_id, keyset) =
            self.store
                .initialize_vault(passphrase, hardware_pepper, &kdf_params, self.profile)?;
        let _ = self.store.create_pq_vault_seal(&kdf_params)?;

        let session = ActiveSession {
            slot_id,
            compartment_kind: VaultCompartmentKind::Real,
            keyset,
            kdf_m_kib: kdf_params.m_cost_kib,
            kdf_t: kdf_params.t_cost,
            kdf_p: kdf_params.p_cost,
            has_hardware_pepper: hardware_pepper.is_some(),
            settings: VaultSettings::default(),
            notebooks: HashMap::new(),
            sections: HashMap::new(),
            notes: HashMap::new(),
            locked_notes: HashMap::new(),
            versions: HashMap::new(),
            events: HashMap::new(),
            attachments: HashMap::new(),
            double_lock_slots: HashMap::new(),
            unlocked_double_locks: HashMap::new(),
            search_index: RamSearchIndex::new(),
        };
        self.session = Some(session);

        // Persist default settings + starter notebook & welcome note encrypted on disk.
        self.save_settings(VaultSettings::default())?;
        let nb = self.create_notebook(
            "Bóveda Personal".to_string(),
            "shield".to_string(),
            "#10F5A0".to_string(),
            Some("obsidian-mesh".to_string()),
        )?;
        let sec = self.create_section(
            nb.id,
            "Inicio".to_string(),
            "sparkles".to_string(),
            "#10F5A0".to_string(),
        )?;
        self.create_note(
            nb.id,
            Some(sec.id),
            None,
            "Bienvenido a CryptexNotes".to_string(),
            "{\"type\":\"doc\",\"content\":[{\"type\":\"heading\",\"attrs\":{\"level\":2},\"content\":[{\"type\":\"text\",\"text\":\"Bóveda Zero-Knowledge Post-Cuántica activa\"}]},{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Cada nota, evento de calendario, boceto y adjunto se cifra con su propia DEK aleatoria de 256 bits (XChaCha20-Poly1305) y respaldo ML-KEM-1024 + ML-DSA-87.\"}]}]}".to_string(),
            "Bóveda Zero-Knowledge Post-Cuántica activa. Cada nota, evento de calendario, boceto y adjunto se cifra con su propia DEK aleatoria de 256 bits (XChaCha20-Poly1305) y respaldo ML-KEM-1024 + ML-DSA-87.".to_string(),
            vec!["cryptex/inicio".to_string()],
            None,
            None,
        )?;

        self.status()
    }

    /// Configures a Decoy / Duress Vault (Modo Coacción) with an independent passphrase and
    /// realistic benign notes. Does NOT leak its existence in disk layout or header size.
    pub fn configure_decoy_vault(
        &mut self,
        decoy_passphrase: &[u8],
        hardware_pepper: Option<&[u8]>,
        benign_notes: Vec<(String, String)>,
    ) -> Result<()> {
        if self.session.is_none() {
            return Err(CryptexError::VaultLocked);
        }
        let (decoy_slot_id, decoy_keyset) =
            self.store
                .install_decoy_slot(decoy_passphrase, hardware_pepper, self.profile)?;

        let now = Utc::now().timestamp_millis();
        // Create plausible notebook & benign notes inside the Decoy compartment.
        let nb = Notebook {
            id: Uuid::new_v4(),
            name: "Notas Generales".to_string(),
            icon: "book".to_string(),
            color: "#38BDF8".to_string(),
            cover_banner: None,
            sort_order: 0,
            double_lock_id: None,
            created_at_ms: now,
            updated_at_ms: now,
        };
        self.store.put_encrypted_record(
            &decoy_slot_id,
            &decoy_keyset,
            &nb.id,
            RecordType::Notebook,
            nb.created_at_ms,
            &serde_json::to_vec(&nb)?,
            None,
        )?;

        let sec = Section {
            id: Uuid::new_v4(),
            notebook_id: nb.id,
            name: "Personal".to_string(),
            icon: "folder".to_string(),
            color: "#38BDF8".to_string(),
            sort_order: 0,
            created_at_ms: now,
            updated_at_ms: now,
        };
        self.store.put_encrypted_record(
            &decoy_slot_id,
            &decoy_keyset,
            &sec.id,
            RecordType::Section,
            sec.created_at_ms,
            &serde_json::to_vec(&sec)?,
            None,
        )?;

        let entries = if benign_notes.is_empty() {
            vec![
                (
                    "Lista de compras semanal".to_string(),
                    "Café en grano, pan integral, fruta fresca, aceite de oliva y cuadernos.".to_string(),
                ),
                (
                    "Libros recomendados 2026".to_string(),
                    "1. Arquitectura Limpia\n2. Diseño de Sistemas Intensivos en Datos\n3. Hábitos Atómicos".to_string(),
                ),
            ]
        } else {
            benign_notes
        };

        for (title, body) in entries {
            let note = Note {
                id: Uuid::new_v4(),
                notebook_id: nb.id,
                section_id: Some(sec.id),
                parent_note_id: None,
                title,
                content_json: serde_json::json!({
                    "type": "doc",
                    "content": [{ "type": "paragraph", "content": [{ "type": "text", "text": body }] }]
                })
                .to_string(),
                content_text: body,
                icon: None,
                cover_banner: None,
                tags: vec!["personal".to_string()],
                wikilinks: Vec::new(),
                is_pinned: false,
                is_favorite: false,
                is_trashed: false,
                trashed_at_ms: None,
                daily_date: None,
                linked_event_ids: Vec::new(),
                sketches: Vec::new(),
                attachment_ids: Vec::new(),
                double_lock_id: None,
                template_kind: None,
                created_at_ms: now,
                updated_at_ms: now,
            };
            self.store.put_encrypted_record(
                &decoy_slot_id,
                &decoy_keyset,
                &note.id,
                RecordType::Note,
                note.created_at_ms,
                &serde_json::to_vec(&note)?,
                None,
            )?;
        }

        let settings = VaultSettings::default();
        let settings_id = deterministic_settings_id(&decoy_slot_id);
        self.store.put_encrypted_record(
            &decoy_slot_id,
            &decoy_keyset,
            &settings_id,
            RecordType::VaultSettings,
            now,
            &serde_json::to_vec(&settings)?,
            None,
        )?;

        Ok(())
    }

    /// Unlocks the vault using `passphrase` (transparently opening Real or Decoy compartment)
    /// and hydrates the 100% In-RAM search index.
    pub fn unlock(
        &mut self,
        passphrase: &[u8],
        hardware_pepper: Option<&[u8]>,
    ) -> Result<VaultStatus> {
        self.lock();
        let (slot_id, kind, keyset, header) =
            self.store
                .unlock_slot(passphrase, hardware_pepper, self.profile)?;

        let mut session = ActiveSession {
            slot_id,
            compartment_kind: kind,
            keyset,
            kdf_m_kib: header.kdf_params.m_cost_kib,
            kdf_t: header.kdf_params.t_cost,
            kdf_p: header.kdf_params.p_cost,
            has_hardware_pepper: header.has_hardware_pepper,
            settings: VaultSettings::default(),
            notebooks: HashMap::new(),
            sections: HashMap::new(),
            notes: HashMap::new(),
            locked_notes: HashMap::new(),
            versions: HashMap::new(),
            events: HashMap::new(),
            attachments: HashMap::new(),
            double_lock_slots: HashMap::new(),
            unlocked_double_locks: HashMap::new(),
            search_index: RamSearchIndex::new(),
        };

        self.hydrate_session_from_store(&mut session)?;
        self.session = Some(session);
        self.status()
    }

    /// Enrolls Biometric Unlock (Face ID / Touch ID / Fingerprint / Windows Hello) by installing
    /// a random 256-bit biometric unlock token in Key Slot #2. Never stores the Master Passphrase.
    pub fn enable_biometric_unlock(&self) -> Result<Zeroizing<[u8; 32]>> {
        let s = self.require_session()?;
        self.store
            .install_biometric_slot(&s.slot_id, s.compartment_kind, &s.keyset.master_key)
    }

    /// Unlocks the vault via Key Slot #2 using the OS-biometric-verified 32-byte token.
    pub fn unlock_with_biometric_token(&mut self, bio_token: &[u8; 32]) -> Result<VaultStatus> {
        self.lock();
        let (slot_id, kind, keyset, header) = self.store.unlock_biometric_slot(bio_token)?;
        let mut session = ActiveSession {
            slot_id,
            compartment_kind: kind,
            keyset,
            kdf_m_kib: header.kdf_params.m_cost_kib,
            kdf_t: header.kdf_params.t_cost,
            kdf_p: header.kdf_params.p_cost,
            has_hardware_pepper: header.has_hardware_pepper,
            settings: VaultSettings::default(),
            notebooks: HashMap::new(),
            sections: HashMap::new(),
            notes: HashMap::new(),
            locked_notes: HashMap::new(),
            versions: HashMap::new(),
            events: HashMap::new(),
            attachments: HashMap::new(),
            double_lock_slots: HashMap::new(),
            unlocked_double_locks: HashMap::new(),
            search_index: RamSearchIndex::new(),
        };
        self.hydrate_session_from_store(&mut session)?;
        self.session = Some(session);
        self.status()
    }

    /// Disables Biometric Unlock and overwrites Key Slot #2 with CSPRNG chaff.
    pub fn disable_biometric_unlock(&self) -> Result<()> {
        let _ = self.require_session()?;
        self.store.disable_biometric_slot()
    }

    /// Immediately locks the vault, purges & zeroizes all keys, notes, calendar events,
    /// double-lock keys, and the In-RAM search index, and truncates SQLite WAL.
    pub fn lock(&mut self) {
        if let Some(mut s) = self.session.take() {
            s.clear_ram();
            drop(s);
        }
        let _ = self.store.checkpoint_and_scrub_wal();
    }

    /// Returns whether the currently unlocked session is Real or Decoy (internal/test audit helper).
    pub fn active_compartment_kind(&self) -> Result<VaultCompartmentKind> {
        Ok(self.require_session()?.compartment_kind)
    }

    /// Returns the number of documents currently indexed in RAM (0 when locked).
    pub fn ram_index_len(&self) -> usize {
        self.session
            .as_ref()
            .map_or(0, |s| s.search_index.len())
    }

    fn require_session(&self) -> Result<&ActiveSession> {
        self.session.as_ref().ok_or(CryptexError::VaultLocked)
    }

    fn split_mut(&mut self) -> Result<(&ZeroLeakStore, KdfProfile, &mut ActiveSession)> {
        let store = &self.store;
        let profile = self.profile;
        let session = self.session.as_mut().ok_or(CryptexError::VaultLocked)?;
        Ok((store, profile, session))
    }

    fn hydrate_session_from_store(&self, session: &mut ActiveSession) -> Result<()> {
        session.notebooks.clear();
        session.sections.clear();
        session.notes.clear();
        session.locked_notes.clear();
        session.versions.clear();
        session.events.clear();
        session.attachments.clear();
        session.double_lock_slots.clear();
        session.search_index.purge();

        let records = self.store.load_compartment_records(
            &session.slot_id,
            &session.keyset,
            &session.unlocked_double_locks,
        )?;

        for rec in records {
            match (rec.header.record_type, rec.payload_json) {
                (RecordType::Notebook, Some(pt)) => {
                    let nb: Notebook = serde_json::from_slice(&pt)?;
                    session.notebooks.insert(nb.id, nb);
                }
                (RecordType::Section, Some(pt)) => {
                    let sec: Section = serde_json::from_slice(&pt)?;
                    session.sections.insert(sec.id, sec);
                }
                (RecordType::Note, Some(pt)) => {
                    let note: Note = serde_json::from_slice(&pt)?;
                    session.search_index.upsert_note(&note);
                    session.notes.insert(note.id, note);
                }
                (RecordType::Note, None) => {
                    if let Some(dl_id) = rec.header.double_lock_id {
                        session.locked_notes.insert(
                            rec.id,
                            LockedNoteStub {
                                id: rec.id,
                                double_lock_id: dl_id,
                                created_at_ms: rec.header.created_at_ms,
                            },
                        );
                    }
                }
                (RecordType::NoteVersion, Some(pt)) => {
                    let ver: NoteVersion = serde_json::from_slice(&pt)?;
                    session.versions.insert(ver.id, ver);
                }
                (RecordType::CalendarEvent, Some(pt)) => {
                    let ev: CalendarEvent = serde_json::from_slice(&pt)?;
                    session.search_index.upsert_event(&ev);
                    session.events.insert(ev.id, ev);
                }
                (RecordType::AttachmentMeta, Some(pt)) => {
                    let att: AttachmentMeta = serde_json::from_slice(&pt)?;
                    session.attachments.insert(att.id, att);
                }
                (RecordType::DoubleLockSlot, Some(pt)) => {
                    let dl: DoubleLockSlot = serde_json::from_slice(&pt)?;
                    session.double_lock_slots.insert(dl.id, dl);
                }
                (RecordType::VaultSettings, Some(pt)) => {
                    let settings: VaultSettings = serde_json::from_slice(&pt)?;
                    session.settings = settings;
                }
                _ => {}
            }
        }

        Ok(())
    }

    // -------------------------------------------------------------------------
    // Settings
    // -------------------------------------------------------------------------

    pub fn get_settings(&self) -> Result<VaultSettings> {
        Ok(self.require_session()?.settings.clone())
    }

    pub fn save_settings(&mut self, settings: VaultSettings) -> Result<VaultSettings> {
        let (store, _profile, s) = self.split_mut()?;
        let id = deterministic_settings_id(&s.slot_id);
        let now = Utc::now().timestamp_millis();
        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &id,
            RecordType::VaultSettings,
            now,
            &serde_json::to_vec(&settings)?,
            None,
        )?;
        s.settings = settings.clone();
        Ok(settings)
    }

    // -------------------------------------------------------------------------
    // Notebooks & Sections (OneNote Hierarchy)
    // -------------------------------------------------------------------------

    pub fn list_notebooks(&self) -> Result<Vec<Notebook>> {
        let mut list: Vec<Notebook> = self.require_session()?.notebooks.values().cloned().collect();
        list.sort_by_key(|n| (n.sort_order, n.created_at_ms));
        Ok(list)
    }

    pub fn create_notebook(
        &mut self,
        name: String,
        icon: String,
        color: String,
        cover_banner: Option<String>,
    ) -> Result<Notebook> {
        let (store, _profile, s) = self.split_mut()?;
        let now = Utc::now().timestamp_millis();
        let nb = Notebook {
            id: Uuid::new_v4(),
            name,
            icon,
            color,
            cover_banner,
            sort_order: s.notebooks.len() as i32,
            double_lock_id: None,
            created_at_ms: now,
            updated_at_ms: now,
        };
        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &nb.id,
            RecordType::Notebook,
            nb.created_at_ms,
            &serde_json::to_vec(&nb)?,
            None,
        )?;
        s.notebooks.insert(nb.id, nb.clone());
        Ok(nb)
    }

    pub fn update_notebook(&mut self, mut nb: Notebook) -> Result<Notebook> {
        let (store, _profile, s) = self.split_mut()?;
        nb.updated_at_ms = Utc::now().timestamp_millis();
        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &nb.id,
            RecordType::Notebook,
            nb.created_at_ms,
            &serde_json::to_vec(&nb)?,
            None,
        )?;
        s.notebooks.insert(nb.id, nb.clone());
        Ok(nb)
    }

    pub fn delete_notebook(&mut self, notebook_id: Uuid) -> Result<()> {
        let (store, _profile, s) = self.split_mut()?;
        store.zero_wipe_record(&s.keyset, &notebook_id)?;
        s.notebooks.remove(&notebook_id);
        Ok(())
    }

    pub fn list_sections(&self, notebook_id: Option<Uuid>) -> Result<Vec<Section>> {
        let mut list: Vec<Section> = self
            .require_session()?
            .sections
            .values()
            .filter(|sec| notebook_id.map_or(true, |id| sec.notebook_id == id))
            .cloned()
            .collect();
        list.sort_by_key(|sec| (sec.sort_order, sec.created_at_ms));
        Ok(list)
    }

    pub fn create_section(
        &mut self,
        notebook_id: Uuid,
        name: String,
        icon: String,
        color: String,
    ) -> Result<Section> {
        let (store, _profile, s) = self.split_mut()?;
        if !s.notebooks.contains_key(&notebook_id) {
            return Err(CryptexError::NotFound("notebook not found".to_string()));
        }
        let now = Utc::now().timestamp_millis();
        let sec = Section {
            id: Uuid::new_v4(),
            notebook_id,
            name,
            icon,
            color,
            sort_order: s.sections.len() as i32,
            created_at_ms: now,
            updated_at_ms: now,
        };
        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &sec.id,
            RecordType::Section,
            sec.created_at_ms,
            &serde_json::to_vec(&sec)?,
            None,
        )?;
        s.sections.insert(sec.id, sec.clone());
        Ok(sec)
    }

    pub fn delete_section(&mut self, section_id: Uuid) -> Result<()> {
        let (store, _profile, s) = self.split_mut()?;
        store.zero_wipe_record(&s.keyset, &section_id)?;
        s.sections.remove(&section_id);
        Ok(())
    }

    // -------------------------------------------------------------------------
    // Notes, Subpages, Daily Journal, Version History & Zero-Wipe Trash
    // -------------------------------------------------------------------------

    pub fn list_notes(&self, include_trashed: bool) -> Result<Vec<Note>> {
        let mut list: Vec<Note> = self
            .require_session()?
            .notes
            .values()
            .filter(|n| include_trashed || !n.is_trashed)
            .cloned()
            .collect();
        list.sort_by(|a, b| {
            b.is_pinned
                .cmp(&a.is_pinned)
                .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
        });
        Ok(list)
    }

    pub fn list_locked_note_stubs(&self) -> Result<Vec<LockedNoteStub>> {
        Ok(self.require_session()?.locked_notes.values().cloned().collect())
    }

    pub fn get_note(&self, note_id: Uuid) -> Result<Note> {
        let s = self.require_session()?;
        if s.locked_notes.contains_key(&note_id) {
            return Err(CryptexError::DoubleLockRequired);
        }
        s.notes
            .get(&note_id)
            .cloned()
            .ok_or_else(|| CryptexError::NotFound(format!("note {note_id}")))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_note(
        &mut self,
        notebook_id: Uuid,
        section_id: Option<Uuid>,
        parent_note_id: Option<Uuid>,
        title: String,
        content_json: String,
        content_text: String,
        tags: Vec<String>,
        daily_date: Option<String>,
        template_kind: Option<String>,
    ) -> Result<Note> {
        let (store, _profile, s) = self.split_mut()?;
        let now = Utc::now().timestamp_millis();
        let wikilinks = extract_wikilinks(&content_text);
        let note = Note {
            id: Uuid::new_v4(),
            notebook_id,
            section_id,
            parent_note_id,
            title,
            content_json,
            content_text,
            icon: None,
            cover_banner: None,
            tags,
            wikilinks,
            is_pinned: false,
            is_favorite: false,
            is_trashed: false,
            trashed_at_ms: None,
            daily_date,
            linked_event_ids: Vec::new(),
            sketches: Vec::new(),
            attachment_ids: Vec::new(),
            double_lock_id: None,
            template_kind,
            created_at_ms: now,
            updated_at_ms: now,
        };
        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &note.id,
            RecordType::Note,
            note.created_at_ms,
            &serde_json::to_vec(&note)?,
            None,
        )?;
        s.search_index.upsert_note(&note);
        s.notes.insert(note.id, note.clone());
        Ok(note)
    }

    /// Updates a note and optionally creates an encrypted Version History snapshot before saving.
    pub fn update_note(&mut self, mut note: Note, create_version_snapshot: bool) -> Result<Note> {
        let (store, _profile, s) = self.split_mut()?;
        if s.locked_notes.contains_key(&note.id) {
            return Err(CryptexError::DoubleLockRequired);
        }

        // Snapshot previous version encrypted in vault if requested and content changed.
        if create_version_snapshot {
            if let Some(prev) = s.notes.get(&note.id).cloned() {
                if prev.content_json != note.content_json || prev.title != note.title {
                    let existing_ver_count = s
                        .versions
                        .values()
                        .filter(|v| v.note_id == note.id)
                        .count() as u32;
                    let ver = NoteVersion {
                        id: Uuid::new_v4(),
                        note_id: note.id,
                        version_number: existing_ver_count + 1,
                        title: prev.title,
                        content_json: prev.content_json,
                        content_text: prev.content_text,
                        summary: format!("Snapshot v{}", existing_ver_count + 1),
                        created_at_ms: Utc::now().timestamp_millis(),
                    };
                    let dl_pair = note.double_lock_id.and_then(|dl_id| {
                        s.unlocked_double_locks.get(&dl_id).map(|k| (dl_id, &**k))
                    });
                    store.put_encrypted_record(
                        &s.slot_id,
                        &s.keyset,
                        &ver.id,
                        RecordType::NoteVersion,
                        ver.created_at_ms,
                        &serde_json::to_vec(&ver)?,
                        dl_pair,
                    )?;
                    s.versions.insert(ver.id, ver);
                }
            }
        }

        note.updated_at_ms = Utc::now().timestamp_millis();
        note.wikilinks = extract_wikilinks(&note.content_text);

        let dl_pair = match note.double_lock_id {
            Some(dl_id) => {
                let k = s
                    .unlocked_double_locks
                    .get(&dl_id)
                    .ok_or(CryptexError::DoubleLockRequired)?;
                Some((dl_id, &**k))
            }
            None => None,
        };

        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &note.id,
            RecordType::Note,
            note.created_at_ms,
            &serde_json::to_vec(&note)?,
            dl_pair,
        )?;
        s.search_index.upsert_note(&note);
        s.notes.insert(note.id, note.clone());
        Ok(note)
    }

    /// Moves a note to encrypted trash (removes it from RAM search index).
    pub fn trash_note(&mut self, note_id: Uuid) -> Result<Note> {
        let mut note = self.get_note(note_id)?;
        note.is_trashed = true;
        note.trashed_at_ms = Some(Utc::now().timestamp_millis());
        self.update_note(note, false)
    }

    /// Restores a note from trash.
    pub fn restore_note(&mut self, note_id: Uuid) -> Result<Note> {
        let mut note = self.get_note(note_id)?;
        note.is_trashed = false;
        note.trashed_at_ms = None;
        self.update_note(note, false)
    }

    /// Permanently wipes a note, its versions, and its attachments (`PRAGMA secure_delete = ON`).
    pub fn zero_wipe_note(&mut self, note_id: Uuid) -> Result<()> {
        let (store, _profile, s) = self.split_mut()?;
        let att_ids: Vec<Uuid> = s
            .notes
            .get(&note_id)
            .map(|n| n.attachment_ids.clone())
            .unwrap_or_default();
        let ver_ids: Vec<Uuid> = s
            .versions
            .values()
            .filter(|v| v.note_id == note_id)
            .map(|v| v.id)
            .collect();

        for ver_id in ver_ids {
            store.zero_wipe_record(&s.keyset, &ver_id)?;
            s.versions.remove(&ver_id);
        }
        for att_id in att_ids {
            store.zero_wipe_attachment(&s.keyset, &att_id)?;
            store.zero_wipe_record(&s.keyset, &att_id)?;
            s.attachments.remove(&att_id);
        }

        store.zero_wipe_record(&s.keyset, &note_id)?;
        s.notes.remove(&note_id);
        s.locked_notes.remove(&note_id);
        s.search_index.remove(&note_id);
        Ok(())
    }

    pub fn list_note_versions(&self, note_id: Uuid) -> Result<Vec<NoteVersion>> {
        let mut list: Vec<NoteVersion> = self
            .require_session()?
            .versions
            .values()
            .filter(|v| v.note_id == note_id)
            .cloned()
            .collect();
        list.sort_by(|a, b| b.version_number.cmp(&a.version_number));
        Ok(list)
    }

    pub fn restore_note_version(&mut self, note_id: Uuid, version_id: Uuid) -> Result<Note> {
        let version = self
            .require_session()?
            .versions
            .get(&version_id)
            .cloned()
            .ok_or_else(|| CryptexError::NotFound(format!("version {version_id}")))?;
        if version.note_id != note_id {
            return Err(CryptexError::InvalidInput(
                "version does not belong to target note".to_string(),
            ));
        }
        let mut note = self.get_note(note_id)?;
        note.title = version.title;
        note.content_json = version.content_json;
        note.content_text = version.content_text;
        self.update_note(note, true)
    }

    /// Opens or auto-creates the Daily Journal note for a given ISO date (`YYYY-MM-DD`).
    pub fn get_or_create_daily_note(&mut self, date_iso: String) -> Result<Note> {
        {
            let s = self.require_session()?;
            if let Some(existing) = s
                .notes
                .values()
                .find(|n| !n.is_trashed && n.daily_date.as_deref() == Some(date_iso.as_str()))
            {
                return Ok(existing.clone());
            }
        }

        // Ensure a "Diario Cifrado" notebook exists or fall back to first notebook.
        let nb_id = {
            let s = self.require_session()?;
            s.notebooks
                .values()
                .find(|nb| nb.name.to_lowercase().contains("diario"))
                .or_else(|| s.notebooks.values().next())
                .map(|nb| nb.id)
        };
        let notebook_id = match nb_id {
            Some(id) => id,
            None => {
                self.create_notebook(
                    "Diario Cifrado".to_string(),
                    "calendar".to_string(),
                    "#10F5A0".to_string(),
                    None,
                )?
                .id
            }
        };

        let title = format!("Diario · {date_iso}");
        let body = format!(
            "Registro cifrado del día {date_iso}\n\n- Decisiones clave:\n- Eventos importantes:\n- Reflexiones:"
        );
        let content_json = serde_json::json!({
            "type": "doc",
            "content": [
                { "type": "heading", "attrs": { "level": 2 }, "content": [{ "type": "text", "text": format!("Diario del {date_iso}") }] },
                { "type": "paragraph", "content": [{ "type": "text", "text": "Decisiones clave, eventos críticos y reflexiones del día." }] }
            ]
        })
        .to_string();

        self.create_note(
            notebook_id,
            None,
            None,
            title,
            content_json,
            body,
            vec!["diario".to_string()],
            Some(date_iso),
            Some("daily-journal".to_string()),
        )
    }

    // -------------------------------------------------------------------------
    // Double Lock (Vault Lock for Individual Notebooks or Notes)
    // -------------------------------------------------------------------------

    /// Creates an independent Double-Lock compartment protected by a secondary passphrase.
    pub fn create_double_lock(&mut self, label: String, secondary_passphrase: &[u8]) -> Result<DoubleLockSlot> {
        let (store, profile, s) = self.split_mut()?;
        let kdf_params = KdfParams::for_profile(profile);
        let kek = derive_kek_argon2id(secondary_passphrase, None, &kdf_params, profile)?;
        let lock_key = generate_random_key_256();
        let slot_id = Uuid::new_v4();

        let aad = build_double_lock_slot_aad(&slot_id);
        let wrapped_lock_key = encrypt_xchacha20(&kek, &*lock_key, &aad)?;

        let slot = DoubleLockSlot {
            id: slot_id,
            label,
            salt: kdf_params.salt,
            kdf_m_kib: kdf_params.m_cost_kib,
            kdf_t: kdf_params.t_cost,
            kdf_p: kdf_params.p_cost,
            wrapped_lock_key,
            created_at_ms: Utc::now().timestamp_millis(),
        };

        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &slot.id,
            RecordType::DoubleLockSlot,
            slot.created_at_ms,
            &serde_json::to_vec(&slot)?,
            None,
        )?;
        s.double_lock_slots.insert(slot.id, slot.clone());
        s.unlocked_double_locks.insert(slot.id, lock_key);
        Ok(slot)
    }

    pub fn list_double_locks(&self) -> Result<Vec<DoubleLockSlot>> {
        Ok(self
            .require_session()?
            .double_lock_slots
            .values()
            .cloned()
            .collect())
    }

    /// Protects an existing note with a Double-Lock compartment (re-encrypts its DEK under the secondary key).
    pub fn apply_double_lock_to_note(&mut self, note_id: Uuid, double_lock_id: Uuid) -> Result<Note> {
        let mut note = self.get_note(note_id)?;
        note.double_lock_id = Some(double_lock_id);
        self.update_note(note, false)
    }

    /// Unlocks a Double-Lock compartment in RAM and decrypts any notes protected by it.
    pub fn unlock_double_lock(
        &mut self,
        double_lock_id: Uuid,
        secondary_passphrase: &[u8],
    ) -> Result<usize> {
        let slot = self
            .require_session()?
            .double_lock_slots
            .get(&double_lock_id)
            .cloned()
            .ok_or_else(|| CryptexError::NotFound("double lock slot not found".to_string()))?;

        let params = KdfParams {
            m_cost_kib: slot.kdf_m_kib,
            t_cost: slot.kdf_t,
            p_cost: slot.kdf_p,
            salt: slot.salt,
        };
        let kek = derive_kek_argon2id(secondary_passphrase, None, &params, self.profile)?;
        let aad = build_double_lock_slot_aad(&slot.id);
        let raw_key = decrypt_xchacha20(&kek, &slot.wrapped_lock_key, &aad)
            .map_err(|_| CryptexError::InvalidDoubleLockPassphrase)?;
        if raw_key.len() != 32 {
            return Err(CryptexError::InvalidDoubleLockPassphrase);
        }
        let mut lock_key = Zeroizing::new([0u8; 32]);
        lock_key.copy_from_slice(&raw_key);

        let mut session = self.session.take().ok_or(CryptexError::VaultLocked)?;
        session.unlocked_double_locks.insert(double_lock_id, lock_key);
        let res = self.hydrate_session_from_store(&mut session);
        let unlocked_count = session
            .notes
            .values()
            .filter(|n| n.double_lock_id == Some(double_lock_id))
            .count();
        self.session = Some(session);
        res?;
        Ok(unlocked_count)
    }

    /// Re-locks a Double-Lock compartment, zeroizing its key and removing its notes from RAM & search index.
    pub fn lock_double_lock(&mut self, double_lock_id: Uuid) -> Result<()> {
        let mut session = self.session.take().ok_or(CryptexError::VaultLocked)?;
        session.unlocked_double_locks.remove(&double_lock_id);
        let res = self.hydrate_session_from_store(&mut session);
        self.session = Some(session);
        res
    }

    // -------------------------------------------------------------------------
    // Encrypted Calendar & 1-Click Event <-> Note Linking
    // -------------------------------------------------------------------------

    pub fn list_events(&self) -> Result<Vec<CalendarEvent>> {
        let mut list: Vec<CalendarEvent> =
            self.require_session()?.events.values().cloned().collect();
        list.sort_by_key(|e| e.start_at_ms);
        Ok(list)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_event(
        &mut self,
        title: String,
        description: String,
        date_iso: String,
        start_at_ms: i64,
        end_at_ms: i64,
        all_day: bool,
        priority: EventPriority,
        color: String,
        recurrence: RecurrenceRule,
        tags: Vec<String>,
        linked_note_id: Option<Uuid>,
        reminder_minutes_before: Option<u32>,
        private_notification_mask: bool,
    ) -> Result<CalendarEvent> {
        let (store, _profile, s) = self.split_mut()?;
        let now = Utc::now().timestamp_millis();
        let event = CalendarEvent {
            id: Uuid::new_v4(),
            title,
            description,
            date_iso,
            start_at_ms,
            end_at_ms,
            all_day,
            priority,
            color,
            recurrence,
            tags,
            linked_note_id,
            reminder_minutes_before,
            private_notification_mask,
            completed: false,
            created_at_ms: now,
            updated_at_ms: now,
        };
        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &event.id,
            RecordType::CalendarEvent,
            event.created_at_ms,
            &serde_json::to_vec(&event)?,
            None,
        )?;
        s.search_index.upsert_event(&event);
        s.events.insert(event.id, event.clone());

        // Maintain bidirectional Event <-> Note link if linked_note_id is provided.
        if let Some(nid) = linked_note_id {
            if let Ok(mut note) = self.get_note(nid) {
                if !note.linked_event_ids.contains(&event.id) {
                    note.linked_event_ids.push(event.id);
                    let _ = self.update_note(note, false);
                }
            }
        }

        Ok(event)
    }

    pub fn update_event(&mut self, mut event: CalendarEvent) -> Result<CalendarEvent> {
        let (store, _profile, s) = self.split_mut()?;
        event.updated_at_ms = Utc::now().timestamp_millis();
        store.put_encrypted_record(
            &s.slot_id,
            &s.keyset,
            &event.id,
            RecordType::CalendarEvent,
            event.created_at_ms,
            &serde_json::to_vec(&event)?,
            None,
        )?;
        s.search_index.upsert_event(&event);
        s.events.insert(event.id, event.clone());
        Ok(event)
    }

    pub fn delete_event(&mut self, event_id: Uuid) -> Result<()> {
        let (store, _profile, s) = self.split_mut()?;
        store.zero_wipe_record(&s.keyset, &event_id)?;
        s.events.remove(&event_id);
        s.search_index.remove(&event_id);
        Ok(())
    }

    /// 1-click helper: returns the linked note for an event, or auto-creates a Meeting/Event note.
    pub fn open_or_create_event_note(&mut self, event_id: Uuid) -> Result<Note> {
        let event = self
            .require_session()?
            .events
            .get(&event_id)
            .cloned()
            .ok_or_else(|| CryptexError::NotFound(format!("event {event_id}")))?;

        if let Some(nid) = event.linked_note_id {
            if let Ok(note) = self.get_note(nid) {
                return Ok(note);
            }
        }

        let notebook_id = self
            .require_session()?
            .notebooks
            .values()
            .next()
            .map(|nb| nb.id)
            .ok_or_else(|| CryptexError::NotFound("no notebook exists".to_string()))?;

        let body = format!(
            "Minuta / Preparación: {}\nFecha: {}\n\n{}\n\n- Objetivos:\n- Acuerdos:\n- Próximos pasos:",
            event.title, event.date_iso, event.description
        );
        let json = serde_json::json!({
            "type": "doc",
            "content": [
                { "type": "heading", "attrs": { "level": 2 }, "content": [{ "type": "text", "text": format!("Evento: {}", event.title) }] },
                { "type": "paragraph", "content": [{ "type": "text", "text": event.description }] }
            ]
        })
        .to_string();

        let mut note = self.create_note(
            notebook_id,
            None,
            None,
            format!("Minuta · {}", event.title),
            json,
            body,
            event.tags.clone(),
            None,
            Some("critical-meeting".to_string()),
        )?;
        note.linked_event_ids.push(event.id);
        note = self.update_note(note, false)?;

        let mut updated_event = event;
        updated_event.linked_note_id = Some(note.id);
        self.update_event(updated_event)?;

        Ok(note)
    }

    // -------------------------------------------------------------------------
    // Streaming Encrypted Attachments (Images, PDFs, Offline Voice Notes)
    // -------------------------------------------------------------------------

    pub fn add_attachment(
        &mut self,
        note_id: Uuid,
        filename: String,
        mime_type: String,
        plaintext_bytes: &[u8],
    ) -> Result<AttachmentMeta> {
        let attachment_id = Uuid::new_v4();
        let file_dek = generate_random_key_256();
        let blake3_hex = blake3::hash(plaintext_bytes).to_hex().to_string();

        let meta = {
            let (store, _profile, s) = self.split_mut()?;
            if !s.notes.contains_key(&note_id) {
                return Err(CryptexError::NotFound(format!("note {note_id}")));
            }
            let chunk_count = store.store_attachment_chunks(
                &s.keyset,
                &attachment_id,
                &file_dek,
                plaintext_bytes,
            )?;

            let meta = AttachmentMeta {
                id: attachment_id,
                note_id,
                filename,
                mime_type,
                total_bytes: plaintext_bytes.len() as u64,
                chunk_count,
                file_dek: *file_dek,
                blake3_plaintext_hex: blake3_hex,
                created_at_ms: Utc::now().timestamp_millis(),
            };

            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &meta.id,
                RecordType::AttachmentMeta,
                meta.created_at_ms,
                &serde_json::to_vec(&meta)?,
                None,
            )?;
            s.attachments.insert(meta.id, meta.clone());
            meta
        };

        let mut note = self.get_note(note_id)?;
        if !note.attachment_ids.contains(&attachment_id) {
            note.attachment_ids.push(attachment_id);
            self.update_note(note, false)?;
        }

        Ok(meta)
    }

    pub fn list_attachments_for_note(&self, note_id: Uuid) -> Result<Vec<AttachmentMeta>> {
        let mut list: Vec<AttachmentMeta> = self
            .require_session()?
            .attachments
            .values()
            .filter(|a| a.note_id == note_id)
            .cloned()
            .collect();
        list.sort_by_key(|a| a.created_at_ms);
        Ok(list)
    }

    /// Decrypts an attachment strictly into RAM (`Zeroizing<Vec<u8>>`) — zero disk cache.
    pub fn read_attachment_bytes(&self, attachment_id: Uuid) -> Result<(AttachmentMeta, Zeroizing<Vec<u8>>)> {
        let s = self.require_session()?;
        let meta = s
            .attachments
            .get(&attachment_id)
            .cloned()
            .ok_or_else(|| CryptexError::NotFound(format!("attachment {attachment_id}")))?;
        let bytes = self.store.load_attachment_bytes(
            &s.keyset,
            &meta.id,
            &meta.file_dek,
            meta.chunk_count,
        )?;
        Ok((meta, bytes))
    }

    // -------------------------------------------------------------------------
    // 100% In-RAM Search, Nested Tags & Backlinks
    // -------------------------------------------------------------------------

    pub fn search_in_ram(&self, query: &str, limit: usize) -> Result<Vec<SearchHit>> {
        Ok(self.require_session()?.search_index.search(query, limit))
    }

    pub fn backlinks_for_note(&self, note_id: Uuid) -> Result<Vec<BacklinkRef>> {
        let s = self.require_session()?;
        let note = s
            .notes
            .get(&note_id)
            .ok_or_else(|| CryptexError::NotFound(format!("note {note_id}")))?;
        Ok(s.search_index.backlinks_for(&note.id, &note.title))
    }

    pub fn all_tags(&self) -> Result<Vec<(String, usize)>> {
        Ok(self.require_session()?.search_index.all_tags_with_counts())
    }

    // -------------------------------------------------------------------------
    // Post-Quantum `.cxnotes.pq` Backups + Dry-Run Verifier
    // -------------------------------------------------------------------------

    pub fn export_pq_backup_bytes(&self, backup_passphrase: &[u8]) -> Result<Vec<u8>> {
        let s = self.require_session()?;
        let mut snap_attachments = Vec::with_capacity(s.attachments.len());
        for att in s.attachments.values() {
            let bytes = self.store.load_attachment_bytes(
                &s.keyset,
                &att.id,
                &att.file_dek,
                att.chunk_count,
            )?;
            snap_attachments.push(SnapshotAttachment {
                meta: att.clone(),
                data_b64: base64::engine::general_purpose::STANDARD.encode(&*bytes),
            });
        }

        let snapshot = VaultSnapshot {
            exported_at_ms: Utc::now().timestamp_millis(),
            settings: s.settings.clone(),
            notebooks: s.notebooks.values().cloned().collect(),
            sections: s.sections.values().cloned().collect(),
            notes: s.notes.values().cloned().collect(),
            versions: s.versions.values().cloned().collect(),
            events: s.events.values().cloned().collect(),
            double_lock_slots: s.double_lock_slots.values().cloned().collect(),
            attachments: snap_attachments,
        };

        export_pq_backup(&snapshot, backup_passphrase, self.profile)
    }

    pub fn verify_pq_backup(
        &self,
        container_bytes: &[u8],
        backup_passphrase: &[u8],
    ) -> Result<BackupVerificationReport> {
        verify_pq_backup_dry_run(container_bytes, backup_passphrase, self.profile)
    }

    pub fn restore_pq_backup(
        &mut self,
        container_bytes: &[u8],
        backup_passphrase: &[u8],
    ) -> Result<BackupVerificationReport> {
        let (snapshot, report) = import_pq_backup(container_bytes, backup_passphrase, self.profile)?;
        let (store, _profile, s) = self.split_mut()?;

        for nb in snapshot.notebooks {
            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &nb.id,
                RecordType::Notebook,
                nb.created_at_ms,
                &serde_json::to_vec(&nb)?,
                None,
            )?;
            s.notebooks.insert(nb.id, nb);
        }
        for sec in snapshot.sections {
            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &sec.id,
                RecordType::Section,
                sec.created_at_ms,
                &serde_json::to_vec(&sec)?,
                None,
            )?;
            s.sections.insert(sec.id, sec);
        }
        for dl in snapshot.double_lock_slots {
            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &dl.id,
                RecordType::DoubleLockSlot,
                dl.created_at_ms,
                &serde_json::to_vec(&dl)?,
                None,
            )?;
            s.double_lock_slots.insert(dl.id, dl);
        }
        for note in snapshot.notes {
            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &note.id,
                RecordType::Note,
                note.created_at_ms,
                &serde_json::to_vec(&note)?,
                None,
            )?;
            s.search_index.upsert_note(&note);
            s.notes.insert(note.id, note);
        }
        for ver in snapshot.versions {
            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &ver.id,
                RecordType::NoteVersion,
                ver.created_at_ms,
                &serde_json::to_vec(&ver)?,
                None,
            )?;
            s.versions.insert(ver.id, ver);
        }
        for ev in snapshot.events {
            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &ev.id,
                RecordType::CalendarEvent,
                ev.created_at_ms,
                &serde_json::to_vec(&ev)?,
                None,
            )?;
            s.search_index.upsert_event(&ev);
            s.events.insert(ev.id, ev);
        }
        for att in snapshot.attachments {
            let bytes = Zeroizing::new(
                base64::engine::general_purpose::STANDARD
                    .decode(&att.data_b64)
                    .map_err(|e| CryptexError::InvalidBackupFormat(e.to_string()))?,
            );
            store.store_attachment_chunks(
                &s.keyset,
                &att.meta.id,
                &att.meta.file_dek,
                &bytes,
            )?;
            store.put_encrypted_record(
                &s.slot_id,
                &s.keyset,
                &att.meta.id,
                RecordType::AttachmentMeta,
                att.meta.created_at_ms,
                &serde_json::to_vec(&att.meta)?,
                None,
            )?;
            s.attachments.insert(att.meta.id, att.meta);
        }

        self.save_settings(snapshot.settings)?;
        Ok(report)
    }

    // -------------------------------------------------------------------------
    // Ciphertext-Only Zero-Knowledge Sync
    // -------------------------------------------------------------------------

    pub fn export_ciphertext_sync(&self) -> Result<CiphertextSyncBundle> {
        let s = self.require_session()?;
        self.store.export_ciphertext_sync_bundle(&s.keyset)
    }

    pub fn import_ciphertext_sync(&mut self, bundle: &CiphertextSyncBundle) -> Result<usize> {
        let mut session = self.session.take().ok_or(CryptexError::VaultLocked)?;
        let applied = self
            .store
            .import_ciphertext_sync_bundle(&session.keyset, bundle)?;
        let hydrate_res = self.hydrate_session_from_store(&mut session);
        self.session = Some(session);
        hydrate_res?;
        Ok(applied)
    }
}

fn deterministic_settings_id(slot_id: &Uuid) -> Uuid {
    let hash = blake3::derive_key("cryptexnotes/v1/settings-record-id", slot_id.as_bytes());
    let mut bytes = [0u8; 16];
    bytes.copy_from_slice(&hash[..16]);
    Uuid::from_bytes(bytes)
}

fn build_double_lock_slot_aad(slot_id: &Uuid) -> Vec<u8> {
    let mut aad = Vec::with_capacity(32);
    aad.extend_from_slice(b"CXN-DLSLOT-V0001");
    aad.extend_from_slice(slot_id.as_bytes());
    aad
}
