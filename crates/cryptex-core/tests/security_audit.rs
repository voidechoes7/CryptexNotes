use std::fs;

use cryptex_core::aead::{
    build_record_aad, decrypt_attachment_chunk, decrypt_xchacha20, encrypt_attachment_chunk,
    encrypt_xchacha20, pad_to_bucket, unpad_from_bucket,
};
use cryptex_core::kdf::{derive_kek_argon2id, KdfParams, KdfProfile};
use cryptex_core::{
    CryptexError, CryptexVault, EventPriority, RecordType, RecurrenceRule, SketchBlock,
    VaultCompartmentKind,
};
use tempfile::tempdir;
use uuid::Uuid;

/// Helper: uses minimum compliant Argon2id floor (64 MiB, t=3, p=2) for fast yet policy-compliant tests.
fn fast_compliant_kdf() -> KdfParams {
    let mut p = KdfParams::for_profile(KdfProfile::Mobile);
    p.m_cost_kib = 65_536;
    p.t_cost = 3;
    p.p_cost = 2;
    p
}

#[test]
fn test_aead_roundtrip_and_tamper_resistance() {
    let key = [0x42u8; 32];
    let id = Uuid::new_v4();
    let created_ms = 1_765_000_000_000i64;
    let aad = build_record_aad(&id, RecordType::Note, 1, created_ms);
    let secret = b"TOP_SECRET_QUANTUM_SEED_PHRASE_ALPHA_9981";

    let padded = pad_to_bucket(secret);
    assert_eq!(padded.len(), 512, "small payload must pad to 512-byte bucket");

    let mut ct = encrypt_xchacha20(&key, &padded, &aad).expect("encrypt ok");

    // Verify zero plaintext leakage inside ciphertext
    assert!(
        !ct.windows(secret.len()).any(|w| w == secret),
        "ciphertext must not contain plaintext"
    );

    // Normal decrypt succeeds
    let pt_padded = decrypt_xchacha20(&key, &ct, &aad).expect("decrypt ok");
    let pt = unpad_from_bucket(&pt_padded).expect("unpad ok");
    assert_eq!(pt.as_slice(), secret);

    // 1. Bitflip in ciphertext body -> MUST fail AEAD auth
    let mid = ct.len() / 2;
    ct[mid] ^= 0x01;
    assert!(matches!(
        decrypt_xchacha20(&key, &ct, &aad),
        Err(CryptexError::AuthenticationFailed)
    ));
    ct[mid] ^= 0x01;

    // 2. Bitflip in Poly1305 tag -> MUST fail AEAD auth
    let last = ct.len() - 1;
    ct[last] ^= 0x80;
    assert!(matches!(
        decrypt_xchacha20(&key, &ct, &aad),
        Err(CryptexError::AuthenticationFailed)
    ));
    ct[last] ^= 0x80;

    // 3. AAD tampering: different UUID, different RecordType, different version, different timestamp
    let bad_uuid_aad = build_record_aad(&Uuid::new_v4(), RecordType::Note, 1, created_ms);
    assert!(matches!(
        decrypt_xchacha20(&key, &ct, &bad_uuid_aad),
        Err(CryptexError::AuthenticationFailed)
    ));

    let bad_type_aad = build_record_aad(&id, RecordType::CalendarEvent, 1, created_ms);
    assert!(matches!(
        decrypt_xchacha20(&key, &ct, &bad_type_aad),
        Err(CryptexError::AuthenticationFailed)
    ));

    let bad_ver_aad = build_record_aad(&id, RecordType::Note, 2, created_ms);
    assert!(matches!(
        decrypt_xchacha20(&key, &ct, &bad_ver_aad),
        Err(CryptexError::AuthenticationFailed)
    ));

    let bad_ts_aad = build_record_aad(&id, RecordType::Note, 1, created_ms + 1);
    assert!(matches!(
        decrypt_xchacha20(&key, &ct, &bad_ts_aad),
        Err(CryptexError::AuthenticationFailed)
    ));
}

