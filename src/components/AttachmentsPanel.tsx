import React, { useEffect, useRef, useState } from "react";
import { Eye, FileText, Image as ImageIcon, Mic, Paperclip, ShieldCheck, Square, X } from "lucide-react";
import { vaultApi } from "../lib/vaultApi";
import { useVaultStore } from "../store/useVaultStore";
import type { AttachmentMeta } from "../types/vault";

interface AttachmentsPanelProps {
  noteId: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBlobUrl(b64: string, mimeType: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  return URL.createObjectURL(blob);
}

export const AttachmentsPanel: React.FC<AttachmentsPanelProps> = ({ noteId }) => {
  const showToast = useVaultStore((s) => s.showToast);
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [preview, setPreview] = useState<{ meta: AttachmentMeta; url: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadList = async () => {
    try {
      const list = await vaultApi.listAttachmentsForNote(noteId);
      setAttachments(list);
    } catch {
      setAttachments([]);
    }
  };

  useEffect(() => {
    loadList();
  }, [noteId]);

  // Always revoke ephemeral RAM Blob URLs on unmount or switch (zero disk cache)
  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const b64 = arrayBufferToBase64(buf);
      await vaultApi.addAttachment(noteId, file.name, file.type || "application/octet-stream", b64);
      await loadList();
      showToast(`Adjunto "${file.name}" cifrado en streaming E2EE.`, "success");
    } catch (err: any) {
      showToast(`Error al cifrar adjunto: ${err?.message ?? err}`, "error");
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleVoiceRecording = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast("Grabación de voz no disponible en este entorno.", "warning");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || "audio/webm" });
        const buf = await blob.arrayBuffer();
        const b64 = arrayBufferToBase64(buf);
        const filename = `nota_voz_${new Date().toISOString().slice(11, 19).replace(/:/g, "-")}.webm`;
        await vaultApi.addAttachment(noteId, filename, blob.type, b64);
        await loadList();
        showToast("Nota de voz grabada offline y cifrada E2EE.", "success");
      };
      recorderRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      showToast("Permiso de micrófono denegado.", "error");
    }
  };

  const openRamPreview = async (att: AttachmentMeta) => {
    try {
      const { meta, data_b64 } = await vaultApi.readAttachmentB64(att.id);
      if (preview?.url) URL.revokeObjectURL(preview.url);
      const url = base64ToBlobUrl(data_b64, meta.mime_type);
      setPreview({ meta, url });
    } catch (err: any) {
      showToast(`Error al descifrar en RAM: ${err?.message ?? err}`, "error");
    }
  };

  const closePreview = () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
    setPreview(null);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,application/pdf,audio/*,.txt,.md"
          onChange={handleFileChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="px-3 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1.5 cursor-pointer"
          style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
        >
          <Paperclip className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
          Adjuntar Imagen / PDF (E2EE)
        </button>

        <button
          type="button"
          onClick={toggleVoiceRecording}
          className="px-3 py-1.5 rounded-lg text-xs border inline-flex items-center gap-1.5 cursor-pointer"
          style={{
            borderColor: recording ? "var(--danger)" : "var(--border-subtle)",
            color: recording ? "var(--danger)" : "var(--text-secondary)",
          }}
        >
          {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-3.5 h-3.5" />}
          {recording ? "Detener Grabación" : "Nota de Voz Offline"}
        </button>
      </div>

      {attachments.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {attachments.map((att) => {
            const isImg = att.mime_type.startsWith("image/");
            return (
              <div
                key={att.id}
                className="cx-card rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isImg ? (
                    <ImageIcon className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
                  ) : (
                    <FileText className="w-4 h-4 shrink-0" style={{ color: "var(--info)" }} />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium truncate">{att.filename}</div>
                    <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                      {(att.total_bytes / 1024).toFixed(1)} KB · {att.chunk_count} chunks E2EE
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openRamPreview(att)}
                  className="px-2 py-1 rounded-lg border inline-flex items-center gap-1 cursor-pointer shrink-0"
                  style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                >
                  <Eye className="w-3 h-3" /> RAM
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* RAM-Only Preview Modal (revokes ObjectURL immediately on close) */}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-3xl cx-glass border rounded-2xl p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs">
                <ShieldCheck className="w-4 h-4" style={{ color: "var(--accent)" }} />
                <span className="font-semibold">{preview.meta.filename}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] border" style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}>
                  Vista Previa Solo en RAM (Cero Caché)
                </span>
              </div>
              <button type="button" onClick={closePreview} className="p-1.5 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto flex justify-center">
              {preview.meta.mime_type.startsWith("image/") ? (
                <img src={preview.url} alt={preview.meta.filename} className="max-h-[65vh] rounded-xl object-contain" />
              ) : preview.meta.mime_type.startsWith("audio/") ? (
                <audio controls src={preview.url} className="w-full my-6" />
              ) : preview.meta.mime_type === "application/pdf" ? (
                <iframe src={preview.url} title={preview.meta.filename} className="w-full h-[65vh] rounded-xl" />
              ) : (
                <a
                  href={preview.url}
                  download={preview.meta.filename}
                  className="cx-accent-btn px-4 py-2 rounded-xl text-xs font-semibold"
                >
                  Descargar archivo descifrado
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
