import { StyleSheet, Switch, View } from 'react-native';
import { Muted } from '@/components/Typography';
import { fontSize, spacing } from '@/constants/theme';
import { teamWrites } from '@/lib/settings';
import type { MyTeam } from '@/lib/teams';
import { Card, SavedField } from './parts';
import type { Save } from './types';

// "upenn.edu, @drexel.edu" → ['upenn.edu', 'drexel.edu']. Null if one of them
// isn't a domain.
function parseDomains(text: string): string[] | null {
  const domains = text
    .split(/[\s,;]+/)
    .map((part) => part.trim().toLowerCase().replace(/^.*@/, ''))
    .filter(Boolean);
  return domains.every((d) => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) ? [...new Set(domains)] : null;
}

// Whether members have to prove they're at the school.
export function SchoolEmailCard({ team, save }: { team: MyTeam; save: Save }) {
  const ready = team.allowedDomains.length > 0;
  return (
    <Card
      title="School email"
      hint="Only people with a confirmed email from your school can be on the team. Anyone already on it without one gets 2 weeks to add it, then loses access until they do."
    >
      <SavedField
        label="Email endings, separated by commas"
        saved={team.allowedDomains.join(', ')}
        placeholder="upenn.edu"
        hint="upenn.edu also covers seas.upenn.edu."
        check={(text) => {
          const domains = parseDomains(text);
          if (!domains) return 'Like upenn.edu';
          return domains.length === 0 && team.requiresEmailDomain ? 'Turn the requirement off first' : null;
        }}
        onSave={(text) => save(teamWrites.update(team.id, { allowed_domains: parseDomains(text) ?? [] }))}
      />
      <View style={styles.row}>
        <Switch
          accessibilityLabel="Require a school email"
          value={team.requiresEmailDomain}
          disabled={!ready}
          onValueChange={(value) => save(teamWrites.update(team.id, { require_email_domain: value }))}
        />
        <Muted style={styles.text}>
          {ready ? 'Require a school email' : 'Require a school email (add an ending first)'}
        </Muted>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  text: {
    flex: 1,
    fontSize: fontSize.sm,
  },
});
