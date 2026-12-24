import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/Avatar';
import { TextButton } from '@/components/Button';
import { Label, Muted } from '@/components/Typography';
import { fontSize, fontWeight, radius, spacing, type Palette } from '@/constants/theme';
import { useStreaks } from '@/lib/progress';
import { useSession } from '@/lib/session';
import type { MyTeam } from '@/lib/teams';
import { useThemedStyles } from '@/lib/theme';

const TOP = 5;

function streakLength(count: number, period: MyTeam['targetPeriod']): string {
  if (period === 'two_weeks') return `${count} × 2 weeks`;
  return `${count} ${period}${count === 1 ? '' : 's'}`;
}

// Team tab: target periods in a row on target. Only running streaks are
// listed: who missed the target is for coaches and admins (the On target card).
export function Streaks({ team, accent }: { team: MyTeam; accent: string }) {
  const styles = useThemedStyles(makeStyles);
  const { session } = useSession();
  const myId = session?.user.id;
  const streaks = useStreaks(team.id);
  const [expanded, setExpanded] = useState(false);

  if (streaks.isPending) return null;

  // Longest first, straight from the database.
  const running = (streaks.data ?? []).filter((row) => row.streak > 0);
  const myIndex = running.findIndex((row) => row.user_id === myId);
  const shown = expanded
    ? running
    : running.filter((_, index) => index < TOP || index === myIndex);

  return (
    <View style={styles.card}>
      <Label>Streaks</Label>
      {streaks.isError ? (
        <Muted style={styles.small}>Couldn’t load streaks. Pull down to try again.</Muted>
      ) : running.length === 0 ? (
        <Muted style={styles.small}>No streaks yet. Hit the target to start one.</Muted>
      ) : (
        <View>
          <Muted style={styles.small}>Targets hit in a row</Muted>
          {shown.map((row) => (
            <View key={row.user_id} style={styles.row}>
              <Avatar name={row.name} path={row.avatar_path} color={accent} size={32} />
              <Text style={styles.name} numberOfLines={1}>
                {row.name || 'Unnamed'}
                {row.user_id === myId ? <Text style={styles.you}> (you)</Text> : null}
              </Text>
              <Text style={styles.count}>{streakLength(row.streak, team.targetPeriod)}</Text>
            </View>
          ))}
          {running.length > TOP ? (
            <TextButton
              title={expanded ? `Show top ${TOP}` : `See all ${running.length}`}
              onPress={() => setExpanded((open) => !open)}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    card: {
      gap: spacing.md,
      marginHorizontal: spacing.xl,
      padding: spacing.xl,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    small: {
      fontSize: fontSize.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
    },
    name: {
      flex: 1,
      fontSize: fontSize.md,
      fontWeight: fontWeight.semibold,
      color: colors.text,
    },
    you: {
      fontWeight: fontWeight.regular,
      color: colors.textMuted,
    },
    count: {
      fontSize: fontSize.sm,
      fontWeight: fontWeight.semibold,
      color: colors.text,
    },
  });
