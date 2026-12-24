import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Label, Muted } from '@/components/Typography';
import { radius, spacing, type Palette } from '@/constants/theme';
import type { MyTeam } from '@/lib/teams';
import { useThemedStyles } from '@/lib/theme';

const day = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' });

// On Home, while you're in the two weeks you get to add a school email.
export function EmailNotice({ team }: { team: MyTeam }) {
  const styles = useThemedStyles(makeStyles);
  if (!team.graceUntil) return null;
  return (
    <View style={styles.card}>
      <Label style={styles.title}>Add your school email</Label>
      <Muted>
        {team.name} needs an email ending in {team.allowedDomains.join(' or ')}. Add one by{' '}
        {day.format(new Date(team.graceUntil))} to stay on the team.
      </Muted>
      <Button title="Add email" onPress={() => router.push('/emails')} />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    card: {
      gap: spacing.md,
      marginHorizontal: spacing.xl,
      padding: spacing.lg,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.caution,
    },
    title: {
      color: colors.caution,
    },
  });
