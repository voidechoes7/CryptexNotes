import React, { useEffect, useState } from "react";
import { Calendar, Cpu, FileText, Search, X } from "lucide-react";
import { vaultApi } from "../lib/vaultApi";
import { useVaultStore } from "../store/useVaultStore";
import type { SearchHit } from "../types/vault";

export const SearchModal: React.FC = () => {
  const { searchOpen, setSearchOpen, selectNote, setActiveView, setSelectedDateIso } = useVaultStore();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);

  useEffect(() => {
    if (!searchOpen) {
      setQuery("");
      setHits([]);
      return;
    }
    const timer = setTimeout(async () => {
      if (!query.trim()) {
        setHits([]);
        return;
      }
      try {
        const res = await vaultApi.searchInRam(query, 30);
        setHits(res);
      } catch {
        setHits([]);
      }
    }, 90);
    return () => clearTimeout(timer);
  }, [query, searchOpen]);

  if (!searchOpen) return null;

  const handleSelectHit = (hit: SearchHit) => {
    if (hit.kind === "Note") {
      selectNote(hit.id);
    } else {
      if (hit.date_iso) setSelectedDateIso(hit.date_iso);
      setActiveView("calendar");
    }
    setSearchOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 p-4 bg-black/70 backdrop-blur-sm"
      onClick={() => setSearchOpen(false)}
    >
      <div
        className="w-full max-w-xl cx-glass border rounded-3xl shadow-2xl overflow-hidden"
        style={{ borderColor: "var(--border-accent)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3.5 border-b flex items-center gap-3" style={{ borderColor: "var(--border-subtle)" }}>
          <Search className="w-4 h-4 shrink-0" style={{ color: "var(--accent)" }} />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar notas, eventos o #etiquetas/anidadas (100% RAM)..."
            autoFocus
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: "var(--text-primary)" }}
          />
          <span
            className="hidden sm:inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border"
            style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
          >
            <Cpu className="w-3 h-3" /> Solo RAM
          </span>
          <button type="button" onClick={() => setSearchOpen(false)} className="p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2.5 space-y-1.5">
          {!query.trim() ? (
            <div className="py-8 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              El índice full-text vive únicamente en memoria RAM y se purga con <code>Zeroize</code> al bloquear la bóveda.
            </div>
          ) : hits.length === 0 ? (
            <div className="py-8 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              Sin coincidencias para "{query}".
            </div>
          ) : (
            hits.map((hit) => (
              <button
                key={`${hit.kind}-${hit.id}`}
                type="button"
                onClick={() => handleSelectHit(hit)}
                className="w-full text-left cx-card rounded-2xl p-3 hover:opacity-95 transition cursor-pointer flex items-start gap-3"
              >
                {hit.kind === "Note" ? (
                  <FileText className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--accent)" }} />
                ) : (
                  <Calendar className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "var(--warning)" }} />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{hit.title}</div>
                  {hit.snippet && (
                    <div className="text-[11px] line-clamp-2 mt-0.5" style={{ color: "var(--text-secondary)" }}>
                      {hit.snippet}
                    </div>
                  )}
                  {hit.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {hit.tags.map((t) => (
                        <span
                          key={t}
                          className="text-[10px] px-1.5 py-0.5 rounded"
                          style={{ background: "var(--bg-elevated)", color: "var(--accent)" }}
                        >
                          #{t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
