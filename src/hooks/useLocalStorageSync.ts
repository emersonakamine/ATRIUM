import { useEffect } from 'react';
import { EventData, Guest, TicketCategory, AuditLog, UserProfile, AppSettings } from '../types';

interface LocalStorageSyncProps {
  events: EventData[];
  guests: Guest[];
  categories: TicketCategory[];
  auditLogs: AuditLog[];
  users: UserProfile[];
  currentUser: UserProfile | null;
  currentEventId: string;
  appSettings: AppSettings;
}

// Nunca deixa erro de storage (ex: QuotaExceededError) derrubar o React —
// um setItem estourando a quota dentro de useEffect quebrava a página inteira.
function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch (err) {
    console.warn(`localStorage.setItem falhou [${key}] (${value.length} bytes):`, err);
  }
}

export function useLocalStorageSync({
  events,
  guests,
  categories,
  auditLogs,
  users,
  currentUser,
  currentEventId,
  appSettings,
}: LocalStorageSyncProps) {
  useEffect(() => {
    safeSet('eventiza_events', JSON.stringify(events));
  }, [events]);

  useEffect(() => {
    safeSet('eventiza_users', JSON.stringify(users));
  }, [users]);

  useEffect(() => {
    if (currentUser) {
      safeSet('eventiza_logged_user', JSON.stringify(currentUser));
    } else {
      try {
        localStorage.removeItem('eventiza_logged_user');
      } catch {}
    }
  }, [currentUser]);

  useEffect(() => {
    safeSet('eventiza_current_event_id', currentEventId);
  }, [currentEventId]);

  useEffect(() => {
    safeSet('eventiza_guests', JSON.stringify(guests));
  }, [guests]);

  useEffect(() => {
    safeSet('eventiza_categories', JSON.stringify(categories));
  }, [categories]);

  useEffect(() => {
    safeSet('eventiza_logs', JSON.stringify(auditLogs));
  }, [auditLogs]);

  useEffect(() => {
    safeSet('eventiza_app_settings', JSON.stringify(appSettings));
  }, [appSettings]);
}
