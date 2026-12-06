import { describe, expect, it } from 'vitest';
import {
  canAccessTab,
  canManageEvents,
  canManageGuests,
  filterEventsForUser,
  getDefaultTabForRole,
} from '../utils/accessControl';
import type { EventData, UserProfile } from '../types';

const makeEvent = (id: string): EventData => ({
  id,
  code: id.toUpperCase(),
  title: `Evento ${id}`,
  subtitle: '',
  description: '',
  startDate: '01/01/2026',
  endDate: '01/01/2026',
  startTime: '18h00',
  endTime: '22h00',
  locationName: 'Local',
  address: 'Rua 1',
  cityState: 'SP',
  maxCapacity: 100,
  status: 'published',
  coverUrl: '',
  inviteLayout: {
    bgTheme: 'dark',
    title: 'Convite',
    subtitle: '',
    instructions: '',
    showQr: true,
    showName: true,
    showCategory: true,
    showLocation: true,
    showTime: true,
    showDoc: true,
    showCompanions: true,
    accentColor: '#3b82f6',
    textColor: '#ffffff',
    cardStyle: 'modern',
  },
});

const makeUser = (overrides: Partial<UserProfile>): UserProfile => ({
  id: 'usr_1',
  name: 'Teste',
  email: 'teste@eventiza.com.br',
  role: 'gate',
  status: 'active',
  ...overrides,
});

describe('accessControl', () => {
  it('enforces tab permissions per role', () => {
    expect(canAccessTab('admin', 'logs')).toBe(true);
    expect(canAccessTab('admin', 'settings')).toBe(true);
    expect(canAccessTab('admin', 'admin_settings')).toBe(true);

    expect(canAccessTab('organizer', 'dashboard')).toBe(true);
    expect(canAccessTab('organizer', 'admin_settings')).toBe(true);
    expect(canAccessTab('organizer', 'logs')).toBe(false);
    expect(canAccessTab('organizer', 'settings')).toBe(false);

    expect(canAccessTab('gate', 'scanner')).toBe(true);
    expect(canAccessTab('gate', 'guests')).toBe(true);
    expect(canAccessTab('gate', 'dashboard')).toBe(false);
    expect(canAccessTab('gate', 'dispatch')).toBe(false);
    expect(canAccessTab('gate', 'settings')).toBe(false);
    expect(canAccessTab('gate', 'admin_settings')).toBe(false);
  });

  it('picks default tab per role', () => {
    expect(getDefaultTabForRole('gate')).toBe('scanner');
    expect(getDefaultTabForRole('organizer')).toBe('dashboard');
    expect(getDefaultTabForRole('admin')).toBe('dashboard');
  });

  it('checks guest and event management privileges', () => {
    expect(canManageGuests('admin')).toBe(true);
    expect(canManageGuests('organizer')).toBe(true);
    expect(canManageGuests('gate')).toBe(false);

    expect(canManageEvents('admin')).toBe(true);
    expect(canManageEvents('organizer')).toBe(true);
    expect(canManageEvents('gate')).toBe(false);
  });

  it('filters events for gate users based on assignedEventIds', () => {
    const events = [makeEvent('evt_1'), makeEvent('evt_2'), makeEvent('evt_3')];

    const gateAssigned = makeUser({ role: 'gate', assignedEventIds: ['evt_2'] });
    expect(filterEventsForUser(events, gateAssigned).map((e) => e.id)).toEqual(['evt_2']);

    const gateAll = makeUser({ role: 'gate', assignedEventIds: [] });
    expect(filterEventsForUser(events, gateAll)).toHaveLength(3);

    const admin = makeUser({ role: 'admin', assignedEventIds: ['evt_2'] });
    expect(filterEventsForUser(events, admin)).toHaveLength(3);
  });
});