#[test]
fn test_argon2id_anti_downgrade_and_anti_oom_policy() {
    let salt = [0x11u8; 32];

    // Downgrade memory below 64 MiB -> REJECT
    let weak_mem = KdfParams {
        m_cost_kib: 32_768,
        t_cost: 4,
        p_cost: 2,
        salt,
    };
    assert!(matches!(
        derive_kek_argon2id(b"pass", None, &weak_mem, KdfProfile::Desktop),
        Err(CryptexError::WeakKdfParams(_))
    ));

    // Downgrade iterations below 3 -> REJECT
    let weak_t = KdfParams {
        m_cost_kib: 65_536,
        t_cost: 2,
        p_cost: 2,
        salt,
    };
    assert!(matches!(
        derive_kek_argon2id(b"pass", None, &weak_t, KdfProfile::Mobile),
        Err(CryptexError::WeakKdfParams(_))
    ));

    // Mobile OOM ceiling (> 128 MiB) -> REJECT (protects iOS Jetsam / Android)
    let oom_mobile = KdfParams {
        m_cost_kib: 262_144,
        t_cost: 4,
        p_cost: 2,
        salt,
    };
    assert!(matches!(
        derive_kek_argon2id(b"pass", None, &oom_mobile, KdfProfile::Mobile),
        Err(CryptexError::ExcessiveKdfParams(_))
    ));

    // Desktop DoS ceiling (> 512 MiB) -> REJECT
    let oom_desktop = KdfParams {
        m_cost_kib: 1_048_576,
        t_cost: 5,
        p_cost: 4,
        salt,
    };
    assert!(matches!(
        derive_kek_argon2id(b"pass", None, &oom_desktop, KdfProfile::Desktop),
        Err(CryptexError::ExcessiveKdfParams(_))
    ));

    // Hardware pepper changes derived key deterministically
    let valid = fast_compliant_kdf();
    let k_no_pepper = derive_kek_argon2id(b"same-pass", None, &valid, KdfProfile::Mobile).unwrap();
    let k_with_pepper =
        derive_kek_argon2id(b"same-pass", Some(b"android-keystore-pepper-32b"), &valid, KdfProfile::Mobile)
            .unwrap();
    assert_ne!(&*k_no_pepper, &*k_with_pepper);
}

#[test]
fn test_forensic_zero_plaintext_on_disk() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("vault.cxdb");

    let secret_markers = [
        "OPERACION_NEBULA_SECRETA_771",
        "CLAVE_BANCO_SUIZO_994422",
        "finanzas/offshore2026",
        "REUNION_CRITICA_CONSEJO_DIRECTIVO",
        "CONTRATO_CONFIDENCIAL_PDF_CONTENIDO",
        "BOCETO_ARQUITECTURA_LLAVES_SECRETO",
    ];

    {
        let mut vault = CryptexVault::open(&db_path, KdfProfile::Mobile).unwrap();
        vault
            .create_vault(b"UltraStrongMasterPass!2026", None, Some(fast_compliant_kdf()))
            .unwrap();

        let nb = vault
            .create_notebook(
                "Cuaderno Secreto Nebula".to_string(),
                "lock".to_string(),
                "#10F5A0".to_string(),
                None,
            )
            .unwrap();

        let mut note = vault
            .create_note(
                nb.id,
                None,
                None,
                secret_markers[0].to_string(),
                format!("{{\"body\":\"{}\"}}", secret_markers[1]),
                secret_markers[1].to_string(),
                vec![secret_markers[2].to_string()],
                Some("2026-12-13".to_string()),
                None,
            )
            .unwrap();

        note.sketches.push(SketchBlock {
            id: Uuid::new_v4(),
            title: secret_markers[5].to_string(),
            width: 800,
            height: 600,
            strokes_json: "[{\"points\":[[0,0],[10,20]]}]".to_string(),
            updated_at_ms: 1_765_000_000_000,
        });
        vault.update_note(note.clone(), true).unwrap();

        vault
            .create_event(
                secret_markers[3].to_string(),
                "Detalles confidenciales de la junta".to_string(),
                "2026-12-13".to_string(),
                1_765_600_000_000,
                1_765_603_600_000,
                false,
                EventPriority::Critical,
                "#F59E0B".to_string(),
                RecurrenceRule::None,
                vec![secret_markers[2].to_string()],
                Some(note.id),
                Some(15),
                true,
            )
            .unwrap();

        vault
            .add_attachment(
                note.id,
                "contrato_confidencial.pdf".to_string(),
                "application/pdf".to_string(),
                secret_markers[4].as_bytes(),
            )
            .unwrap();

        vault.lock();
    }

    // Forensic scan across ALL files in vault directory (vault.cxdb, -wal, -shm)
    for entry in fs::read_dir(dir.path()).unwrap() {
        let path = entry.unwrap().path();
        let raw_bytes = fs::read(&path).unwrap();
        for marker in &secret_markers {
            let needle = marker.as_bytes();
            assert!(
                !raw_bytes.windows(needle.len()).any(|w| w == needle),
                "FORENSIC LEAK DETECTED: plaintext '{}' found on disk in {:?}",
                marker,
                path
            );
        }
    }
}

