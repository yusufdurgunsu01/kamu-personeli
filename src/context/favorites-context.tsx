import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useState } from 'react';

import { type AnnouncementItem } from '@/services/api';

const STORAGE_KEY = '@kamu_personeli_favorites_v1';

interface FavoritesContextValue {
  favorites: AnnouncementItem[];
  loading: boolean;
  count: number;
  isFavorite: (id: number) => boolean;
  toggleFavorite: (item: AnnouncementItem) => void;
  clearFavorites: () => void;
}

const FavoritesContext = createContext<FavoritesContextValue | null>(null);

export function FavoritesProvider({ children }: PropsWithChildren) {
  const [favorites, setFavorites] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        if (!mounted || !raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setFavorites(parsed as AnnouncementItem[]);
        }
      })
      .catch(() => {
        // Depolama okunamazsa boş liste ile devam et
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  const persist = useCallback((next: AnnouncementItem[]) => {
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {
      // Depolama hatasını sessizce geç
    });
  }, []);

  const isFavorite = useCallback(
    (id: number) => favorites.some((fav) => fav.id === id),
    [favorites]
  );

  const toggleFavorite = useCallback(
    (item: AnnouncementItem) => {
      setFavorites((prev) => {
        const exists = prev.some((fav) => fav.id === item.id);
        const next = exists ? prev.filter((fav) => fav.id !== item.id) : [item, ...prev];
        persist(next);
        return next;
      });
    },
    [persist]
  );

  const clearFavorites = useCallback(() => {
    setFavorites([]);
    persist([]);
  }, [persist]);

  return (
    <FavoritesContext.Provider
      value={{
        favorites,
        loading,
        count: favorites.length,
        isFavorite,
        toggleFavorite,
        clearFavorites,
      }}>
      {children}
    </FavoritesContext.Provider>
  );
}

export function useFavorites(): FavoritesContextValue {
  const ctx = useContext(FavoritesContext);
  if (!ctx) {
    throw new Error('useFavorites must be used inside FavoritesProvider');
  }
  return ctx;
}
