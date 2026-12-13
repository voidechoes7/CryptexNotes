import type { CalendarEvent } from "../types/vault";

export interface ScheduledReminder {
  eventId: string;
  triggerAtMs: number;
  title: string;
  body: string;
}

const activeTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Formats a 100% local offline notification payload.
 * When `private_notification_mask` is true, hides the real event title/description
 * behind a generic lock-screen message so sensitive titles never leak.
 */
export function formatLocalNotification(event: CalendarEvent): { title: string; body: string } {
  if (event.private_notification_mask) {
    return {
      title: "Evento en CryptexNotes",
      body: "Tienes un recordatorio cifrado próximo. Desbloquea la bóveda para ver los detalles.",
    };
  }
  return {
    title: `CryptexNotes · ${event.title}`,
    body: event.description || `Evento programado para ${event.date_iso}`,
  };
}

/** Schedules 100% local offline reminders strictly in RAM (cleared immediately on vault lock). */
export function syncLocalReminders(
  events: CalendarEvent[],
  onFire: (reminder: ScheduledReminder) => void
) {
  clearAllLocalReminders();
  const now = Date.now();
  const maxWindowMs = 24 * 60 * 60 * 1000;

  for (const ev of events) {
    if (ev.completed || ev.reminder_minutes_before == null) continue;
    const triggerAtMs = ev.start_at_ms - ev.reminder_minutes_before * 60 * 1000;
    const delay = triggerAtMs - now;
    if (delay > 0 && delay <= maxWindowMs) {
      const payload = formatLocalNotification(ev);
      const timer = setTimeout(() => {
        activeTimers.delete(ev.id);
        onFire({ eventId: ev.id, triggerAtMs, ...payload });
        if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
          try {
            new Notification(payload.title, { body: payload.body, silent: false });
          } catch {
            // Ignore restricted notification environments
          }
        }
      }, delay);
      activeTimers.set(ev.id, timer);
    }
  }
}

/** Immediately cancels all pending local reminders (called on vault lock). */
export function clearAllLocalReminders() {
  for (const timer of activeTimers.values()) {
    clearTimeout(timer);
  }
  activeTimers.clear();
}
