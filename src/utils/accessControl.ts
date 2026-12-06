import type { EventData, UserProfile, UserRole } from '../types';
import type { NavTab } from '../components/Sidebar';

const ORGANIZER_BLOCKED_TABS: ReadonlySet<NavTab> = new Set(['logs', 'settings']);
const GATE_ALLOWED_TABS: ReadonlySet<NavTab> = new Set(['scanner', 'guests']);

export function canAccessTab(role: UserRole, tab: NavTab): boolean {
  if (role === 'admin') return true;
  if (role === 'organizer') return !ORGANIZER_BLOCKED_TABS.has(tab);
  if (role === 'gate') return GATE_ALLOWED_TABS.has(tab);
  return false;
}

export function getDefaultTabForRole(role: UserRole): NavTab {
  return role === 'gate' ? 'scanner' : 'dashboard';
}

export function canManageGuests(role: UserRole): boolean {
  return role === 'admin' || role === 'organizer';
}

export function canManageEvents(role: UserRole): boolean {
  return role === 'admin' || role === 'organizer';
}

export function filterEventsForUser(
  events: EventData[],
  user: UserProfile | null
): EventData[] {
  if (!user || user.role !== 'gate') return events;
  const assigned = user.assignedEventIds || [];
  if (assigned.length === 0) return events;
  const filtered = events.filter((e) => assigned.includes(e.id));
  return filtered.length > 0 ? filtered : events;
}
