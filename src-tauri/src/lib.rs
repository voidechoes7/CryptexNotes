#![forbid(unsafe_code)]

use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;

use base64::Engine;
use cryptex_core::{
    AttachmentMeta, BacklinkRef, BackupVerificationReport, CalendarEvent, CiphertextSyncBundle,
    CryptexVault, DoubleLockSlot, EventPriority, KdfProfile, LockedNoteStub, Note, NoteVersion,
    Notebook, RecurrenceRule, SearchHit, Section, VaultSettings, VaultStatus,
};
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, State, WindowEvent};
use uuid::Uuid;
use zeroize::Zeroizing;

pub struct VaultState {
    vault: Mutex<CryptexVault>,
    active_vault_path: Mutex<PathBuf>,
    data_dir: PathBuf,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultDescriptor {
    pub id: String,
    pub name: String,
    pub path: String,
    pub initialized: bool,
    pub biometric_enabled: bool,
    pub pq_live_verified: bool,
    pub is_active: bool,
    pub size_bytes: u64,
}

fn sanitize_vault_slug(name: &str) -> String {
    let slug: String = name
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let trimmed = slug.trim_matches('-');
    if trimmed.is_empty() {
        format!("vault-{}", &Uuid::new_v4().to_string()[..8])
    } else {
        trimmed.to_string()
    }
}

fn map_err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn parse_uuid(s: &str) -> Result<Uuid, String> {
    Uuid::parse_str(s).map_err(|e| format!("invalid uuid: {e}"))
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DecoySeedNote {
    pub title: String,
    pub body: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct AttachmentReadPayload {
    pub meta: AttachmentMeta,
    pub data_b64: String,
}

#[tauri::command]
fn vault_status(state: State<'_, VaultState>) -> Result<VaultStatus, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.status().map_err(map_err)
}

#[tauri::command]
fn vault_path_info(state: State<'_, VaultState>) -> Result<String, String> {
    let p = state.active_vault_path.lock().map_err(map_err)?;
    Ok(p.to_string_lossy().into_owned())
}

#[tauri::command]
fn list_vaults(state: State<'_, VaultState>) -> Result<Vec<VaultDescriptor>, String> {
    let active_path = state.active_vault_path.lock().map_err(map_err)?.clone();
    let vaults_dir = state.data_dir.join("vaults");
    let _ = fs::create_dir_all(&vaults_dir);

    let mut paths: Vec<(String, String, PathBuf)> = vec![(
        "primary".to_string(),
        "Bóveda Principal".to_string(),
        state.data_dir.join("vault.cxdb"),
    )];

    if let Ok(entries) = fs::read_dir(&vaults_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) == Some("cxdb") {
                let stem = p
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("boveda")
                    .to_string();
                let pretty = stem
                    .split('-')
                    .map(|w| {
                        let mut cs = w.chars();
                        match cs.next() {
                            Some(first) => first.to_uppercase().collect::<String>() + cs.as_str(),
                            None => String::new(),
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" ");
                paths.push((stem, pretty, p));
            }
        }
    }

    // If an external vault is currently active and not in our standard folders, include it.
    if !paths.iter().any(|(_, _, p)| p == &active_path) {
        let stem = active_path
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("externa")
            .to_string();
        paths.push((format!("ext-{stem}"), format!("Externa · {stem}"), active_path.clone()));
    }

    let profile = KdfProfile::current_platform();
    let mut descriptors = Vec::new();
    for (id, name, path) in paths {
        let is_active = path == active_path;
        let size_bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let (initialized, biometric_enabled, pq_live_verified) = if is_active {
            let v = state.vault.lock().map_err(map_err)?;
            match v.status() {
                Ok(st) => (st.initialized, st.biometric_enabled, st.pq_live_verified),
                Err(_) => (false, false, false),
            }
        } else if path.exists() {
            match CryptexVault::open(&path, profile).and_then(|v| v.status()) {
                Ok(st) => (st.initialized, st.biometric_enabled, st.pq_live_verified),
                Err(_) => (false, false, false),
            }
        } else {
            (false, false, false)
        };

        descriptors.push(VaultDescriptor {
            id,
            name,
            path: path.to_string_lossy().into_owned(),
            initialized,
            biometric_enabled,
            pq_live_verified,
            is_active,
            size_bytes,
        });
    }

    Ok(descriptors)
}

#[tauri::command]
fn select_vault(state: State<'_, VaultState>, vault_path: String) -> Result<VaultStatus, String> {
    let target = PathBuf::from(&vault_path);
    if let Some(parent) = target.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let profile = KdfProfile::current_platform();
    let new_vault = CryptexVault::open(&target, profile).map_err(map_err)?;
    let status = new_vault.status().map_err(map_err)?;
    {
        let mut guard = state.vault.lock().map_err(map_err)?;
        guard.lock();
        *guard = new_vault;
    }
    {
        let mut p_guard = state.active_vault_path.lock().map_err(map_err)?;
        *p_guard = target;
    }
    Ok(status)
}

#[tauri::command]
fn create_named_vault(
    state: State<'_, VaultState>,
    name: String,
    passphrase: String,
    hardware_pepper: Option<String>,
) -> Result<VaultStatus, String> {
    let vaults_dir = state.data_dir.join("vaults");
    fs::create_dir_all(&vaults_dir).map_err(map_err)?;
    let slug = sanitize_vault_slug(&name);
    let target = vaults_dir.join(format!("{slug}.cxdb"));
    let profile = KdfProfile::current_platform();
    let mut new_vault = CryptexVault::open(&target, profile).map_err(map_err)?;

    let pw = Zeroizing::new(passphrase);
    let pepper = hardware_pepper.map(Zeroizing::new);
    let status = new_vault
        .create_vault(pw.as_bytes(), pepper.as_ref().map(|p| p.as_bytes()), None)
        .map_err(map_err)?;

    {
        let mut guard = state.vault.lock().map_err(map_err)?;
        guard.lock();
        *guard = new_vault;
    }
    {
        let mut p_guard = state.active_vault_path.lock().map_err(map_err)?;
        *p_guard = target;
    }
    Ok(status)
}

#[tauri::command]
fn vault_enable_biometric(state: State<'_, VaultState>) -> Result<String, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    let token = vault.enable_biometric_unlock().map_err(map_err)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(&*token))
}

#[tauri::command]
fn vault_unlock_biometric(
    state: State<'_, VaultState>,
    biometric_token_b64: String,
) -> Result<VaultStatus, String> {
    let raw = Zeroizing::new(
        base64::engine::general_purpose::STANDARD
            .decode(biometric_token_b64)
            .map_err(map_err)?,
    );
    if raw.len() != 32 {
        return Err("invalid biometric token length".to_string());
    }
    let mut token = Zeroizing::new([0u8; 32]);
    token.copy_from_slice(&raw);
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.unlock_with_biometric_token(&token).map_err(map_err)
}

#[tauri::command]
fn vault_disable_biometric(state: State<'_, VaultState>) -> Result<(), String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.disable_biometric_unlock().map_err(map_err)
}

#[tauri::command]
fn vault_create(
    state: State<'_, VaultState>,
    passphrase: String,
    hardware_pepper: Option<String>,
) -> Result<VaultStatus, String> {
    let pw = Zeroizing::new(passphrase);
    let pepper = hardware_pepper.map(Zeroizing::new);
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .create_vault(
            pw.as_bytes(),
            pepper.as_ref().map(|p| p.as_bytes()),
            None,
        )
        .map_err(map_err)
}

#[tauri::command]
fn vault_unlock(
    state: State<'_, VaultState>,
    passphrase: String,
    hardware_pepper: Option<String>,
) -> Result<VaultStatus, String> {
    let pw = Zeroizing::new(passphrase);
    let pepper = hardware_pepper.map(Zeroizing::new);
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .unlock(pw.as_bytes(), pepper.as_ref().map(|p| p.as_bytes()))
        .map_err(map_err)
}

#[tauri::command]
fn vault_lock(state: State<'_, VaultState>) -> Result<VaultStatus, String> {
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.lock();
    vault.status().map_err(map_err)
}

#[tauri::command]
fn vault_configure_decoy(
    state: State<'_, VaultState>,
    decoy_passphrase: String,
    hardware_pepper: Option<String>,
    benign_notes: Vec<DecoySeedNote>,
) -> Result<(), String> {
    let pw = Zeroizing::new(decoy_passphrase);
    let pepper = hardware_pepper.map(Zeroizing::new);
    let notes = benign_notes.into_iter().map(|n| (n.title, n.body)).collect();
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .configure_decoy_vault(
            pw.as_bytes(),
            pepper.as_ref().map(|p| p.as_bytes()),
            notes,
        )
        .map_err(map_err)
}

#[tauri::command]
fn vault_get_settings(state: State<'_, VaultState>) -> Result<VaultSettings, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.get_settings().map_err(map_err)
}

#[tauri::command]
fn vault_save_settings(
    state: State<'_, VaultState>,
    settings: VaultSettings,
) -> Result<VaultSettings, String> {
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.save_settings(settings).map_err(map_err)
}

// --- Notebooks & Sections ---

#[tauri::command]
fn list_notebooks(state: State<'_, VaultState>) -> Result<Vec<Notebook>, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_notebooks().map_err(map_err)
}

#[tauri::command]
fn create_notebook(
    state: State<'_, VaultState>,
    name: String,
    icon: String,
    color: String,
    cover_banner: Option<String>,
) -> Result<Notebook, String> {
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .create_notebook(name, icon, color, cover_banner)
        .map_err(map_err)
}

#[tauri::command]
fn update_notebook(state: State<'_, VaultState>, notebook: Notebook) -> Result<Notebook, String> {
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.update_notebook(notebook).map_err(map_err)
}

#[tauri::command]
fn delete_notebook(state: State<'_, VaultState>, notebook_id: String) -> Result<(), String> {
    let id = parse_uuid(&notebook_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.delete_notebook(id).map_err(map_err)
}

#[tauri::command]
fn list_sections(
    state: State<'_, VaultState>,
    notebook_id: Option<String>,
) -> Result<Vec<Section>, String> {
    let nb = match notebook_id {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_sections(nb).map_err(map_err)
}

#[tauri::command]
fn create_section(
    state: State<'_, VaultState>,
    notebook_id: String,
    name: String,
    icon: String,
    color: String,
) -> Result<Section, String> {
    let nb = parse_uuid(&notebook_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.create_section(nb, name, icon, color).map_err(map_err)
}

#[tauri::command]
fn delete_section(state: State<'_, VaultState>, section_id: String) -> Result<(), String> {
    let id = parse_uuid(&section_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.delete_section(id).map_err(map_err)
}

// --- Notes, Versions & Daily Journal ---

#[tauri::command]
fn list_notes(state: State<'_, VaultState>, include_trashed: bool) -> Result<Vec<Note>, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_notes(include_trashed).map_err(map_err)
}

#[tauri::command]
fn list_locked_note_stubs(state: State<'_, VaultState>) -> Result<Vec<LockedNoteStub>, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_locked_note_stubs().map_err(map_err)
}

#[tauri::command]
fn get_note(state: State<'_, VaultState>, note_id: String) -> Result<Note, String> {
    let id = parse_uuid(&note_id)?;
    let vault = state.vault.lock().map_err(map_err)?;
    vault.get_note(id).map_err(map_err)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn create_note(
    state: State<'_, VaultState>,
    notebook_id: String,
    section_id: Option<String>,
    parent_note_id: Option<String>,
    title: String,
    content_json: String,
    content_text: String,
    tags: Vec<String>,
    daily_date: Option<String>,
    template_kind: Option<String>,
) -> Result<Note, String> {
    let nb = parse_uuid(&notebook_id)?;
    let sec = match section_id {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    let parent = match parent_note_id {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .create_note(
            nb,
            sec,
            parent,
            title,
            content_json,
            content_text,
            tags,
            daily_date,
            template_kind,
        )
        .map_err(map_err)
}

#[tauri::command]
fn update_note(
    state: State<'_, VaultState>,
    note: Note,
    create_version_snapshot: bool,
) -> Result<Note, String> {
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .update_note(note, create_version_snapshot)
        .map_err(map_err)
}

#[tauri::command]
fn trash_note(state: State<'_, VaultState>, note_id: String) -> Result<Note, String> {
    let id = parse_uuid(&note_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.trash_note(id).map_err(map_err)
}

#[tauri::command]
fn restore_note(state: State<'_, VaultState>, note_id: String) -> Result<Note, String> {
    let id = parse_uuid(&note_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.restore_note(id).map_err(map_err)
}

#[tauri::command]
fn zero_wipe_note(state: State<'_, VaultState>, note_id: String) -> Result<(), String> {
    let id = parse_uuid(&note_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.zero_wipe_note(id).map_err(map_err)
}

#[tauri::command]
fn list_note_versions(
    state: State<'_, VaultState>,
    note_id: String,
) -> Result<Vec<NoteVersion>, String> {
    let id = parse_uuid(&note_id)?;
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_note_versions(id).map_err(map_err)
}

#[tauri::command]
fn restore_note_version(
    state: State<'_, VaultState>,
    note_id: String,
    version_id: String,
) -> Result<Note, String> {
    let nid = parse_uuid(&note_id)?;
    let vid = parse_uuid(&version_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.restore_note_version(nid, vid).map_err(map_err)
}

#[tauri::command]
fn get_or_create_daily_note(
    state: State<'_, VaultState>,
    date_iso: String,
) -> Result<Note, String> {
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.get_or_create_daily_note(date_iso).map_err(map_err)
}

// --- Double Lock ---

#[tauri::command]
fn create_double_lock(
    state: State<'_, VaultState>,
    label: String,
    secondary_passphrase: String,
) -> Result<DoubleLockSlot, String> {
    let pw = Zeroizing::new(secondary_passphrase);
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .create_double_lock(label, pw.as_bytes())
        .map_err(map_err)
}

#[tauri::command]
fn list_double_locks(state: State<'_, VaultState>) -> Result<Vec<DoubleLockSlot>, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_double_locks().map_err(map_err)
}

#[tauri::command]
fn apply_double_lock_to_note(
    state: State<'_, VaultState>,
    note_id: String,
    double_lock_id: String,
) -> Result<Note, String> {
    let nid = parse_uuid(&note_id)?;
    let dlid = parse_uuid(&double_lock_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.apply_double_lock_to_note(nid, dlid).map_err(map_err)
}

#[tauri::command]
fn unlock_double_lock(
    state: State<'_, VaultState>,
    double_lock_id: String,
    secondary_passphrase: String,
) -> Result<usize, String> {
    let dlid = parse_uuid(&double_lock_id)?;
    let pw = Zeroizing::new(secondary_passphrase);
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .unlock_double_lock(dlid, pw.as_bytes())
        .map_err(map_err)
}

#[tauri::command]
fn lock_double_lock(state: State<'_, VaultState>, double_lock_id: String) -> Result<(), String> {
    let dlid = parse_uuid(&double_lock_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.lock_double_lock(dlid).map_err(map_err)
}

// --- Calendar ---

#[tauri::command]
fn list_events(state: State<'_, VaultState>) -> Result<Vec<CalendarEvent>, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_events().map_err(map_err)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn create_event(
    state: State<'_, VaultState>,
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
    linked_note_id: Option<String>,
    reminder_minutes_before: Option<u32>,
    private_notification_mask: bool,
) -> Result<CalendarEvent, String> {
    let linked = match linked_note_id {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .create_event(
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
            linked,
            reminder_minutes_before,
            private_notification_mask,
        )
        .map_err(map_err)
}

#[tauri::command]
fn update_event(
    state: State<'_, VaultState>,
    event: CalendarEvent,
) -> Result<CalendarEvent, String> {
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.update_event(event).map_err(map_err)
}

#[tauri::command]
fn delete_event(state: State<'_, VaultState>, event_id: String) -> Result<(), String> {
    let id = parse_uuid(&event_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.delete_event(id).map_err(map_err)
}

#[tauri::command]
fn open_or_create_event_note(
    state: State<'_, VaultState>,
    event_id: String,
) -> Result<Note, String> {
    let id = parse_uuid(&event_id)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.open_or_create_event_note(id).map_err(map_err)
}

// --- Attachments (RAM-only transfer) ---

#[tauri::command]
fn add_attachment(
    state: State<'_, VaultState>,
    note_id: String,
    filename: String,
    mime_type: String,
    data_b64: String,
) -> Result<AttachmentMeta, String> {
    let nid = parse_uuid(&note_id)?;
    let bytes = Zeroizing::new(
        base64::engine::general_purpose::STANDARD
            .decode(data_b64)
            .map_err(map_err)?,
    );
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .add_attachment(nid, filename, mime_type, &bytes)
        .map_err(map_err)
}

#[tauri::command]
fn list_attachments_for_note(
    state: State<'_, VaultState>,
    note_id: String,
) -> Result<Vec<AttachmentMeta>, String> {
    let nid = parse_uuid(&note_id)?;
    let vault = state.vault.lock().map_err(map_err)?;
    vault.list_attachments_for_note(nid).map_err(map_err)
}

#[tauri::command]
fn read_attachment_b64(
    state: State<'_, VaultState>,
    attachment_id: String,
) -> Result<AttachmentReadPayload, String> {
    let aid = parse_uuid(&attachment_id)?;
    let vault = state.vault.lock().map_err(map_err)?;
    let (meta, bytes) = vault.read_attachment_bytes(aid).map_err(map_err)?;
    let data_b64 = base64::engine::general_purpose::STANDARD.encode(&*bytes);
    Ok(AttachmentReadPayload { meta, data_b64 })
}

// --- In-RAM Search & Backlinks ---

#[tauri::command]
fn search_in_ram(
    state: State<'_, VaultState>,
    query: String,
    limit: Option<usize>,
) -> Result<Vec<SearchHit>, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault
        .search_in_ram(&query, limit.unwrap_or(40))
        .map_err(map_err)
}

#[tauri::command]
fn backlinks_for_note(
    state: State<'_, VaultState>,
    note_id: String,
) -> Result<Vec<BacklinkRef>, String> {
    let nid = parse_uuid(&note_id)?;
    let vault = state.vault.lock().map_err(map_err)?;
    vault.backlinks_for_note(nid).map_err(map_err)
}

#[tauri::command]
fn all_tags(state: State<'_, VaultState>) -> Result<Vec<(String, usize)>, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    vault.all_tags().map_err(map_err)
}

// --- Post-Quantum .cxnotes.pq Backup & Dry-Run Verifier ---

#[tauri::command]
fn export_pq_backup_b64(
    state: State<'_, VaultState>,
    backup_passphrase: String,
) -> Result<String, String> {
    let pw = Zeroizing::new(backup_passphrase);
    let vault = state.vault.lock().map_err(map_err)?;
    let bytes = vault.export_pq_backup_bytes(pw.as_bytes()).map_err(map_err)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
fn verify_pq_backup_b64(
    state: State<'_, VaultState>,
    container_b64: String,
    backup_passphrase: String,
) -> Result<BackupVerificationReport, String> {
    let pw = Zeroizing::new(backup_passphrase);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(container_b64)
        .map_err(map_err)?;
    let vault = state.vault.lock().map_err(map_err)?;
    vault
        .verify_pq_backup(&bytes, pw.as_bytes())
        .map_err(map_err)
}

#[tauri::command]
fn restore_pq_backup_b64(
    state: State<'_, VaultState>,
    container_b64: String,
    backup_passphrase: String,
) -> Result<BackupVerificationReport, String> {
    let pw = Zeroizing::new(backup_passphrase);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(container_b64)
        .map_err(map_err)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault
        .restore_pq_backup(&bytes, pw.as_bytes())
        .map_err(map_err)
}

// --- Ciphertext-Only Zero-Knowledge Sync ---

#[tauri::command]
fn export_ciphertext_sync_json(state: State<'_, VaultState>) -> Result<String, String> {
    let vault = state.vault.lock().map_err(map_err)?;
    let bundle = vault.export_ciphertext_sync().map_err(map_err)?;
    serde_json::to_string(&bundle).map_err(map_err)
}

#[tauri::command]
fn import_ciphertext_sync_json(
    state: State<'_, VaultState>,
    bundle_json: String,
) -> Result<usize, String> {
    let bundle: CiphertextSyncBundle = serde_json::from_str(&bundle_json).map_err(map_err)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.import_ciphertext_sync(&bundle).map_err(map_err)
}

#[tauri::command]
fn sync_to_local_folder(
    state: State<'_, VaultState>,
    folder_path: String,
) -> Result<String, String> {
    let dir = PathBuf::from(&folder_path);
    fs::create_dir_all(&dir).map_err(map_err)?;
    let vault = state.vault.lock().map_err(map_err)?;
    let bundle = vault.export_ciphertext_sync().map_err(map_err)?;
    let target = dir.join("cryptex_sync.cxsync");
    let json = serde_json::to_vec(&bundle).map_err(map_err)?;
    fs::write(&target, json).map_err(map_err)?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
fn sync_from_local_folder(
    state: State<'_, VaultState>,
    folder_path: String,
) -> Result<usize, String> {
    let target = PathBuf::from(&folder_path).join("cryptex_sync.cxsync");
    let raw = fs::read(&target).map_err(map_err)?;
    let bundle: CiphertextSyncBundle = serde_json::from_slice(&raw).map_err(map_err)?;
    let mut vault = state.vault.lock().map_err(map_err)?;
    vault.import_ciphertext_sync(&bundle).map_err(map_err)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| PathBuf::from("."));
            let _ = fs::create_dir_all(&data_dir);
            let vault_path = data_dir.join("vault.cxdb");
            let profile = KdfProfile::current_platform();
            let vault = CryptexVault::open(&vault_path, profile)
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e.to_string()))?;

            app.manage(VaultState {
                vault: Mutex::new(vault),
                active_vault_path: Mutex::new(vault_path),
                data_dir,
            });
            Ok(())
        })
        .on_window_event(|window, event| match event {
            WindowEvent::Focused(false) => {
                let _ = window.emit("vault:window-blur", ());
            }
            WindowEvent::Destroyed => {
                if let Some(state) = window.try_state::<VaultState>() {
                    if let Ok(mut v) = state.vault.lock() {
                        v.lock();
                    }
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            vault_status,
            vault_path_info,
            list_vaults,
            select_vault,
            create_named_vault,
            vault_enable_biometric,
            vault_unlock_biometric,
            vault_disable_biometric,
            vault_create,
            vault_unlock,
            vault_lock,
            vault_configure_decoy,
            vault_get_settings,
            vault_save_settings,
            list_notebooks,
            create_notebook,
            update_notebook,
            delete_notebook,
            list_sections,
            create_section,
            delete_section,
            list_notes,
            list_locked_note_stubs,
            get_note,
            create_note,
            update_note,
            trash_note,
            restore_note,
            zero_wipe_note,
            list_note_versions,
            restore_note_version,
            get_or_create_daily_note,
            create_double_lock,
            list_double_locks,
            apply_double_lock_to_note,
            unlock_double_lock,
            lock_double_lock,
            list_events,
            create_event,
            update_event,
            delete_event,
            open_or_create_event_note,
            add_attachment,
            list_attachments_for_note,
            read_attachment_b64,
            search_in_ram,
            backlinks_for_note,
            all_tags,
            export_pq_backup_b64,
            verify_pq_backup_b64,
            restore_pq_backup_b64,
            export_ciphertext_sync_json,
            import_ciphertext_sync_json,
            sync_to_local_folder,
            sync_from_local_folder,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CryptexNotes");
}
