import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { fontWeight } from '@/constants/theme';
import { useAvatarUrl } from '@/lib/avatars';
import { withAlpha } from '@/lib/color';
import { useTheme } from '@/lib/theme';

export function initials(name: string | null | undefined): string {
  const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}

// A round profile photo. Without one (or while it loads): initials, tinted
// with the team color.
export function Avatar({
  name,
  path,
  color,
  size = 36,
}: {
  name: string | null | undefined;
  // profiles.avatar_path
  path?: string | null;
  color: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const url = useAvatarUrl(path);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[styles.circle, shape, { backgroundColor: withAlpha(color, 0.22) }]}>
      <Text style={[styles.text, { fontSize: size * 0.38, color: colors.text }]}>{initials(name)}</Text>
      {url ? (
        <Image
          source={{ uri: url, cacheKey: path ?? undefined }}
          style={[StyleSheet.absoluteFill, shape]}
          contentFit="cover"
          accessible={false}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  circle: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  text: {
    fontWeight: fontWeight.bold,
  },
});