#[test]
fn test_decoy_duress_mode_isolation_and_plausible_deniability() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("duress.cxdb");

    let mut vault = CryptexVault::open(&db_path, KdfProfile::Mobile).unwrap();
    vault
        .create_vault(b"RealMasterPass2026!", None, Some(fast_compliant_kdf()))
        .unwrap();

    let nb = vault.list_notebooks().unwrap()[0].clone();
    vault
        .create_note(
            nb.id,
            None,
            None,
            "Semilla Hardware Wallet".to_string(),
            "{}".to_string(),
            "PALABRA_SECRETA_REAL_ONLY_XYZ".to_string(),
            vec!["crypto/cold".to_string()],
            None,
            None,
        )
        .unwrap();

    vault
        .configure_decoy_vault(
            b"TravelDecoyPass2026!",
            None,
            vec![(
                "Receta de pasta".to_string(),
                "Tomate, albahaca, aceite de oliva y ajo.".to_string(),
            )],
        )
        .unwrap();

    // Unlock with Decoy passphrase -> ONLY benign decoy data visible
    vault.lock();
    vault.unlock(b"TravelDecoyPass2026!", None).unwrap();
    assert_eq!(
        vault.active_compartment_kind().unwrap(),
        VaultCompartmentKind::Decoy
    );
    let decoy_notes = vault.list_notes(true).unwrap();
    assert_eq!(decoy_notes.len(), 1);
    assert_eq!(decoy_notes[0].title, "Receta de pasta");
    assert!(vault.search_in_ram("PALABRA_SECRETA_REAL", 10).unwrap().is_empty());

    // Unlock with Real passphrase -> Real notes intact, Decoy notes completely hidden
    vault.lock();
    vault.unlock(b"RealMasterPass2026!", None).unwrap();
    assert_eq!(
        vault.active_compartment_kind().unwrap(),
        VaultCompartmentKind::Real
    );
    let real_hits = vault.search_in_ram("PALABRA_SECRETA_REAL", 10).unwrap();
    assert_eq!(real_hits.len(), 1);
    assert!(vault.search_in_ram("Receta de pasta", 10).unwrap().is_empty());
}

#[test]
fn test_double_lock_vault_lock_compartment() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("double_lock.cxdb");

    let mut vault = CryptexVault::open(&db_path, KdfProfile::Mobile).unwrap();
    vault
        .create_vault(b"MainVaultPass!", None, Some(fast_compliant_kdf()))
        .unwrap();

    let nb = vault.list_notebooks().unwrap()[0].clone();
    let note = vault
        .create_note(
            nb.id,
            None,
            None,
            "Claves de Respaldo Nivel 5".to_string(),
            "{}".to_string(),
            "ULTRA_SENSITIVE_DOUBLE_LOCK_TOKEN".to_string(),
            vec!["secreto/doble-candado".to_string()],
            None,
            None,
        )
        .unwrap();

    let dl = vault
        .create_double_lock("Bóveda Privada".to_string(), b"SecondLockPass#99")
        .unwrap();
    vault.apply_double_lock_to_note(note.id, dl.id).unwrap();

    // Relock main vault and unlock again -> double-locked note MUST stay encrypted & unindexed
    vault.lock();
    vault.unlock(b"MainVaultPass!", None).unwrap();

    assert!(matches!(
        vault.get_note(note.id),
        Err(CryptexError::DoubleLockRequired)
    ));
    assert_eq!(vault.list_locked_note_stubs().unwrap().len(), 1);
    assert!(
        vault
            .search_in_ram("ULTRA_SENSITIVE_DOUBLE_LOCK_TOKEN", 10)
            .unwrap()
            .is_empty(),
        "double-locked note must NOT be indexed in RAM before secondary unlock"
    );

    // Wrong secondary passphrase fails
    assert!(matches!(
        vault.unlock_double_lock(dl.id, b"WrongSecondaryPass"),
        Err(CryptexError::InvalidDoubleLockPassphrase)
    ));

    // Correct secondary passphrase decrypts note and indexes it in RAM
    let unlocked = vault.unlock_double_lock(dl.id, b"SecondLockPass#99").unwrap();
    assert_eq!(unlocked, 1);
    let decrypted = vault.get_note(note.id).unwrap();
    assert_eq!(decrypted.content_text, "ULTRA_SENSITIVE_DOUBLE_LOCK_TOKEN");
    assert_eq!(
        vault
            .search_in_ram("ULTRA_SENSITIVE_DOUBLE_LOCK_TOKEN", 10)
            .unwrap()
            .len(),
        1
    );

    // Re-locking double lock immediately removes it from RAM again
    vault.lock_double_lock(dl.id).unwrap();
    assert!(matches!(
        vault.get_note(note.id),
        Err(CryptexError::DoubleLockRequired)
    ));
    assert!(vault
        .search_in_ram("ULTRA_SENSITIVE_DOUBLE_LOCK_TOKEN", 10)
        .unwrap()
        .is_empty());
}

