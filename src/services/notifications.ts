import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { getApiBaseUrl } from '@/services/api';

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

export async function registerForNotificationsAsync(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return null;
  }

  const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync('kamu_ilanlari', {
        name: 'Kamu İlanları',
        importance: Notifications.AndroidImportance.HIGH,
      });
    } catch {
      // Expo Go kanal sınırlaması varsa varsayılan kanalla devam et
    }
  }

  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return null;
    }
  } catch {
    return null;
  }

  // Android Expo Go'da uzak Expo Push Token desteklenmez (Development Build gerekir)
  if (!Device.isDevice || (Platform.OS === 'android' && isExpoGo)) {
    return null;
  }

  try {
    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    const tokenResponse = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined
    );
    const token = tokenResponse.data;

    await fetch(`${getApiBaseUrl()}/api/v1/devices/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expo_push_token: token,
        platform: Platform.OS,
        subscribed_sources: null,
      }),
    });

    return token;
  } catch {
    return null;
  }
}

export async function showLocalAnnouncementNotification(
  title: string,
  body: string,
  url?: string
): Promise<void> {
  if (Platform.OS === 'web') {
    return;
  }

  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: url ? { url } : {},
      },
      trigger: null,
    });
  } catch {
    // Bildirim gösterilemese bile uygulama akışını bozma
  }
}

export function subscribeNotificationTap(): () => void {
  if (Platform.OS === 'web') {
    return () => {};
  }

  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    const url = response.notification.request.content.data?.url;
    if (typeof url === 'string' && url.length > 0) {
      WebBrowser.openBrowserAsync(url);
    }
  });

  return () => subscription.remove();
}