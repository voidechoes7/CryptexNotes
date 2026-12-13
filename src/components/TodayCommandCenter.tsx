import React, { useMemo, useState } from "react";
import {
  BookOpen,
  Calendar,
  Clock,
  Link2,
  Lock,
  Pin,
  Plus,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useVaultStore } from "../store/useVaultStore";

export const TodayCommandCenter: React.FC = () => {
  const {
    notes,
    events,
    status,
    openDailyNote,
    selectNote,
    setActiveView,
    openOrCreateEventNote,
    createNote,
  } = useVaultStore();

  const [quickCapture, setQuickCapture] = useState("");
  const todayIso = new Date().toISOString().slice(0, 10);

  const weekStrip = useMemo(() => {
    const today = new Date(`${todayIso}T12:00:00`);
    const offset = (today.getDay() + 6) % 7;
    const mon = new Date(today);
    mon.setDate(today.getDate() - offset);
    const labels = ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB", "DOM"];
    return labels.map((label, idx) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + idx);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const iso = `${y}-${m}-${day}`;
      return {
        label,
        dayNum: d.getDate(),
        iso,
        isToday: iso === todayIso,
        hasEvents: events.some((e) => e.date_iso === iso),
        hasJournal: notes.some((n) => !n.is_trashed && n.daily_date === iso),
      };
    });
  }, [todayIso, events, notes]);

  const todayEvents = events.filter((e) => e.date_iso === todayIso);
  const upcomingCritical = events.filter((e) => e.date_iso > todayIso && e.priority === "Critical").slice(0, 3);
  const todayJournal = notes.find((n) => !n.is_trashed && n.daily_date === todayIso);
  const pinnedNotes = notes.filter((n) => !n.is_trashed && n.is_pinned).slice(0, 6);

  const handleQuickCapture = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickCapture.trim()) return;
    await createNote({
      title: quickCapture.trim().slice(0, 64),
      content_text: quickCapture.trim(),
      content_json: JSON.stringify({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: quickCapture.trim() }] }],
      }),
      tags: ["rapida"],
    });
    setQuickCapture("");
  };

  return (
    <div className="flex-1 h-full overflow-y-auto p-4 sm:p-7">
      <div className="max-w-5xl mx-auto space-y-6 pb-16">
        {/* Top Hero */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest" style={{ color: "var(--accent)" }}>
              <ShieldCheck className="w-3.5 h-3.5" />
              Hoy · Command Center Zero-Knowledge
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1 capitalize">
              {new Date(`${todayIso}T12:00:00`).toLocaleDateString("es-ES", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="text-xs px-3 py-1.5 rounded-full border inline-flex items-center gap-1.5"
              style={{ borderColor: "var(--border-accent)", background: "var(--bg-hover)", color: "var(--accent)" }}
            >
              <Lock className="w-3.5 h-3.5" />
              {status?.note_count ?? 0} notas · {status?.event_count ?? 0} eventos cifrados
            </span>
          </div>
        </div>

        {/* Sleek Week Strip */}
        <div className="cx-card rounded-2xl p-3 grid grid-cols-7 gap-2">
          {weekStrip.map((d) => (
            <button
              key={d.iso}
              type="button"
              onClick={() => openDailyNote(d.iso)}
              className="py-2.5 rounded-xl flex flex-col items-center justify-center gap-1 border transition cursor-pointer"
              style={{
                background: d.isToday ? "var(--bg-hover)" : "transparent",
                borderColor: d.isToday ? "var(--border-accent)" : "transparent",
              }}
            >
              <span className="text-[10px] font-semibold" style={{ color: "var(--text-muted)" }}>
                {d.label}
              </span>
              <span className="text-sm font-bold" style={{ color: d.isToday ? "var(--accent)" : "var(--text-primary)" }}>
                {d.dayNum}
              </span>
              <div className="flex items-center gap-1 h-2">
                {d.hasJournal && <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: "var(--accent)" }} />}
                {d.hasEvents && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
              </div>
            </button>
          ))}
        </div>

        {/* Quick Encrypted Capture */}
        <form onSubmit={handleQuickCapture} className="cx-card rounded-2xl p-2 flex items-center gap-2">
          <Sparkles className="w-4 h-4 ml-2 shrink-0" style={{ color: "var(--accent)" }} />
          <input
            type="text"
            value={quickCapture}
            onChange={(e) => setQuickCapture(e.target.value)}
            placeholder="Captura rápida cifrada en RAM... (Enter para guardar en bóveda)"
            className="flex-1 bg-transparent text-sm py-2 outline-none"
            style={{ color: "var(--text-primary)" }}
          />
          <button
            type="submit"
            className="cx-accent-btn px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Guardar
          </button>
        </form>

        {/* Main 2-column grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Today's Critical Events */}
          <div className="cx-card rounded-2xl p-4 space-y-3" style={{ borderColor: "var(--border-accent)" }}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                <Calendar className="w-4 h-4" />
                Eventos Críticos de Hoy ({todayEvents.length})
              </div>
              <button
                type="button"
                onClick={() => setActiveView("calendar")}
                className="text-xs underline cursor-pointer"
                style={{ color: "var(--text-secondary)" }}
              >
                Abrir calendario
              </button>
            </div>

            {todayEvents.length === 0 ? (
              <p className="text-xs py-4" style={{ color: "var(--text-muted)" }}>
                Sin eventos programados para hoy. Día libre para enfoque profundo.
              </p>
            ) : (
              <div className="space-y-2.5">
                {todayEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-xl p-3 border space-y-2"
                    style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)" }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono inline-flex items-center gap-1" style={{ color: "var(--text-secondary)" }}>
                        <Clock className="w-3 h-3" />
                        {new Date(ev.start_at_ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                      </span>
                      <span
                        className="text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase"
                        style={{
                          background: ev.priority === "Critical" ? "rgba(245,158,11,0.16)" : "var(--bg-hover)",
                          color: ev.priority === "Critical" ? "#F59E0B" : "var(--accent)",
                        }}
                      >
                        {ev.priority}
                      </span>
                    </div>
                    <div className="font-semibold text-sm">{ev.title}</div>
                    <button
                      type="button"
                      onClick={() => openOrCreateEventNote(ev.id)}
                      className="px-2.5 py-1 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                    >
                      <Link2 className="w-3.5 h-3.5" /> {ev.linked_note_id ? "Abrir Nota Vinculada" : "Crear Minuta"}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {upcomingCritical.length > 0 && (
              <div className="pt-2 border-t space-y-1.5" style={{ borderColor: "var(--border-subtle)" }}>
                <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: "var(--text-muted)" }}>
                  Próximos Hitos Críticos
                </div>
                {upcomingCritical.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between text-xs">
                    <span className="truncate">{ev.title}</span>
                    <span className="font-mono text-[11px]" style={{ color: "var(--warning)" }}>
                      {ev.date_iso}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Today's Daily Journal */}
          <div className="cx-card rounded-2xl p-4 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--accent)" }}>
                  <BookOpen className="w-4 h-4" />
                  Diario Cifrado de Hoy
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded-full border" style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}>
                  {todayIso}
                </span>
              </div>

              {todayJournal ? (
                <div className="space-y-1.5">
                  <div className="font-semibold text-sm">{todayJournal.title}</div>
                  <p className="text-xs line-clamp-4 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {todayJournal.content_text || "Entrada lista para escribir..."}
                  </p>
                </div>
              ) : (
                <p className="text-xs leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  Aún no has abierto tu nota diaria de hoy. Registra decisiones clave, eventos o memoria personal con cifrado E2EE.
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => openDailyNote(todayIso)}
              className="w-full cx-touch-target cx-accent-btn rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <BookOpen className="w-4 h-4" />
              {todayJournal ? "Continuar Diario de Hoy" : "Iniciar Diario Cifrado de Hoy"}
            </button>
          </div>
        </div>

        {/* Pinned Encrypted Notes */}
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
            <Pin className="w-3.5 h-3.5" style={{ color: "var(--accent)" }} />
            Notas Fijadas ({pinnedNotes.length})
          </div>
          {pinnedNotes.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Fija tus notas más importantes para tenerlas siempre a un clic aquí.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {pinnedNotes.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => selectNote(n.id)}
                  className="cx-card rounded-2xl p-3.5 text-left space-y-1.5 hover:opacity-95 transition cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-xs truncate">{n.title}</span>
                    <Lock className="w-3.5 h-3.5 shrink-0" style={{ color: "var(--accent)" }} />
                  </div>
                  <p className="text-[11px] line-clamp-2" style={{ color: "var(--text-secondary)" }}>
                    {n.content_text}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
