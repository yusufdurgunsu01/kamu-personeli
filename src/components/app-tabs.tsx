import { NativeTabs } from 'expo-router/native-tabs';
import { useColorScheme } from 'react-native';

import { useFavorites } from '@/context/favorites-context';

export default function AppTabs() {
  const isDark = useColorScheme() === 'dark';
  const { count } = useFavorites();

  return (
    <NativeTabs
      backgroundColor={isDark ? '#0B1730' : '#0F2A5F'}
      indicatorColor="#2563EB"
      rippleColor="#3B82F644"
      tintColor="#FFFFFF"
      iconColor={{
        default: '#93C5FD',
        selected: '#FFFFFF',
      }}
      labelStyle={{
        default: { color: '#CBD5E1', fontSize: 12, fontWeight: '600' },
        selected: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
      }}
      badgeBackgroundColor="#F59E0B"
      badgeTextColor="#0F172A">
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>İlanlar</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require('@/assets/images/tabIcons/home.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="favorites">
        <NativeTabs.Trigger.Label>Favoriler</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          sf={{ default: 'star', selected: 'star.fill' }}
          md="star"
        />
        <NativeTabs.Trigger.Badge>{count > 0 ? String(count) : undefined}</NativeTabs.Trigger.Badge>
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="explore">
        <NativeTabs.Trigger.Label>Kaynaklar</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon
          src={require('@/assets/images/tabIcons/explore.png')}
          renderingMode="template"
        />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
