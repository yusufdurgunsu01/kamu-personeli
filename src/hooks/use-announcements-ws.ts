import { useEffect, useRef, useState } from 'react';

import { type AnnouncementItem, getAnnouncementsWsUrl } from '@/services/api';

interface WsPayload {
  type: string;
  source?: string;
  source_name?: string;
  count?: number;
  items?: AnnouncementItem[];
}

export function useAnnouncementsWebSocket(
  onNewAnnouncements: (items: AnnouncementItem[], sourceName: string) => void
) {
  const [isConnected, setIsConnected] = useState(false);
  const callbackRef = useRef(onNewAnnouncements);
  callbackRef.current = onNewAnnouncements;

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let isMounted = true;

    const connect = () => {
      if (!isMounted) return;
      try {
        ws = new WebSocket(getAnnouncementsWsUrl());

        ws.onopen = () => {
          if (isMounted) setIsConnected(true);
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(String(event.data)) as WsPayload;
            if (data.type === 'new_announcements' && Array.isArray(data.items) && data.items.length > 0) {
              callbackRef.current(data.items, data.source_name ?? data.source ?? 'Kaynak');
            }
          } catch {
            // Geçersiz JSON mesajını yoksay
          }
        };

        ws.onclose = () => {
          if (!isMounted) return;
          setIsConnected(false);
          reconnectTimer = setTimeout(connect, 5000);
        };

        ws.onerror = () => {
          ws?.close();
        };
      } catch {
        if (isMounted) {
          setIsConnected(false);
          reconnectTimer = setTimeout(connect, 5000);
        }
      }
    };

    connect();

    return () => {
      isMounted = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  return { isConnected };
}