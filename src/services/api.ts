import Constants from 'expo-constants';
import { Platform } from 'react-native';

export interface SourceItem {
  id: number;
  slug: string;
  name: string;
  base_url: string;
  fetch_type: string;
  interval_minutes: number;
  is_active: boolean;
  last_checked_at: string | null;
  last_status: string | null;
  last_error: string | null;
  announcement_count: number;
}

export interface AnnouncementItem {
  id: number;
  source_slug: string;
  source_name: string;
  title: string;
  institution: string | null;
  category: string | null;
  city: string | null;
  summary: string | null;
  url: string;
  published_at: string | null;
  deadline_at: string | null;
  created_at: string;
}

export interface AnnouncementListResponse {
  total: number;
  limit: number;
  offset: number;
  items: AnnouncementItem[];
}

export function getApiBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.replace(/\/+$/, '');
  }

  if (Platform.OS === 'web') {
    return 'http://localhost:8000';
  }

  const hostUri = Constants.expoConfig?.hostUri;
  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host) {
      return `http://${host}:8000`;
    }
  }

  return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';
}

export function getAnnouncementsWsUrl(): string {
  const base = getApiBaseUrl();
  const wsBase = base.startsWith('https://')
    ? base.replace('https://', 'wss://')
    : base.replace('http://', 'ws://');
  return `${wsBase}/ws/announcements`;
}

export async function fetchSources(): Promise<SourceItem[]> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/sources`);
  if (!response.ok) {
    throw new Error(`Kaynaklar alınamadı (${response.status})`);
  }
  return response.json() as Promise<SourceItem[]>;
}

export async function fetchAnnouncements(params?: {
  source?: string | null;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<AnnouncementListResponse> {
  const query = new URLSearchParams();
  if (params?.source) query.set('source', params.source);
  if (params?.q && params.q.trim().length >= 2) query.set('q', params.q.trim());
  if (params?.limit) query.set('limit', String(params.limit));
  if (params?.offset) query.set('offset', String(params.offset));

  const qs = query.toString();
  const url = `${getApiBaseUrl()}/api/v1/announcements${qs ? `?${qs}` : ''}`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`İlanlar alınamadı (${response.status})`);
  }
  return response.json() as Promise<AnnouncementListResponse>;
}

export interface SyncSourceResult {
  slug: string;
  status: string;
  items_found?: number;
  items_inserted?: number;
  duration_ms?: number;
  error?: string;
  reason?: string;
}

export async function triggerSourceSync(slug: string): Promise<SyncSourceResult> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/sources/${encodeURIComponent(slug)}/sync`, {
    method: 'POST',
  });
  if (!response.ok) {
    throw new Error(`Tarama tetiklenemedi (${response.status})`);
  }
  return response.json() as Promise<SyncSourceResult>;
}

export async function triggerSyncAll(): Promise<{ results: SyncSourceResult[] }> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/sources/sync-all`, {
    method: 'POST',
  });
  if (!response.ok) {
    throw new Error(`Toplu tarama tetiklenemedi (${response.status})`);
  }
  return response.json() as Promise<{ results: SyncSourceResult[] }>;
}

export function getAnnouncementOpenUrl(item: AnnouncementItem): string {
  if (item.url.includes('kamuilan.sbb.gov.tr')) {
    return `${getApiBaseUrl()}/api/v1/announcements/${item.id}/open`;
  }
  return item.url;
}

export async function triggerTestBroadcast(): Promise<Record<string, unknown>> {
  const response = await fetch(`${getApiBaseUrl()}/api/v1/test/broadcast`, {
    method: 'POST',
  });
  if (!response.ok) {
    throw new Error(`Test bildirimi gönderilemedi (${response.status})`);
  }
  return response.json() as Promise<Record<string, unknown>>;
}