#[test]
fn test_version_history_wikilinks_ram_search_and_zeroize_purge() {
    let mut vault = CryptexVault::open_in_memory(KdfProfile::Mobile).unwrap();
    vault
        .create_vault(b"SearchTestPass!", None, Some(fast_compliant_kdf()))
        .unwrap();

    let nb = vault.list_notebooks().unwrap()[0].clone();
    let target = vault
        .create_note(
            nb.id,
            None,
            None,
            "Arquitectura Post-Cuántica".to_string(),
            "{}".to_string(),
            "Especificación inicial de ML-KEM-1024".to_string(),
            vec!["seguridad/pqc/2026".to_string()],
            None,
            None,
        )
        .unwrap();

    // Update note twice with version snapshots
    let mut edited = target.clone();
    edited.content_text = "Especificación v2 con ML-DSA-87 y Ed25519".to_string();
    edited.content_json = "{\"v\":2}".to_string();
    vault.update_note(edited.clone(), true).unwrap();

    let versions = vault.list_note_versions(target.id).unwrap();
    assert_eq!(versions.len(), 1);
    assert_eq!(versions[0].content_text, "Especificación inicial de ML-KEM-1024");

    // Restore v1 from version history
    let restored = vault
        .restore_note_version(target.id, versions[0].id)
        .unwrap();
    assert_eq!(restored.content_text, "Especificación inicial de ML-KEM-1024");

    // Create a note linking via [[WikiLink]]
    let linker = vault
        .create_note(
            nb.id,
            None,
            None,
            "Minuta de Auditoría".to_string(),
            "{}".to_string(),
            "Revisamos [[Arquitectura Post-Cuántica]] y validamos CNSA 2.0.".to_string(),
            vec!["seguridad/auditoria".to_string()],
            None,
            None,
        )
        .unwrap();

    // Nested tag prefix search (#seguridad matches #seguridad/pqc/2026 and #seguridad/auditoria)
    let tag_hits = vault.search_in_ram("#seguridad", 20).unwrap();
    assert_eq!(tag_hits.len(), 2);

    // Backlinks resolved in RAM
    let backlinks = vault.backlinks_for_note(target.id).unwrap();
    assert_eq!(backlinks.len(), 1);
    assert_eq!(backlinks[0].source_note_id, linker.id);

    // RAM index is populated while unlocked and purged to 0 on lock
    assert!(vault.ram_index_len() >= 3);
    vault.lock();
    assert_eq!(vault.ram_index_len(), 0);
    assert!(matches!(
        vault.search_in_ram("CNSA", 10),
        Err(CryptexError::VaultLocked)
    ));
}

