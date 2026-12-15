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
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getSourceStyle, SOURCE_STYLES } from '@/constants/source-styles';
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

function getDeadlineBadge(
  iso: string | null,
  isDark: boolean
): { label: string; color: string; bg: string } | null {
  if (!iso) return null;
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return null;

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((targetDay - todayStart) / 86_400_000);

  if (diffDays < 0) {
    return { label: 'Süresi Doldu', color: '#64748B', bg: '#64748B22' };
  }
  if (diffDays === 0) {
    return { label: '🔥 SON GÜN', color: '#DC2626', bg: '#DC262624' };
  }
  if (diffDays <= 3) {
    return { label: `⏰ ${diffDays} gün kaldı`, color: '#DC2626', bg: '#DC26261E' };
  }
  if (diffDays <= 7) {
    return { label: `⏰ ${diffDays} gün kaldı`, color: '#D97706', bg: '#D9770622' };
  }
  return {
    label: `Son: ${formatDate(iso)}`,
    color: isDark ? '#CBD5E1' : '#334155',
    bg: isDark ? '#FFFFFF18' : '#0F2A5F12',
  };
}

export default function AnnouncementsScreen() {
  const theme = useTheme();
  const isDark = useColorScheme() === 'dark';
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

  const allSourcesTotal = sources.reduce((sum, s) => sum + s.announcement_count, 0);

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
        const merged = [...fresh, ...prev];
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);
        const tNow = todayStart.getTime();
        const rank = (a: AnnouncementItem) => {
          if (!a.deadline_at) return 1;
          return new Date(a.deadline_at).getTime() >= tNow ? 0 : 2;
        };
        return merged.sort((a, b) => {
          const ra = rank(a);
          const rb = rank(b);
          if (ra !== rb) return ra - rb;
          if (ra === 0 && a.deadline_at && b.deadline_at) {
            return new Date(a.deadline_at).getTime() - new Date(b.deadline_at).getTime();
          }
          return b.id - a.id;
        });
      });
    },
    [selectedSource]
  );

  const { isConnected } = useAnnouncementsWebSocket(handleNewAnnouncements);

  const openAnnouncement = async (item: AnnouncementItem) => {
    await WebBrowser.openBrowserAsync(getAnnouncementOpenUrl(item));
  };

  const allStyle = SOURCE_STYLES.all;
  const allActive = selectedSource === null;

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView
        style={[
          styles.safeArea,
          Platform.OS === 'web' && { paddingTop: Spacing.six + Spacing.three },
        ]}>
        <View style={styles.header}>
          <View>
            <ThemedText type="subtitle">Kamu İlanları</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Toplam {total} ilan • En yakın son başvuru üstte
            </ThemedText>
          </View>

          <View
            style={[
              styles.liveBadge,
              {
                backgroundColor: isConnected ? '#16A34A22' : '#D9770622',
                borderColor: isConnected ? '#16A34A66' : '#D9770666',
              },
            ]}>
            <View
              style={[
                styles.liveDot,
                { backgroundColor: isConnected ? '#16A34A' : '#D97706' },
              ]}
            />
            <ThemedText
              type="code"
              style={{
                color: isConnected ? '#16A34A' : '#D97706',
                fontWeight: '700',
              }}>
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

        <ThemedView
          type="backgroundElement"
          style={[
            styles.searchBox,
            { borderColor: isDark ? '#334155' : '#CBD5E1' },
          ]}>
          <Text style={styles.searchIcon}>🔍</Text>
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
            <Pressable
              onPress={() => setSelectedSource(null)}
              style={({ pressed }) => [pressed && { transform: [{ scale: 0.97 }] }]}>
              <View
                style={[
                  styles.chip,
                  allActive
                    ? {
                        backgroundColor: allStyle.color,
                        borderColor: allStyle.color,
                        shadowColor: allStyle.color,
                        shadowOpacity: 0.3,
                        shadowRadius: 8,
                        shadowOffset: { width: 0, height: 3 },
                        elevation: 4,
                      }
                    : {
                        backgroundColor: isDark ? `${allStyle.color}33` : `${allStyle.color}12`,
                        borderColor: isDark ? '#475569' : `${allStyle.color}45`,
                      },
                ]}>
                <Text style={styles.chipIcon}>{allStyle.icon}</Text>
                <Text
                  style={[
                    styles.chipLabel,
                    { color: allActive ? '#FFFFFF' : theme.text },
                  ]}>
                  Tümü
                </Text>
                {allSourcesTotal > 0 && (
                  <View
                    style={[
                      styles.chipCountPill,
                      {
                        backgroundColor: allActive
                          ? '#FFFFFF2E'
                          : isDark
                            ? '#FFFFFF1A'
                            : `${allStyle.color}20`,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.chipCountText,
                        { color: allActive ? '#FFFFFF' : isDark ? '#E2E8F0' : allStyle.color },
                      ]}>
                      {allSourcesTotal}
                    </Text>
                  </View>
                )}
              </View>
            </Pressable>

            {sources.map((src) => {
              const active = selectedSource === src.slug;
              const visual = getSourceStyle(src.slug);
              return (
                <Pressable
                  key={src.slug}
                  onPress={() => setSelectedSource(src.slug)}
                  style={({ pressed }) => [pressed && { transform: [{ scale: 0.97 }] }]}>
                  <View
                    style={[
                      styles.chip,
                      active
                        ? {
                            backgroundColor: visual.color,
                            borderColor: visual.color,
                            shadowColor: visual.color,
                            shadowOpacity: 0.32,
                            shadowRadius: 8,
                            shadowOffset: { width: 0, height: 3 },
                            elevation: 4,
                          }
                        : {
                            backgroundColor: isDark ? `${visual.color}24` : `${visual.color}12`,
                            borderColor: `${visual.color}55`,
                          },
                    ]}>
                    <Text style={styles.chipIcon}>{visual.icon}</Text>
                    <Text
                      style={[
                        styles.chipLabel,
                        { color: active ? '#FFFFFF' : theme.text },
                      ]}>
                      {src.name}
                    </Text>
                    <View
                      style={[
                        styles.chipCountPill,
                        {
                          backgroundColor: active
                            ? '#FFFFFF2E'
                            : `${visual.color}24`,
                        },
                      ]}>
                      <Text
                        style={[
                          styles.chipCountText,
                          { color: active ? '#FFFFFF' : visual.color },
                        ]}>
                        {src.announcement_count}
                      </Text>
                    </View>
                  </View>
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
              const visual = getSourceStyle(item.source_slug);
              const deadlineBadge = getDeadlineBadge(item.deadline_at, isDark);
              return (
                <Pressable
                  onPress={() => openAnnouncement(item)}
                  style={({ pressed }) => [pressed && { opacity: 0.78 }]}>
                  <ThemedView
                    type="backgroundElement"
                    style={[
                      styles.card,
                      { borderLeftWidth: 4, borderLeftColor: visual.color },
                    ]}>
                    <View style={styles.cardTopRow}>
                      <View
                        style={[
                          styles.sourceTag,
                          { backgroundColor: `${visual.color}1C` },
                        ]}>
                        <Text style={styles.sourceTagIcon}>{visual.icon}</Text>
                        <ThemedText
                          type="code"
                          style={{ color: visual.color, fontWeight: '700' }}>
                          {item.source_name}
                        </ThemedText>
                      </View>
                      <View style={styles.cardTopRight}>
                        {deadlineBadge ? (
                          <View
                            style={[
                              styles.deadlineBadge,
                              { backgroundColor: deadlineBadge.bg },
                            ]}>
                            <Text
                              style={[
                                styles.deadlineBadgeText,
                                { color: deadlineBadge.color },
                              ]}>
                              {deadlineBadge.label}
                            </Text>
                          </View>
                        ) : (
                          <ThemedText type="code" themeColor="textSecondary">
                            {formatDate(item.published_at)}
                          </ThemedText>
                        )}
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
                      <ThemedText
                        type="linkPrimary"
                        style={{ color: visual.color, fontWeight: '700' }}>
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
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  liveNotice: {
    backgroundColor: '#2563EB',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
    borderRadius: Spacing.two + 4,
    marginBottom: Spacing.two,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    marginBottom: Spacing.three,
    height: 48,
    gap: Spacing.two,
  },
  searchIcon: {
    fontSize: 16,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
  },
  clearBtn: {
    paddingLeft: Spacing.two,
  },
  chipsWrapper: {
    marginBottom: Spacing.three,
  },
  chipsContent: {
    gap: 10,
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 15,
    borderWidth: 1.5,
  },
  chipIcon: {
    fontSize: 17,
  },
  chipLabel: {
    fontSize: 15,
    fontWeight: '700',
  },
  chipCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    minWidth: 26,
    alignItems: 'center',
  },
  chipCountText: {
    fontSize: 12,
    fontWeight: '800',
  },
  listContent: {
    gap: Spacing.two + 4,
    paddingTop: Spacing.one,
    paddingBottom: BottomTabInset + Spacing.five,
  },
  card: {
    padding: Spacing.three,
    borderRadius: 14,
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
    fontSize: 22,
  },
  sourceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  sourceTagIcon: {
    fontSize: 13,
  },
  deadlineBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  deadlineBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  cardTitle: {
    lineHeight: 22,
    fontWeight: '600',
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
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#2563EB66',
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
    paddingVertical: Spacing.two + 2,
    borderRadius: 10,
  },
});
