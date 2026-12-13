import React, { useMemo, useState } from "react";
import {
  Bell,
  BookOpen,
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Link2,
  Lock,
  Plus,
  Repeat,
  Shield,
  Trash2,
  X,
} from "lucide-react";
import { useVaultStore } from "../store/useVaultStore";
import type { CalendarEvent, EventPriority, RecurrenceRule } from "../types/vault";

type CalendarMode = "month" | "week" | "agenda" | "timeline";

const PRIORITY_META: Record<EventPriority, { label: string; color: string; bg: string }> = {
  Critical: { label: "Crítico", color: "#F59E0B", bg: "rgba(245, 158, 11, 0.16)" },
  Important: { label: "Importante", color: "#38BDF8", bg: "rgba(56, 189, 248, 0.16)" },
  Personal: { label: "Personal", color: "#10F5A0", bg: "rgba(16, 245, 160, 0.16)" },
};

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getMonthGrid(year: number, monthIndex: number): Date[] {
  const first = new Date(year, monthIndex, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday = 0
  const start = new Date(year, monthIndex, 1 - startOffset);
  const days: Date[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    days.push(d);
  }
  return days;
}

function getWeekDays(iso: string): Date[] {
  const base = new Date(`${iso}T12:00:00`);
  const offset = (base.getDay() + 6) % 7;
  const monday = new Date(base);
  monday.setDate(base.getDate() - offset);
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
}

export const CalendarView: React.FC = () => {
  const {
    events,
    notes,
    settings,
    selectedDateIso,
    setSelectedDateIso,
    openDailyNote,
    createEvent,
    updateEvent,
    deleteEvent,
    openOrCreateEventNote,
  } = useVaultStore();

  const [mode, setMode] = useState<CalendarMode>("month");
  const [cursor, setCursor] = useState(() => new Date(`${selectedDateIso}T12:00:00`));
  const [modalOpen, setModalOpen] = useState(false);

  // Event modal form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState(selectedDateIso);
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [priority, setPriority] = useState<EventPriority>("Critical");
  const [recurrence, setRecurrence] = useState<RecurrenceRule>("None");
  const [reminderMins, setReminderMins] = useState<string>("15");
  const [privateMask, setPrivateMask] = useState<boolean>(settings.private_notifications_default);

  const todayIso = toIsoDate(new Date());
  const monthDays = useMemo(() => getMonthGrid(cursor.getFullYear(), cursor.getMonth()), [cursor]);
  const weekDays = useMemo(() => getWeekDays(selectedDateIso), [selectedDateIso]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of events) {
      const list = map.get(ev.date_iso) ?? [];
      list.push(ev);
      map.set(ev.date_iso, list);
    }
    return map;
  }, [events]);

  const dailyNoteDates = useMemo(() => {
    const set = new Set<string>();
    for (const n of notes) {
      if (!n.is_trashed && n.daily_date) set.add(n.daily_date);
    }
    return set;
  }, [notes]);

  const selectedDayEvents = eventsByDate.get(selectedDateIso) ?? [];

  const openCreateForDate = (iso: string) => {
    setEventDate(iso);
    setTitle("");
    setDescription("");
    setPriority("Critical");
    setRecurrence("None");
    setReminderMins("15");
    setPrivateMask(settings.private_notifications_default);
    setModalOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const startMs = new Date(`${eventDate}T${startTime}:00`).getTime();
    const endMs = new Date(`${eventDate}T${endTime}:00`).getTime();
    await createEvent({
      title: title.trim(),
      description: description.trim(),
      date_iso: eventDate,
      start_at_ms: Number.isNaN(startMs) ? Date.now() : startMs,
      end_at_ms: Number.isNaN(endMs) ? startMs + 3600_000 : Math.max(endMs, startMs + 900_000),
      all_day: false,
      priority,
      color: PRIORITY_META[priority].color,
      recurrence,
      tags: ["calendario"],
      linked_note_id: null,
      reminder_minutes_before: reminderMins ? Number(reminderMins) : null,
      private_notification_mask: privateMask,
    });
    setSelectedDateIso(eventDate);
    setModalOpen(false);
  };

  const shiftMonth = (delta: number) => {
    setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1));
  };

  const monthTitle = cursor.toLocaleDateString("es-ES", { month: "long", year: "numeric" });

  return (
    <div className="flex-1 h-full flex flex-col overflow-hidden">
      {/* Calendar Header */}
      <header
        className="px-4 sm:px-6 py-3.5 cx-glass border-b flex flex-wrap items-center justify-between gap-3 shrink-0"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <CalendarIcon className="w-5 h-5" style={{ color: "var(--accent)" }} />
            <h1 className="text-base sm:text-lg font-bold capitalize">{monthTitle}</h1>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => shiftMonth(-1)}
              className="p-1.5 rounded-lg border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setCursor(new Date());
                setSelectedDateIso(todayIso);
              }}
              className="px-2.5 py-1 rounded-lg border text-xs cursor-pointer"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => shiftMonth(1)}
              className="p-1.5 rounded-lg border cursor-pointer"
              style={{ borderColor: "var(--border-subtle)" }}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* 4 Views Switcher */}
          <div
            className="inline-flex rounded-xl border p-0.5 text-xs"
            style={{ borderColor: "var(--border-subtle)", background: "var(--bg-elevated)" }}
          >
            {(
              [
                ["month", "Mes"],
                ["week", "Semana"],
                ["agenda", "Agenda"],
                ["timeline", "Línea Diaria"],
              ] as [CalendarMode, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className="px-2.5 py-1 rounded-lg font-medium transition cursor-pointer"
                style={{
                  background: mode === id ? "var(--accent)" : "transparent",
                  color: mode === id ? "var(--accent-contrast)" : "var(--text-secondary)",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => openDailyNote(selectedDateIso)}
            className="px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{ borderColor: "var(--border-accent)", color: "var(--accent)", background: "var(--bg-hover)" }}
          >
            <BookOpen className="w-3.5 h-3.5" /> Nota Diaria ({selectedDateIso})
          </button>

          <button
            type="button"
            onClick={() => openCreateForDate(selectedDateIso)}
            className="cx-accent-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Evento Crítico
          </button>
        </div>
      </header>

      {/* Main Content Split: Calendar Canvas + Selected Day Drawer */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* MONTH VIEW */}
          {mode === "month" && (
            <div className="space-y-2">
              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                {WEEKDAYS.map((d) => (
                  <div key={d} className="py-1">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {monthDays.map((day) => {
                  const iso = toIsoDate(day);
                  const inMonth = day.getMonth() === cursor.getMonth();
                  const isToday = iso === todayIso;
                  const isSelected = iso === selectedDateIso;
                  const dayEvents = eventsByDate.get(iso) ?? [];
                  const hasDaily = dailyNoteDates.has(iso);

                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => setSelectedDateIso(iso)}
                      onDoubleClick={() => openDailyNote(iso)}
                      className="min-h-[84px] sm:min-h-[104px] rounded-2xl p-2 text-left flex flex-col justify-between border transition cursor-pointer"
                      style={{
                        background: isSelected ? "var(--bg-hover)" : "var(--bg-card)",
                        borderColor: isSelected
                          ? "var(--border-accent)"
                          : isToday
                            ? "var(--accent)"
                            : "var(--border-subtle)",
                        opacity: inMonth ? 1 : 0.42,
                      }}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span
                          className="text-xs font-semibold w-6 h-6 rounded-full inline-flex items-center justify-center"
                          style={{
                            background: isToday ? "var(--accent)" : "transparent",
                            color: isToday ? "var(--accent-contrast)" : "var(--text-primary)",
                          }}
                        >
                          {day.getDate()}
                        </span>
                        {hasDaily && (
                          <span
                            title="Tiene Nota Diaria cifrada"
                            className="w-2 h-2 rounded-full"
                            style={{ backgroundColor: "var(--accent)" }}
                          />
                        )}
                      </div>

                      <div className="space-y-1 w-full mt-1">
                        {dayEvents.slice(0, 2).map((ev) => (
                          <div
                            key={ev.id}
                            className="text-[10px] px-1.5 py-0.5 rounded-md truncate font-medium"
                            style={{
                              background: PRIORITY_META[ev.priority].bg,
                              color: PRIORITY_META[ev.priority].color,
                            }}
                          >
                            {ev.title}
                          </div>
                        ))}
                        {dayEvents.length > 2 && (
                          <div className="text-[10px] px-1" style={{ color: "var(--text-muted)" }}>
                            +{dayEvents.length - 2} más
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* WEEK VIEW */}
          {mode === "week" && (
            <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
              {weekDays.map((day, idx) => {
                const iso = toIsoDate(day);
                const list = eventsByDate.get(iso) ?? [];
                const isSelected = iso === selectedDateIso;
                return (
                  <div
                    key={iso}
                    onClick={() => setSelectedDateIso(iso)}
                    className="cx-card rounded-2xl p-3 space-y-2 min-h-[240px] cursor-pointer"
                    style={{ borderColor: isSelected ? "var(--border-accent)" : "var(--border-subtle)" }}
                  >
                    <div className="flex items-center justify-between border-b pb-2" style={{ borderColor: "var(--border-subtle)" }}>
                      <div>
                        <div className="text-[10px] uppercase" style={{ color: "var(--text-muted)" }}>
                          {WEEKDAYS[idx]}
                        </div>
                        <div className="text-lg font-bold">{day.getDate()}</div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openDailyNote(iso);
                        }}
                        title="Abrir Nota Diaria"
                        className="p-1.5 rounded-lg border cursor-pointer"
                        style={{ borderColor: "var(--border-subtle)", color: "var(--accent)" }}
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {list.length === 0 ? (
                      <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        Sin eventos
                      </p>
                    ) : (
                      list.map((ev) => (
                        <div
                          key={ev.id}
                          className="p-2 rounded-xl text-xs space-y-1 border"
                          style={{
                            borderColor: `${PRIORITY_META[ev.priority].color}44`,
                            background: PRIORITY_META[ev.priority].bg,
                          }}
                        >
                          <div className="font-semibold line-clamp-2">{ev.title}</div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openOrCreateEventNote(ev.id);
                            }}
                            className="text-[10px] inline-flex items-center gap-1 underline cursor-pointer"
                            style={{ color: PRIORITY_META[ev.priority].color }}
                          >
                            <Link2 className="w-3 h-3" /> Nota
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* AGENDA VIEW */}
          {mode === "agenda" && (
            <div className="max-w-3xl mx-auto space-y-3">
              {events.length === 0 ? (
                <div className="cx-card rounded-2xl p-8 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                  No tienes eventos cifrados registrados todavía.
                </div>
              ) : (
                events.map((ev) => (
                  <div
                    key={ev.id}
                    className="cx-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => updateEvent({ ...ev, completed: !ev.completed })}
                        className="mt-0.5 cursor-pointer"
                        style={{ color: ev.completed ? "var(--accent)" : "var(--text-muted)" }}
                      >
                        {ev.completed ? <CheckCircle2 className="w-5 h-5" /> : <Circle className="w-5 h-5" />}
                      </button>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`font-semibold text-sm ${ev.completed ? "line-through opacity-60" : ""}`}>
                            {ev.title}
                          </span>
                          <span
                            className="text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase"
                            style={{
                              background: PRIORITY_META[ev.priority].bg,
                              color: PRIORITY_META[ev.priority].color,
                            }}
                          >
                            {PRIORITY_META[ev.priority].label}
                          </span>
                          {ev.recurrence !== "None" && (
                            <span className="text-[10px] inline-flex items-center gap-1" style={{ color: "var(--text-muted)" }}>
                              <Repeat className="w-3 h-3" /> {ev.recurrence}
                            </span>
                          )}
                        </div>
                        <div className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
                          {ev.date_iso} · {new Date(ev.start_at_ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          {ev.description ? ` — ${ev.description}` : ""}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openOrCreateEventNote(ev.id)}
                        className="px-3 py-1.5 rounded-xl border text-xs inline-flex items-center gap-1.5 cursor-pointer"
                        style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        {ev.linked_note_id ? "Abrir Nota" : "Crear Minuta"}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteEvent(ev.id)}
                        className="p-1.5 rounded-lg cursor-pointer"
                        style={{ color: "var(--danger)" }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* DAILY TIMELINE VIEW */}
          {mode === "timeline" && (
            <div className="max-w-3xl mx-auto space-y-3">
              <div className="cx-card rounded-2xl p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                    Línea de Tiempo Cifrada
                  </div>
                  <div className="text-lg font-bold">{selectedDateIso}</div>
                </div>
                <button
                  type="button"
                  onClick={() => openDailyNote(selectedDateIso)}
                  className="cx-accent-btn px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BookOpen className="w-4 h-4" /> Abrir Nota Diaria
                </button>
              </div>

              <div className="relative pl-6 border-l-2 space-y-3" style={{ borderColor: "var(--border-accent)" }}>
                {selectedDayEvents.length === 0 ? (
                  <p className="text-xs py-6" style={{ color: "var(--text-muted)" }}>
                    No hay eventos programados para {selectedDateIso}. Pulsa "Evento Crítico" para agregar uno.
                  </p>
                ) : (
                  selectedDayEvents.map((ev) => (
                    <div key={ev.id} className="cx-card rounded-2xl p-4 relative">
                      <span
                        className="w-3 h-3 rounded-full absolute -left-[31px] top-5"
                        style={{ backgroundColor: PRIORITY_META[ev.priority].color }}
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono" style={{ color: "var(--accent)" }}>
                          <Clock className="w-3 h-3 inline mr-1" />
                          {new Date(ev.start_at_ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} –{" "}
                          {new Date(ev.end_at_ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        <span
                          className="text-[10px] px-2 py-0.5 rounded-full font-semibold"
                          style={{
                            background: PRIORITY_META[ev.priority].bg,
                            color: PRIORITY_META[ev.priority].color,
                          }}
                        >
                          {PRIORITY_META[ev.priority].label}
                        </span>
                      </div>
                      <h3 className="font-semibold text-sm mt-1">{ev.title}</h3>
                      {ev.description && (
                        <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
                          {ev.description}
                        </p>
                      )}
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openOrCreateEventNote(ev.id)}
                          className="px-3 py-1.5 rounded-xl border text-xs inline-flex items-center gap-1.5 cursor-pointer"
                          style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                        >
                          <Link2 className="w-3.5 h-3.5" /> Vínculo 1-clic a Nota
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right Side Panel: Selected Day Detail */}
        <aside
          className="w-full lg:w-80 shrink-0 cx-glass border-t lg:border-t-0 lg:border-l p-4 overflow-y-auto space-y-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[11px] uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Día Seleccionado
              </div>
              <div className="text-base font-bold">{selectedDateIso}</div>
            </div>
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-1 rounded-full border" style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}>
              <Lock className="w-3 h-3" /> E2EE
            </span>
          </div>

          <button
            type="button"
            onClick={() => openDailyNote(selectedDateIso)}
            className="w-full cx-card rounded-2xl p-3.5 text-left flex items-center justify-between cursor-pointer hover:opacity-90"
            style={{ borderColor: "var(--border-accent)" }}
          >
            <div>
              <div className="text-xs font-semibold" style={{ color: "var(--accent)" }}>
                {dailyNoteDates.has(selectedDateIso) ? "Abrir Nota Diaria" : "Crear Nota Diaria"}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>
                Diario cifrado y decisiones del {selectedDateIso}
              </div>
            </div>
            <BookOpen className="w-5 h-5" style={{ color: "var(--accent)" }} />
          </button>

          <div className="space-y-2">
            <div className="text-xs font-semibold">Eventos del Día ({selectedDayEvents.length})</div>
            {selectedDayEvents.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Sin eventos críticos para esta fecha.
              </p>
            ) : (
              selectedDayEvents.map((ev) => (
                <div key={ev.id} className="cx-card rounded-xl p-3 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-xs">{ev.title}</div>
                    <span
                      className="text-[10px] px-1.5 py-0.5 rounded font-semibold"
                      style={{
                        background: PRIORITY_META[ev.priority].bg,
                        color: PRIORITY_META[ev.priority].color,
                      }}
                    >
                      {PRIORITY_META[ev.priority].label}
                    </span>
                  </div>
                  {ev.private_notification_mask && (
                    <div className="text-[10px] inline-flex items-center gap-1" style={{ color: "var(--text-muted)" }}>
                      <Bell className="w-3 h-3" /> Alerta offline privada ("Evento en CryptexNotes")
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openOrCreateEventNote(ev.id)}
                      className="flex-1 py-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer"
                      style={{ borderColor: "var(--border-accent)", color: "var(--accent)" }}
                    >
                      <Link2 className="w-3 h-3" /> {ev.linked_note_id ? "Ver Minuta" : "Vincular Nota"}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteEvent(ev.id)}
                      className="p-1.5 rounded-lg cursor-pointer"
                      style={{ color: "var(--danger)" }}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      </div>

      {/* Create Encrypted Event Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEvent}
            className="w-full max-w-md cx-glass border rounded-3xl p-5 shadow-2xl space-y-3.5"
            style={{ borderColor: "var(--border-accent)" }}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4" style={{ color: "var(--accent)" }} />
                <h2 className="text-sm font-bold">Nuevo Evento Cifrado</h2>
              </div>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título del evento crítico o reunión..."
              className="w-full px-3.5 py-2.5 rounded-xl text-sm border outline-none"
              style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            />

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contexto, agenda o hitos..."
              rows={2}
              className="w-full px-3.5 py-2 rounded-xl text-xs border outline-none"
              style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            />

            <div className="grid grid-cols-3 gap-2">
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                className="px-2.5 py-2 rounded-xl text-xs border outline-none"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
              />
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="px-2.5 py-2 rounded-xl text-xs border outline-none"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
              />
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="px-2.5 py-2 rounded-xl text-xs border outline-none"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as EventPriority)}
                className="px-3 py-2 rounded-xl text-xs border outline-none"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
              >
                <option value="Critical">Prioridad: Crítico</option>
                <option value="Important">Prioridad: Importante</option>
                <option value="Personal">Prioridad: Personal</option>
              </select>

              <select
                value={recurrence}
                onChange={(e) => setRecurrence(e.target.value as RecurrenceRule)}
                className="px-3 py-2 rounded-xl text-xs border outline-none"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
              >
                <option value="None">Sin recurrencia</option>
                <option value="Daily">Diario</option>
                <option value="Weekly">Semanal</option>
                <option value="Monthly">Mensual</option>
                <option value="Yearly">Anual</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={privateMask}
                  onChange={(e) => setPrivateMask(e.target.checked)}
                />
                <span>Notificación privada ("Evento en CryptexNotes")</span>
              </label>
              <select
                value={reminderMins}
                onChange={(e) => setReminderMins(e.target.value)}
                className="px-2 py-1 rounded-lg border text-xs"
                style={{ background: "var(--bg-elevated)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
              >
                <option value="15">15 min antes</option>
                <option value="30">30 min antes</option>
                <option value="60">1 hora antes</option>
                <option value="">Sin aviso</option>
              </select>
            </div>

            <button
              type="submit"
              className="w-full cx-touch-target cx-accent-btn rounded-xl text-sm font-semibold cursor-pointer"
            >
              Guardar Evento Cifrado
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
