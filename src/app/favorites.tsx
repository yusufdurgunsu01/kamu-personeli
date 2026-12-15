import * as WebBrowser from 'expo-web-browser';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { getSourceStyle } from '@/constants/source-styles';
import { BottomTabInset, MaxContentWidth, Spacing } from '@/constants/theme';
import { useFavorites } from '@/context/favorites-context';
import { type AnnouncementItem, getAnnouncementOpenUrl } from '@/services/api';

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

export default function FavoritesScreen() {
  const { favorites, count, toggleFavorite, clearFavorites } = useFavorites();

  const sortedFavorites = [...favorites].sort((a, b) => {
    const nowStart = new Date();
    nowStart.setHours(0, 0, 0, 0);
    const tNow = nowStart.getTime();

    const rank = (item: AnnouncementItem) => {
      if (!item.deadline_at) return 1;
      const t = new Date(item.deadline_at).getTime();
      return t >= tNow ? 0 : 2;
    };

    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0 && a.deadline_at && b.deadline_at) {
      return new Date(a.deadline_at).getTime() - new Date(b.deadline_at).getTime();
    }
    return 0;
  });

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
            <ThemedText type="subtitle">Favori İlanlar</ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {count > 0 ? `${count} kayıtlı ilan` : 'Henüz kayıtlı ilan yok'}
            </ThemedText>
          </View>

          {count > 0 && (
            <Pressable onPress={clearFavorites} style={styles.clearAllBtn}>
              <ThemedText type="code" style={{ color: '#DC2626' }}>
                Tümünü Temizle
              </ThemedText>
            </Pressable>
          )}
        </View>

        <FlatList
          data={sortedFavorites}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <ThemedText type="subtitle" style={styles.emptyStar}>
                ☆
              </ThemedText>
              <ThemedText type="smallBold" style={styles.emptyTitle}>
                Favori listen boş
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary" style={styles.emptyDesc}>
                İlanlar sekmesindeki herhangi bir ilanın sağ üstündeki yıldız (☆) simgesine
                dokunarak buraya kaydedebilirsin.
              </ThemedText>
            </View>
          }
          renderItem={({ item }) => {
            const visual = getSourceStyle(item.source_slug);
            return (
              <Pressable
                onPress={() => openAnnouncement(item)}
                style={({ pressed }) => [pressed && { opacity: 0.78 }]}>
                <ThemedView
                  type="backgroundElement"
                  style={[styles.card, { borderLeftWidth: 4, borderLeftColor: visual.color }]}>
                  <View style={styles.cardTopRow}>
                    <View style={[styles.sourceTag, { backgroundColor: `${visual.color}1C` }]}>
                      <Text style={{ fontSize: 13 }}>{visual.icon}</Text>
                      <ThemedText type="code" style={{ color: visual.color, fontWeight: '700' }}>
                        {item.source_name}
                      </ThemedText>
                    </View>

                    <View style={styles.topRight}>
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
                        style={styles.starBtn}>
                        <ThemedText style={styles.starActive}>★</ThemedText>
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
    paddingBottom: Spacing.three,
  },
  clearAllBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#DC262618',
  },
  listContent: {
    gap: Spacing.two + 4,
    paddingTop: Spacing.one,
    paddingBottom: BottomTabInset + Spacing.five,
    flexGrow: 1,
  },
  emptyBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.six,
    gap: Spacing.two,
  },
  emptyStar: {
    fontSize: 44,
    color: '#D97706',
  },
  emptyTitle: {
    textAlign: 'center',
  },
  emptyDesc: {
    textAlign: 'center',
    maxWidth: 320,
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
  topRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  sourceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  starBtn: {
    paddingHorizontal: 4,
    paddingVertical: 2,
  },
  starActive: {
    fontSize: 20,
    color: '#F59E0B',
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
});
