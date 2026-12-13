import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useFavorites } from '@/context/favorites-context';
import { useAnnouncementsWebSocket } from '@/hooks/use-announcements-ws';
import { useTheme } from '@/hooks/use-theme';
import {
  type AnnouncementItem,
  fetchAnnouncements,
  fetchSources,
  getAnnouncementOpenUrl,
  getApiBaseUrl,
  type SourceItem,
} from '@/services/api';
import { showLocalAnnouncementNotification } from '@/services/notifications';

const PAGE_SIZE = 30;

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export default function AnnouncementsScreen() {
  const theme = useTheme();
  const { isFavorite, toggleFavorite } = useFavorites();
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [selectedSource, setSelectedSource] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const loadData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const [sourcesData, announcementsData] = await Promise.all([
          fetchSources(),
          fetchAnnouncements({
            source: selectedSource,
            q: debouncedQuery,
            limit: PAGE_SIZE,
            offset: 0,
          }),
        ]);
        setSources(sourcesData);
        setItems(announcementsData.items);
        setTotal(announcementsData.total);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Sunucuya bağlanılamadı';
        setError(`${message} (${getApiBaseUrl()})`);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedSource, debouncedQuery]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  const loadMore = async () => {
    if (loadingMore || items.length >= total) return;
    setLoadingMore(true);
    try {
      const nextData = await fetchAnnouncements({
        source: selectedSource,
        q: debouncedQuery,
        limit: PAGE_SIZE,
        offset: items.length,
      });
      setItems((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const fresh = nextData.items.filter((item) => !existingIds.has(item.id));
        return [...prev, ...fresh];
      });
      setTotal(nextData.total);
    } catch {
      // Kullanıcı tekrar deneyebilir
    } finally {
      setLoadingMore(false);
    }
  };

  const handleNewAnnouncements = useCallback(
    (incoming: AnnouncementItem[], sourceName: string) => {
      setLiveNotice(`${sourceName}: ${incoming.length} yeni ilan eklendi`);
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = setTimeout(() => setLiveNotice(null), 6000);

      const first = incoming[0];
      if (first) {
        showLocalAnnouncementNotification(
          incoming.length === 1
            ? `Yeni ${sourceName} İlanı`
            : `${sourceName}: ${incoming.length} Yeni İlan`,
          first.title,
          first.url
        );
      }

      setItems((prev) => {
        const filtered = selectedSource
          ? incoming.filter((item) => item.source_slug === selectedSource)
          : incoming;
        if (filtered.length === 0) return prev;

        const existingIds = new Set(prev.map((p) => p.id));
        const fresh = filtered.filter((item) => !existingIds.has(item.id));
        if (fresh.length === 0) return prev;

        setTotal((t) => t + fresh.length);
        return [...fresh, ...prev];
      });
    },
    [selectedSource]
  );

  const { isConnected } = useAnnouncementsWebSocket(handleNewAnnouncements);

  const openAnnouncement = async (item: AnnouncementItem) => {
    await WebBrowser.openBrowserAsync(getAnnouncementOpenUrl(item));
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView
        style={[
          styles.safeArea,
          Platform.OS === 'web' && { paddingTop: Spacing.six + Spacing.two },
        ]}>
        <View style={styles.header}>
          <View>
            <ThemedText type="subtitle">Kamu İlanları</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Toplam {total} güncel ilan
            </ThemedText>
          </View>

          <View
            style={[
              styles.liveBadge,
              { backgroundColor: isConnected ? '#16A34A22' : '#D9770622' },
            ]}>
            <View
              style={[
                styles.liveDot,
                { backgroundColor: isConnected ? '#16A34A' : '#D97706' },
              ]}
            />
            <ThemedText
              type="code"
              style={{ color: isConnected ? '#16A34A' : '#D97706' }}>
              {isConnected ? 'CANLI' : 'BAĞLANIYOR'}
            </ThemedText>
          </View>
        </View>

        {liveNotice && (
          <View style={styles.liveNotice}>
            <ThemedText type="smallBold" style={{ color: '#FFFFFF' }}>
              🔔 {liveNotice}
            </ThemedText>
          </View>
        )}

        <ThemedView type="backgroundElement" style={styles.searchBox}>
          <TextInput
            value={searchInput}
            onChangeText={setSearchInput}
            placeholder="Kurum, kadro veya sınav ara (örn: KPSS)..."
            placeholderTextColor={theme.textSecondary}
            style={[styles.searchInput, { color: theme.text }]}
          />
          {searchInput.length > 0 && (
            <Pressable onPress={() => setSearchInput('')} style={styles.clearBtn}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                ✕
              </ThemedText>
            </Pressable>
          )}
        </ThemedView>

        <View style={styles.chipsWrapper}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsContent}>
            <Pressable onPress={() => setSelectedSource(null)}>
              <ThemedView
                type={selectedSource === null ? 'backgroundSelected' : 'backgroundElement'}
                style={[
                  styles.chip,
                  selectedSource === null && { borderColor: '#2563EB', borderWidth: 1.5 },
                ]}>
                <ThemedText
                  type={selectedSource === null ? 'smallBold' : 'small'}
                  themeColor={selectedSource === null ? 'text' : 'textSecondary'}>
                  Tümü
                </ThemedText>
              </ThemedView>
            </Pressable>

            {sources.map((src) => {
              const active = selectedSource === src.slug;
              return (
                <Pressable key={src.slug} onPress={() => setSelectedSource(src.slug)}>
                  <ThemedView
                    type={active ? 'backgroundSelected' : 'backgroundElement'}
                    style={[
                      styles.chip,
                      active && { borderColor: '#2563EB', borderWidth: 1.5 },
                    ]}>
                    <ThemedText
                      type={active ? 'smallBold' : 'small'}
                      themeColor={active ? 'text' : 'textSecondary'}>
                      {src.name} ({src.announcement_count})
                    </ThemedText>
                  </ThemedView>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        {loading && !refreshing ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#2563EB" />
            <ThemedText type="small" themeColor="textSecondary">
              İlanlar yükleniyor...
            </ThemedText>
          </View>
        ) : error ? (
          <View style={styles.centerBox}>
            <ThemedText type="smallBold" style={{ color: '#DC2626', textAlign: 'center' }}>
              {error}
            </ThemedText>
            <Pressable onPress={() => loadData(false)} style={styles.retryBtn}>
              <ThemedText type="smallBold" style={{ color: '#FFFFFF' }}>
                Tekrar Dene
              </ThemedText>
            </Pressable>
          </View>
        ) : (
          <FlatList
            data={items}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={styles.listContent}
            refreshControl={
              <RefreshControl refreshing={refreshing} onRefresh={() => loadData(true)} />
            }
            ListEmptyComponent={
              <View style={styles.centerBox}>
                <ThemedText type="small" themeColor="textSecondary">
                  Bu filtreye uygun ilan bulunamadı.
                </ThemedText>
              </View>
            }
            ListFooterComponent={
              items.length < total ? (
                <Pressable
                  disabled={loadingMore}
                  onPress={loadMore}
                  style={[styles.loadMoreBtn, loadingMore && { opacity: 0.6 }]}>
                  <ThemedText type="smallBold" style={{ color: '#2563EB' }}>
                    {loadingMore
                      ? 'Yükleniyor...'
                      : `Daha Fazla Yükle (${items.length} / ${total})`}
                  </ThemedText>
                </Pressable>
              ) : undefined
            }
            renderItem={({ item }) => {
              const saved = isFavorite(item.id);
              return (
                <Pressable
                  onPress={() => openAnnouncement(item)}
                  style={({ pressed }) => [pressed && { opacity: 0.75 }]}>
                  <ThemedView type="backgroundElement" style={styles.card}>
                    <View style={styles.cardTopRow}>
                      <View style={styles.sourceTag}>
                        <ThemedText type="code" style={{ color: '#2563EB' }}>
                          {item.source_name}
                        </ThemedText>
                      </View>
                      <View style={styles.cardTopRight}>
                        <ThemedText type="code" themeColor="textSecondary">
                          {item.deadline_at
                            ? `Son Başvuru: ${formatDate(item.deadline_at)}`
                            : formatDate(item.published_at)}
                        </ThemedText>
                        <Pressable
                          hitSlop={8}
                          onPress={(e) => {
                            e.stopPropagation();
                            toggleFavorite(item);
                          }}
                          accessibilityLabel={saved ? 'Favorilerden çıkar' : 'Favorilere ekle'}
                          style={styles.starBtn}>
                          <ThemedText
                            style={[
                              styles.starIcon,
                              { color: saved ? '#F59E0B' : theme.textSecondary },
                            ]}>
                            {saved ? '★' : '☆'}
                          </ThemedText>
                        </Pressable>
                      </View>
                    </View>

                    <ThemedText type="default" style={styles.cardTitle}>
                      {item.title}
                    </ThemedText>

                    <View style={styles.cardFooter}>
                      <ThemedText type="small" themeColor="textSecondary">
                        {item.category ?? item.institution ?? item.source_name}
                      </ThemedText>
                      <ThemedText type="linkPrimary">
                        {item.url.includes('kamuilan.sbb.gov.tr') ? 'PDF İlanı Aç →' : 'İlanı Aç →'}
                      </ThemedText>
                    </View>
                  </ThemedView>
                </Pressable>
              );
            }}
          />
        )}
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveNotice: {
    backgroundColor: '#2563EB',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
    marginBottom: Spacing.two,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Spacing.three,
    paddingHorizontal: Spacing.three,
    marginBottom: Spacing.two,
    height: 44,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
  },
  clearBtn: {
    paddingLeft: Spacing.two,
  },
  chipsWrapper: {
    marginBottom: Spacing.two,
  },
  chipsContent: {
    gap: Spacing.two,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  listContent: {
    gap: Spacing.two + 4,
    paddingTop: Spacing.one,
    paddingBottom: BottomTabInset + Spacing.five,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Spacing.two,
  },
  cardTopRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  starBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  starIcon: {
    fontSize: 20,
  },
  sourceTag: {
    backgroundColor: '#2563EB18',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  cardTitle: {
    lineHeight: 22,
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 2,
  },
  loadMoreBtn: {
    alignItems: 'center',
    paddingVertical: Spacing.three,
    borderRadius: Spacing.three,
    borderWidth: 1,
    borderColor: '#2563EB55',
    marginTop: Spacing.one,
  },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.four,
  },
  retryBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.two,
    borderRadius: Spacing.two,
  },
});
