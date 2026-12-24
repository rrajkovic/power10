import { StyleSheet, Switch, Text, View } from 'react-native';
import { Button } from '@/components/Button';
import { Card } from '@/components/settings/parts';
import { ErrorText, Muted } from '@/components/Typography';
import { fontSize, spacing, type Palette } from '@/constants/theme';
import {
  pushSupported,
  useMutedKinds,
  usePushStatus,
  useSetNotificationKind,
  useTurnOnPush,
  type NotificationKind,
} from '@/lib/push';
import { useThemedStyles } from '@/lib/theme';

const KINDS: { kind: NotificationKind; label: string; hint: string }[] = [
  { kind: 'comment', label: 'Comments', hint: 'Someone comments on your workout' },
  { kind: 'reaction', label: 'Reactions', hint: 'Someone reacts to your workout' },
  { kind: 'flag', label: 'Workout checks', hint: 'Your photo doesn’t match, or a coach rejects a workout' },
  { kind: 'reminder', label: 'Calendar reminders', hint: 'At 6 pm, about what’s on tomorrow' },
  { kind: 'nudge', label: 'Nudges', hint: 'A coach reminds you about the target' },
];

// Which notifications you get, and turning them on for this phone.
export function NotificationsCard({ accent }: { accent: string }) {
  const styles = useThemedStyles(makeStyles);
  const status = usePushStatus();
  const turnOn = useTurnOnPush();
  const muted = useMutedKinds();
  const setKind = useSetNotificationKind();

  return (
    <Card title="Notifications">
      {!pushSupported ? (
        <Muted style={styles.small}>
          This version of the app can’t receive notifications. What you choose here is saved for your
          phone.
        </Muted>
      ) : status.data === false ? (
        <Button title="Turn on for this phone" loading={turnOn.isPending} onPress={() => turnOn.mutate()} />
      ) : null}
      {turnOn.isError ? <ErrorText>{turnOn.error.message}</ErrorText> : null}
      {setKind.isError ? <ErrorText>Couldn’t save that. Try again.</ErrorText> : null}

      {KINDS.map(({ kind, label, hint }) => (
        <View key={kind} style={styles.row}>
          <View style={styles.text}>
            <Text style={styles.label}>{label}</Text>
            <Muted style={styles.small}>{hint}</Muted>
          </View>
          <Switch
            accessibilityLabel={label}
            value={!(muted.data ?? []).includes(kind)}
            disabled={!muted.data}
            onValueChange={(enabled) => setKind.mutate({ kind, enabled })}
            trackColor={{ true: accent }}
          />
        </View>
      ))}
    </Card>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    text: {
      flex: 1,
      gap: 2,
    },
    label: {
      fontSize: fontSize.md,
      color: colors.text,
    },
    small: {
      fontSize: fontSize.sm,
    },
  });
