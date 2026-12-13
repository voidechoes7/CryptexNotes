<div align="center">

<img src="assets/logo-original.jpg" alt="CryptexNotes — Zero-Knowledge Post-Quantum Vault" width="440" />

# CryptexNotes

### Notas Personales Ultra Seguras · Diario Cifrado · Calendario de Eventos Críticos

**Arquitectura Zero-Knowledge · Criptografía Post-Cuántica (NSA CNSA 2.0 / NIST FIPS 203 & 204) · Rust Puro (`#![forbid(unsafe_code)]`) + Tauri 2**

[![Release](https://img.shields.io/github/v/release/voidechoes7/CryptexNotes?style=for-the-badge&color=10F5A0&labelColor=070A0F)](https://github.com/voidechoes7/CryptexNotes/releases/latest)
[![Rust Forbid Unsafe](https://img.shields.io/badge/Rust-forbid(unsafe__code)-10F5A0?style=for-the-badge&logo=rust&labelColor=070A0F)](crates/cryptex-core/src/lib.rs)
[![Post-Quantum](https://img.shields.io/badge/NIST%20PQC-ML--KEM--1024%20%2B%20ML--DSA--87-00F0FF?style=for-the-badge&labelColor=070A0F)](crates/cryptex-core/src/pq_backup.rs)
[![Android Offline](https://img.shields.io/badge/Android%20APK-0%20INTERNET%20%7C%20FLAG__SECURE-F59E0B?style=for-the-badge&logo=android&labelColor=070A0F)](scripts/audit_android_apk.sh)
[![License](https://img.shields.io/badge/License-MIT%20%2F%20Apache--2.0-94A3B8?style=for-the-badge&labelColor=070A0F)](Cargo.toml)

[**Descargar Última Versión (v0.1.0)**](https://github.com/voidechoes7/CryptexNotes/releases/latest) · [**Features Principales**](#-features-principales) · [**Quick User Manual**](#-quick-user-manual-guía-rápida) · [**Arquitectura CNSA 2.0**](#-arquitectura-criptográfica-zero-knowledge--post-cuántica)

</div>

---

## Descarga Directa Multiplataforma (`v0.1.0`)

Todos los binarios se compilan automáticamente en GitHub Actions tras superar las pruebas criptográficas, forenses y de frontend, acompañados de sumas verificables **`SHA256SUMS.txt`**:

| Plataforma | Formato | Seguridad Nativa | Descarga |
| :--- | :--- | :--- | :--- |
| **Windows** | Instalador `.exe` (NSIS) | CSP sin red (`connect-src 'none'`), Argon2id `128 MiB t=5` | [**Descargar para Windows (.exe)**](https://github.com/voidechoes7/CryptexNotes/releases/latest) |
| **Android** | `.apk` Firmado Offline | **Cero permiso `INTERNET`** (auditado con `aapt2`), `FLAG_SECURE`, `allowBackup=false` | [**Descargar para Android (.apk)**](https://github.com/voidechoes7/CryptexNotes/releases/latest/download/CryptexNotes-android-offline.apk) |
| **iOS** | `.ipa` Unsigned (Sideloadly) | Soporte app **Archivos** (`UIFileSharingEnabled`), Face ID, techo anti-OOM Jetsam | [**Descargar para iOS (.ipa)**](https://github.com/voidechoes7/CryptexNotes/releases/latest/download/CryptexNotes-ios-unsigned-sideloadly.ipa) |
| **Linux** | `.deb` y `.AppImage` | Cifrado local SQLite opaco + `PRAGMA secure_delete=ON` | [**Descargar para Linux (.deb / .AppImage)**](https://github.com/voidechoes7/CryptexNotes/releases/latest) |
| **Verificación** | `SHA256SUMS.txt` | Integridad criptográfica de todos los artefactos | [**Ver SHA256SUMS.txt**](https://github.com/voidechoes7/CryptexNotes/releases/latest/download/SHA256SUMS.txt) |

---

## Diseño Visual: Escritorio, Móvil y 6 Variantes del Logo

<table>
  <tr>
    <td width="68%" valign="top">
      <img src="docs/images/desktop-ui.jpg" alt="CryptexNotes Escritorio — Liquid Obsidian" />
      <p align="center"><em>Escritorio: 3 paneles fluidos (Cuadernos · Tarjetas · Editor de Bloques + Inspector de Backlinks/Versiones) y modo Focus Zen</em></p>
    </td>
    <td width="32%" valign="top">
      <img src="docs/images/mobile-ui.jpg" alt="CryptexNotes Móvil — Today Command Center" />
      <p align="center"><em>Móvil: Today Command Center, Calendario Cifrado y barra ergonómica (&ge;48px)</em></p>
    </td>
  </tr>
</table>

<p align="center">
  <img src="docs/images/logo-variants.jpg" alt="6 Variantes In-App del Logo CryptexNotes" width="840" />
  <br />
  <em>6 temas curados (Liquid Obsidian, Cyberpunk Neon, Emerald Velvet, Nord Frost, Parchment Ivory, OLED Pitch Black) + 6 variantes in-app del emblema</em>
</p>

---

## Features Principales

### 1. Cero Texto Plano en Disco & Criptografía Post-Cuántica (NSA CNSA 2.0)
- **Cifrado individual por objeto**: cada nota, versión, evento de calendario, boceto y adjunto se cifra con una **DEK aleatoria de 256 bits** usando **`XChaCha20-Poly1305`** con **AAD** vinculando `(UUID, tipo, versión, timestamp_creación)` y relleno por clases de tamaño.
- **Cero FTS5, cero `LocalStorage`, cero `IndexedDB`**: `vault.cxdb` almacena únicamente blobs opacos con `PRAGMA secure_delete = ON` y `PRAGMA temp_store = MEMORY`.
- **Búsqueda instantánea 100% en RAM**: el índice full-text + `#etiquetas/anidadas` + grafo `[[WikiLinks]]` vive exclusivamente en RAM y se purga con `Zeroize` al bloquear o cerrar la app.
- **Respaldo Post-Cuántico `.cxnotes.pq`**: combina **NIST FIPS 203 `ML-KEM-1024`** + `Argon2id v19` + `SHA3-512` + `XChaCha20-Poly1305`, sellado con firma híbrida **`Ed25519` + NIST FIPS 204 `ML-DSA-87`** y auditado antes de restaurar con el **Dry-Run Backup Verifier**.

### 2. Organización estilo OneNote + Editor Ultra Rico E2EE
- **Espacios / Cuadernos → Secciones → Páginas y Subpáginas** con colores, portadas visuales, fijadas, favoritos, papelera con **Zero-Wipe** e **Historial de Versiones Cifrado**.
- **Editor de Bloques (TipTap / ProseMirror)**: menú rápido `/`, atajos Markdown, **Callouts** (*Info / Alerta / Secreto*), **Toggles** colapsables, **Tablas editables**, código con resaltado de sintaxis, fórmulas **LaTeX / KaTeX**, diagramas **Mermaid**, listas de verificación y **`[[WikiLinks]]` + Backlinks**.
- **Lienzo de Dibujo a Mano Alzada** (mouse/dedo/stylus guardado cifrado en la nota) + **Adjuntos E2EE en Streaming** (imágenes, PDF y notas de voz grabadas offline con vista previa exclusiva en RAM sin caché en disco).
- **5 Plantillas Integradas**: *Nota de Reunión Crítica*, *Diario Diario*, *Registro de Incidentes*, *Nota Técnica* y *Checklist de Viaje*.

### 3. Calendario Cifrado & Vista "Hoy / Command Center"
- **4 Vistas 100% Cifradas**: *Mes*, *Semana*, *Agenda* y *Línea de Tiempo Diaria*.
- **Notas Diarias Automáticas (*Daily Journal*)**: toca cualquier fecha para abrir o crear la entrada de diario cifrada de ese día.
- **Vínculo 1-clic Evento ↔ Nota**: cada reunión o hito crítico enlaza directamente a su nota de preparación o minuta.
- **Recordatorios 100% Locales Offline**: cero servidores push; incluye máscara privada de pantalla bloqueada (*"Evento en CryptexNotes"*).

### 4. OPSEC Avanzado
- **Modo Coacción / Bóveda Señuelo (*Travel Mode*)**: tabla fija de 4 Key Slots (256 bytes c/u) con relleno CSPRNG indistinguible; una frase alternativa abre una bóveda limpia y creíble sin revelar tus notas reales.
- **Doble Candado (*Vault Lock*)**: protege cuadernos o notas individuales con una segunda contraseña independiente.
- **Sincronización *Ciphertext-Only***: sincroniza únicamente blobs cifrados opacos por carpeta local, Syncthing, iCloud, Drive o WebDAV.
- **Auto-Bloqueo y Limpieza**: bloqueo automático por inactividad o al pasar a segundo plano + limpieza automática del portapapeles.

---

## Quick User Manual (Guía Rápida)

### Instalación por Plataforma

<details open>
<summary><b>Windows (.exe NSIS)</b></summary>

1. Descarga `CryptexNotes_*_x64-setup.exe` desde [**Releases**](https://github.com/voidechoes7/CryptexNotes/releases/latest).
2. Verifica opcionalmente el hash con PowerShell: `Get-FileHash .\CryptexNotes_*_x64-setup.exe -Algorithm SHA256` y compáralo con `SHA256SUMS.txt`.
3. Ejecuta el instalador (modo usuario, sin privilegios de administrador) y abre **CryptexNotes**.
</details>

<details open>
<summary><b>Android (.apk Offline — Cero Permiso INTERNET)</b></summary>

1. Descarga [`CryptexNotes-android-offline.apk`](https://github.com/voidechoes7/CryptexNotes/releases/latest/download/CryptexNotes-android-offline.apk) en tu teléfono.
2. Habilita *Instalar apps desconocidas* para tu navegador o gestor de archivos e instala el APK.
3. La app cuenta con **`FLAG_SECURE`** (bloquea capturas y vista previa en multitarea), `allowBackup=false` y **cero permiso `INTERNET`**.
4. Para sincronizar entre dispositivos en Android offline, usa **Bóveda PQ & OPSEC → Sync Ciphertext-Only** apuntando a una carpeta local compartida con **Syncthing**.
</details>

<details open>
<summary><b>iOS (.ipa Unsigned vía Sideloadly + app Archivos)</b></summary>

1. Descarga [`CryptexNotes-ios-unsigned-sideloadly.ipa`](https://github.com/voidechoes7/CryptexNotes/releases/latest/download/CryptexNotes-ios-unsigned-sideloadly.ipa) en tu computadora.
2. Abre [**Sideloadly**](https://sideloadly.io/), conecta tu iPhone/iPad por cable, arrastra el `.ipa`, introduce tu Apple ID y pulsa **Start**.
3. En iOS ve a *Ajustes → General → VPN y gestión de dispositivos* y confía en tu certificado de desarrollador.
4. La carpeta de documentos de CryptexNotes aparece automáticamente en la app **Archivos** (`UIFileSharingEnabled`) para importar/exportar respaldos `.cxnotes.pq`.
</details>

<details>
<summary><b>Linux (.deb / .AppImage)</b></summary>

- **Debian / Ubuntu**: `sudo dpkg -i CryptexNotes_*_amd64.deb` (o `sudo apt install ./CryptexNotes_*_amd64.deb`).
- **AppImage universal**: `chmod +x CryptexNotes_*.AppImage && ./CryptexNotes_*.AppImage`.
</details>

---

### Primeros Pasos en 3 Minutos

1. **Crea tu Bóveda Maestra**: al abrir CryptexNotes por primera vez, elige una frase maestra fuerte (recomendado 14+ caracteres; opcionalmente agrega un *Hardware Pepper*). La llave se deriva localmente con `Argon2id v19`.
2. **Navega y Captura**:
   - Pulsa **`Hoy · Command Center`** para ver tus eventos críticos del día, abrir tu **Diario Cifrado** y tus notas fijadas.
   - En el editor, escribe **`/`** para insertar **Callouts, Toggles, Tablas, LaTeX/KaTeX, Diagramas Mermaid o Bocetos a Mano Alzada**.
   - Escribe **`[[Nombre de Nota]]`** para crear enlaces bidireccionales (*Backlinks*) y usa etiquetas anidadas como `#finanzas/2026`.
3. **Atajos Clave**:
   - `Ctrl + K` / `Cmd + K`: búsqueda instantánea 100% en RAM (texto + `#etiquetas`).
   - `Ctrl + Shift + L`: bloqueo inmediato de bóveda + purga `Zeroize` de RAM.
4. **Activa OPSEC y Respaldos Post-Cuánticos**:
   - Abre **Bóveda PQ & OPSEC** (esquina inferior izquierda en escritorio o pestaña *Bóveda* en móvil):
     - **Temas & 6 Logos**: personaliza tema, variante de emblema, tipografía y ancho de lectura.
     - **Respaldo `.cxnotes.pq`**: exporta tu bóveda cifrada con `ML-KEM-1024 + ML-DSA-87` y usa **Verificar (Dry-Run)** antes de restaurar cualquier respaldo.
     - **OPSEC**: configura tu frase alternativa de **Modo Coacción (Bóveda Señuelo)**, crea compartimentos de **Doble Candado** y ajusta auto-bloqueo y limpieza del portapapeles.

---

## Arquitectura Criptográfica Zero-Knowledge & Post-Cuántica

```text
Passphrase (+ Hardware Pepper opcional)
  └─▶ Argon2id v19 (Móvil: 64 MiB t=4 | Escritorio: 128 MiB t=5 | Anti-Downgrade & Anti-OOM)
        └─▶ Unwrap en tabla fija de 4 Key Slots (256 B c/u, CSPRNG chaff -> Real / Decoy)
              └─▶ VaultMasterKey (Zeroizing<[u8; 32]>)
                    ├─▶ HKDF-SHA512("header-aead")  ──▶ Record Header AEAD (envuelve DEK 256-bit)
                    ├─▶ HKDF-SHA512("routing-mac")  ──▶ BLAKE3 routing_tag (aislamiento Real vs Decoy)
                    └─▶ Record DEK aleatoria 256-bit ──▶ XChaCha20-Poly1305 + AAD(UUID, tipo, ver, ts)
```

## Compilar y Auditar Localmente

```bash
# Pruebas criptográficas y auditoría forense de cero texto plano en disco (Rust)
cargo test -p cryptex-core -- --nocapture

# Pruebas frontend (Vitest) y compilación de producción
pnpm install
pnpm test
pnpm build

# Ejecutar app nativa Tauri 2 en desarrollo
pnpm tauri dev
```
