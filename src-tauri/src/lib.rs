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
    vault_path: PathBuf,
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
fn vault_path_info(state: State<'_, VaultState>) -> String {
    state.vault_path.to_string_lossy().into_owned()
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
                vault_path,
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