#[test]
fn test_streaming_attachment_chunks_integrity_and_anti_reorder() {
    let mut vault = CryptexVault::open_in_memory(KdfProfile::Mobile).unwrap();
    vault
        .create_vault(b"AttachPass2026!", None, Some(fast_compliant_kdf()))
        .unwrap();

    let nb = vault.list_notebooks().unwrap()[0].clone();
    let note = vault
        .create_note(
            nb.id,
            None,
            None,
            "Nota con PDF y Audio".to_string(),
            "{}".to_string(),
            "Adjunto grande en streaming".to_string(),
            vec![],
            None,
            None,
        )
        .unwrap();

    // > 140 KiB -> spans 3 encrypted 64 KiB chunks
    let large_payload: Vec<u8> = (0..145_000).map(|i| (i % 251) as u8).collect();
    let meta = vault
        .add_attachment(
            note.id,
            "voice_memo.ogg".to_string(),
            "audio/ogg".to_string(),
            &large_payload,
        )
        .unwrap();
    assert_eq!(meta.chunk_count, 3);

    let (read_meta, decrypted) = vault.read_attachment_bytes(meta.id).unwrap();
    assert_eq!(read_meta.filename, "voice_memo.ogg");
    assert_eq!(decrypted.as_slice(), large_payload.as_slice());

    // Low-level chunk reordering & truncation attack check
    let file_dek = [0x99u8; 32];
    let att_id = Uuid::new_v4();
    let c0 = encrypt_attachment_chunk(&file_dek, &att_id, 0, false, b"chunk-zero").unwrap();
    let c1 = encrypt_attachment_chunk(&file_dek, &att_id, 1, true, b"chunk-one").unwrap();

    // Reordering chunk 1 into position 0 fails
    assert!(matches!(
        decrypt_attachment_chunk(&file_dek, &att_id, 0, false, &c1),
        Err(CryptexError::AuthenticationFailed)
    ));
    // Truncation attack (pretending chunk 0 is final) fails
    assert!(matches!(
        decrypt_attachment_chunk(&file_dek, &att_id, 0, true, &c0),
        Err(CryptexError::AuthenticationFailed)
    ));
}

#[test]
fn test_post_quantum_backup_ml_kem_1024_and_ml_dsa_87_dry_run_and_tamper() {
    let mut vault = CryptexVault::open_in_memory(KdfProfile::Mobile).unwrap();
    vault
        .create_vault(b"VaultOriginPass!", None, Some(fast_compliant_kdf()))
        .unwrap();

    let daily = vault
        .get_or_create_daily_note("2026-12-13".to_string())
        .unwrap();
    let ev = vault
        .create_event(
            "Renovación Certificado HSM".to_string(),
            "Crítico antes de medianoche".to_string(),
            "2026-12-13".to_string(),
            1_765_600_000_000,
            1_765_607_200_000,
            false,
            EventPriority::Critical,
            "#EF4444".to_string(),
            RecurrenceRule::Yearly,
            vec!["infra/hsm".to_string()],
            Some(daily.id),
            Some(60),
            true,
        )
        .unwrap();
    vault
        .add_attachment(
            daily.id,
            "diagrama.png".to_string(),
            "image/png".to_string(),
            b"\x89PNG-fake-encrypted-image-bytes",
        )
        .unwrap();

    // Export .cxnotes.pq Post-Quantum backup
    let pq_bytes = vault.export_pq_backup_bytes(b"BackupPQPassphrase#2026").unwrap();

    // Ensure zero plaintext inside .cxnotes.pq
    assert!(!pq_bytes
        .windows(b"Renovacion".len())
        .any(|w| w == b"Renovacion"));
    assert!(!pq_bytes
        .windows(b"HSM".len())
        .any(|w| w == b"HSM"));

    // Dry-Run Backup Verifier succeeds WITHOUT altering active vault
    let report = vault
        .verify_pq_backup(&pq_bytes, b"BackupPQPassphrase#2026")
        .unwrap();
    assert!(report.ed25519_valid);
    assert!(report.ml_dsa_87_valid);
    assert!(report.ml_kem_1024_valid);
    assert!(report.aead_integrity_valid);
    assert_eq!(report.event_count, 1);
    assert_eq!(report.attachment_count, 1);
    assert!(report.note_count >= 2);

    // Wrong passphrase fails
    assert!(matches!(
        vault.verify_pq_backup(&pq_bytes, b"WrongBackupPass"),
        Err(CryptexError::InvalidPassphrase)
    ));

    // Tampering with a single byte inside container fails signature verification (Ed25519 / ML-DSA-87)
    let mut tampered = pq_bytes.clone();
    let idx = tampered.len() / 2;
    tampered[idx] ^= 0x01;
    assert!(
        vault
            .verify_pq_backup(&tampered, b"BackupPQPassphrase#2026")
            .is_err(),
        "tampered .cxnotes.pq backup MUST be rejected"
    );

    // Restore into a completely separate fresh vault
    let mut restored_vault = CryptexVault::open_in_memory(KdfProfile::Mobile).unwrap();
    restored_vault
        .create_vault(b"FreshDevicePass!", None, Some(fast_compliant_kdf()))
        .unwrap();
    let restore_report = restored_vault
        .restore_pq_backup(&pq_bytes, b"BackupPQPassphrase#2026")
        .unwrap();
    assert!(restore_report.ml_dsa_87_valid);
    assert!(restored_vault.list_events().unwrap().iter().any(|e| e.id == ev.id));
    let restored_note = restored_vault.get_note(daily.id).unwrap();
    assert_eq!(restored_note.daily_date.as_deref(), Some("2026-12-13"));
}

