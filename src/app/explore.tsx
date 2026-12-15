import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getSourceStyle } from '@/constants/source-styles';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import {
  fetchSources,
  getApiBaseUrl,
  type SourceItem,
  triggerSourceSync,
  triggerSyncAll,
  triggerTestBroadcast,
} from '@/services/api';

function formatTime(iso: string | null): string {
  if (!iso) return 'Henüz taranmadı';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Henüz taranmadı';
  return date.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function SourcesScreen() {
  const [sources, setSources] = useState<SourceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [syncingSlug, setSyncingSlug] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadSources = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const data = await fetchSources();
      setSources(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Kaynaklar alınamadı';
      setError(`${message} (${getApiBaseUrl()})`);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadSources(false);
  }, [loadSources]);

  const handleManualSync = async (slug: string, name: string) => {
    setSyncingSlug(slug);
    setFeedback(null);
    try {
      const result = await triggerSourceSync(slug);
      await loadSources(true);
      if (result.status === 'success') {
        setFeedback(
          `${name}: ${result.items_found ?? 0} ilan kontrol edildi, ${result.items_inserted ?? 0} yeni ilan eklendi.`
        );
      } else {
        setFeedback(`${name}: ${result.error ?? result.reason ?? result.status}`);
      }
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Tarama başarısız oldu');
    } finally {
      setSyncingSlug(null);
    }
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setFeedback(null);
    try {
      const { results } = await triggerSyncAll();
      await loadSources(true);
      const totalInserted = results.reduce((sum, r) => sum + (r.items_inserted ?? 0), 0);
      setFeedback(`Tüm kaynaklar tarandı. Yeni eklenen toplam ilan: ${totalInserted}`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Toplu tarama başarısız oldu');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleTestBroadcast = async () => {
    setSendingTest(true);
    setFeedback(null);
    try {
      await triggerTestBroadcast();
      setFeedback('Canlı test bildirimi gönderildi! İlanlar sekmesini veya telefon bildirimini kontrol et.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Test bildirimi gönderilemedi');
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <ThemedView style={styles.root}>
      <SafeAreaView
        style={[
          styles.safeArea,
          Platform.OS === 'web' && { paddingTop: Spacing.six + Spacing.two },
        ]}>
        <ScrollView
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => loadSources(true)} />
          }
          contentContainerStyle={styles.scrollContent}>
          <View style={styles.header}>
            <ThemedText type="subtitle">İlan Kaynakları</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              Her resmî kurum bağımsız olarak 5–15 dk aralıklarla kontrol edilir.
            </ThemedText>
          </View>

          <View style={styles.topActions}>
            <Pressable
              disabled={syncingAll}
              onPress={handleSyncAll}
              style={[styles.primaryBtn, syncingAll && { opacity: 0.6 }]}>
              <ThemedText type="smallBold" style={{ color: '#FFFFFF' }}>
                {syncingAll ? 'Taranıyor...' : 'Tümünü Tara'}
              </ThemedText>
            </Pressable>

            <Pressable
              disabled={sendingTest}
              onPress={handleTestBroadcast}
              style={[styles.outlineBtn, sendingTest && { opacity: 0.6 }]}>
              <ThemedText type="smallBold" style={{ color: '#2563EB' }}>
                {sendingTest ? 'Gönderiliyor...' : '🔔 Test Bildirimi'}
              </ThemedText>
            </Pressable>
          </View>

          {feedback && (
            <ThemedView type="backgroundSelected" style={styles.feedbackBanner}>
              <ThemedText type="small">{feedback}</ThemedText>
            </ThemedView>
          )}

          {loading ? (
            <ActivityIndicator size="large" color="#2563EB" style={{ marginTop: 40 }} />
          ) : error ? (
            <View style={styles.errorBox}>
              <ThemedText type="smallBold" style={{ color: '#DC2626', textAlign: 'center' }}>
                {error}
              </ThemedText>
              <Pressable onPress={() => loadSources(false)} style={styles.primaryBtn}>
                <ThemedText type="smallBold" style={{ color: '#FFFFFF' }}>
                  Tekrar Dene
                </ThemedText>
              </Pressable>
            </View>
          ) : (
            sources.map((src) => {
              const isOk = src.last_status === 'success';
              const isErr = src.last_status === 'error';
              const statusColor = isOk ? '#16A34A' : isErr ? '#DC2626' : '#6B7280';
              const statusLabel = isOk ? 'Aktif' : isErr ? 'Hata' : 'Beklemede';
              const isSyncing = syncingSlug === src.slug;
              const visual = getSourceStyle(src.slug);

              return (
                <ThemedView
                  key={src.slug}
                  type="backgroundElement"
                  style={[styles.card, { borderLeftWidth: 4, borderLeftColor: visual.color }]}>
                  <View style={styles.cardHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 18 }}>{visual.icon}</Text>
                      <ThemedText type="smallBold">{src.name}</ThemedText>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: `${statusColor}22` }]}>
                      <View style={[styles.dot, { backgroundColor: statusColor }]} />
                      <ThemedText type="code" style={{ color: statusColor }}>
                        {statusLabel}
                      </ThemedText>
                    </View>
                  </View>

                  <View style={styles.metaRow}>
                    <ThemedText type="small" themeColor="textSecondary">
                      {src.announcement_count} ilan • Her {src.interval_minutes} dk •{' '}
                      {src.fetch_type.toUpperCase()}
                    </ThemedText>
                  </View>

                  <ThemedText type="code" themeColor="textSecondary">
                    Son kontrol: {formatTime(src.last_checked_at)}
                  </ThemedText>

                  {src.last_error && (
                    <ThemedText type="code" style={{ color: '#DC2626' }}>
                      Hata: {src.last_error}
                    </ThemedText>
                  )}

                  <View style={styles.actionsRow}>
                    <Pressable
                      onPress={() =>
                        WebBrowser.openBrowserAsync(
                          src.slug === 'kariyer-kapisi'
                            ? 'https://kariyerkapisi.gov.tr/isealim'
                            : src.base_url
                        )
                      }
                      style={styles.secondaryBtn}>
                      <ThemedText type="linkPrimary">Siteye Git →</ThemedText>
                    </Pressable>

                    <Pressable
                      disabled={isSyncing}
                      onPress={() => handleManualSync(src.slug, src.name)}
                      style={[styles.primaryBtn, isSyncing && { opacity: 0.6 }]}>
                      <ThemedText type="smallBold" style={{ color: '#FFFFFF' }}>
                        {isSyncing ? 'Taranıyor...' : 'Şimdi Tara'}
                      </ThemedText>
                    </Pressable>
                  </View>
                </ThemedView>
              );
            })
          )}
        </ScrollView>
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
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: BottomTabInset + Spacing.five,
    gap: Spacing.three,
  },
  header: {
    gap: Spacing.one,
  },
  topActions: {
    flexDirection: 'row',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  feedbackBanner: {
    padding: Spacing.three,
    borderRadius: Spacing.two,
  },
  errorBox: {
    alignItems: 'center',
    gap: Spacing.three,
    paddingVertical: Spacing.five,
  },
  card: {
    padding: Spacing.three,
    borderRadius: Spacing.three,
    gap: Spacing.two,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: Spacing.one,
  },
  secondaryBtn: {
    paddingVertical: 4,
  },
  primaryBtn: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  outlineBtn: {
    borderWidth: 1.5,
    borderColor: '#2563EB',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
});
