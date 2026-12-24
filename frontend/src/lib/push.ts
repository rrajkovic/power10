import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import { router } from 'expo-router';
import { Platform } from 'react-native';
import type { Database } from './database.types';
import { useSession } from './session';
import { supabase } from './supabase';

// Push notifications: registering this phone, what you want to hear about,
// and opening the right screen when one is tapped.
//
// Receiving them needs an installed build of the app that's set up with Expo
// (its project id) and with Apple / Google. Browsers, and Expo Go on Android,
// can't. The notification code is only loaded where it can work.

export type NotificationKind = Database['public']['Enums']['notification_kind'];

const projectId: string | undefined =
  Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

export const pushSupported =
  Platform.OS !== 'web' &&
  Device.isDevice &&
  !!projectId &&
  !(Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient);

// This phone's address for notifications, once known.
let deviceToken: string | null = null;

async function register(ask: boolean): Promise<boolean> {
  const Notifications = await import('expo-notifications');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Power10',
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && ask) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return false;

  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { error } = await supabase.rpc('register_push_token', {
    device_token: token,
    device_platform: Platform.OS === 'ios' ? 'ios' : 'android',
  });
  if (error) throw error;
  deviceToken = token;
  return true;
}

// Whether this phone gets notifications. Also refreshes its registration, if
// you allowed them before.
export function usePushStatus() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['push_status', session?.user.id],
    enabled: !!session && pushSupported,
    staleTime: Infinity,
    queryFn: () => register(false),
  });
}

export function useTurnOnPush() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (!(await register(true))) {
        throw new Error('Notifications are off for this app. Allow them in your phone’s Settings.');
      }
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['push_status'] }),
  });
}

// Signs out. This phone stops getting your notifications first.
export async function signOut() {
  if (deviceToken) {
    await supabase.from('push_tokens').delete().eq('token', deviceToken);
    deviceToken = null;
  }
  await supabase.auth.signOut();
}

// Opens the screen a tapped notification points at, including the one that
// started the app. Returns a function that stops listening.
export function followNotificationTaps(): () => void {
  if (!pushSupported) return () => {};
  let stopped = false;
  let stop = () => {};
  import('expo-notifications').then((Notifications) => {
    if (stopped) return;
    // Also show them while the app is open.
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldPlaySound: false,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
    const open = (data: Record<string, unknown> | null | undefined) => {
      const path = data?.path;
      // (Typed as a plain string because the path is only known at run time.)
      if (typeof path === 'string' && path.startsWith('/')) router.push(path as '/feed');
      Notifications.clearLastNotificationResponse();
    };
    const opening = Notifications.getLastNotificationResponse();
    if (opening) open(opening.notification.request.content.data);
    const listener = Notifications.addNotificationResponseReceivedListener((response) =>
      open(response.notification.request.content.data),
    );
    stop = () => listener.remove();
  });
  return () => {
    stopped = true;
    stop();
  };
}

// ---------------------------------------------------------------------------
// What you want to hear about
// ---------------------------------------------------------------------------

// The kinds you turned off. Everything else is on.
export function useMutedKinds() {
  const { session } = useSession();
  return useQuery({
    queryKey: ['notification_settings', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.from('notification_settings').select('kind').eq('enabled', false);
      if (error) throw error;
      return data.map((row) => row.kind);
    },
  });
}

export function useSetNotificationKind() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const key = ['notification_settings', session?.user.id];
  return useMutation({
    mutationFn: async ({ kind, enabled }: { kind: NotificationKind; enabled: boolean }) => {
      // No row means "on", so turning a kind on just removes its row.
      const userId = session!.user.id;
      const removed = await supabase.from('notification_settings').delete().eq('user_id', userId).eq('kind', kind);
      if (removed.error) throw removed.error;
      if (enabled) return;
      const { error } = await supabase.from('notification_settings').insert({ user_id: userId, kind, enabled });
      if (error) throw error;
    },
    // Move the switch straight away; put it right if saving fails.
    onMutate: ({ kind, enabled }) => {
      queryClient.setQueryData<NotificationKind[]>(key, (muted = []) =>
        enabled ? muted.filter((k) => k !== kind) : [...muted, kind],
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: key }),
  });
}