#[test]
fn test_ciphertext_only_sync_zero_plaintext_and_integrity() {
    let dir = tempdir().unwrap();
    let db_a = dir.path().join("device_a.cxdb");
    let db_b = dir.path().join("device_b.cxdb");

    // Initialize Device A and copy vault file to Device B (same Master Key / Salt)
    let mut vault_a = CryptexVault::open(&db_a, KdfProfile::Mobile).unwrap();
    vault_a
        .create_vault(b"SharedSyncPass2026!", None, Some(fast_compliant_kdf()))
        .unwrap();
    vault_a.lock();
    fs::copy(&db_a, &db_b).unwrap();

    // Device A writes a new secret note
    vault_a.unlock(b"SharedSyncPass2026!", None).unwrap();
    let nb_a = vault_a.list_notebooks().unwrap()[0].clone();
    let new_note = vault_a
        .create_note(
            nb_a.id,
            None,
            None,
            "Sincronización Zero-Knowledge".to_string(),
            "{}".to_string(),
            "SECRET_SYNC_PAYLOAD_NEVER_PLAINTEXT_8821".to_string(),
            vec!["sync/test".to_string()],
            None,
            None,
        )
        .unwrap();

    let bundle = vault_a.export_ciphertext_sync().unwrap();
    let serialized_bundle = serde_json::to_vec(&bundle).unwrap();

    // Verify ZERO plaintext leaves the device in the sync bundle
    let needle = b"SECRET_SYNC_PAYLOAD_NEVER_PLAINTEXT_8821";
    assert!(
        !serialized_bundle.windows(needle.len()).any(|w| w == needle),
        "sync bundle must contain ONLY opaque ciphertext"
    );

    // Device B imports ciphertext bundle and decrypts the synced note
    let mut vault_b = CryptexVault::open(&db_b, KdfProfile::Mobile).unwrap();
    vault_b.unlock(b"SharedSyncPass2026!", None).unwrap();
    let applied = vault_b.import_ciphertext_sync(&bundle).unwrap();
    assert!(applied >= 1);

    let synced = vault_b.get_note(new_note.id).unwrap();
    assert_eq!(synced.content_text, "SECRET_SYNC_PAYLOAD_NEVER_PLAINTEXT_8821");

    // Tampered sync bundle fails hash verification
    let mut bad_bundle = bundle;
    bad_bundle.records[0].payload_ct[0] ^= 0xFF;
    assert!(matches!(
        vault_b.import_ciphertext_sync(&bad_bundle),
        Err(CryptexError::AuthenticationFailed)
    ));
}

#[test]
fn test_live_pq_seal_and_biometric_key_slot() {
    let dir = tempdir().unwrap();
    let db_path = dir.path().join("bio_pq.cxdb");

    let mut vault = CryptexVault::open(&db_path, KdfProfile::Mobile).unwrap();
    let st = vault
        .create_vault(b"MasterBiometricPass!2026", None, Some(fast_compliant_kdf()))
        .unwrap();

    // Live Post-Quantum ML-KEM-1024 + ML-DSA-87 seal must be verified immediately
    assert!(st.pq_live_verified);
    assert!(st.pq_fingerprint.is_some());
    assert!(!st.biometric_enabled);

    // Enroll biometric Key Slot #2 -> returns 32-byte random token
    let bio_token = vault.enable_biometric_unlock().unwrap();
    assert!(vault.status().unwrap().biometric_enabled);

    // Lock vault and unlock via biometric token
    vault.lock();
    assert!(!vault.is_unlocked());
    let wrong_token = [0xAAu8; 32];
    assert!(vault.unlock_with_biometric_token(&wrong_token).is_err());

    let unlocked_st = vault.unlock_with_biometric_token(&bio_token).unwrap();
    assert!(unlocked_st.unlocked);
    assert!(unlocked_st.pq_live_verified);
    assert!(unlocked_st.biometric_enabled);

    // Disable biometric -> Slot #2 overwritten with CSPRNG chaff -> old token rejected
    vault.disable_biometric_unlock().unwrap();
    assert!(!vault.status().unwrap().biometric_enabled);
    vault.lock();
    assert!(vault.unlock_with_biometric_token(&bio_token).is_err());
}
