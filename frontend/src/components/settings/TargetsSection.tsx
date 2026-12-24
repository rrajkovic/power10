import { StyleSheet, View } from 'react-native';
import { Chips } from '@/components/Chips';
import { spacing } from '@/constants/theme';
import { visibleAccent } from '@/lib/color';
import { parseCredits, targetWrites, teamWrites } from '@/lib/settings';
import type { MyTeam, TargetPeriod } from '@/lib/teams';
import { useTheme } from '@/lib/theme';
import { Card, SavedField } from './parts';
import { SeasonsCard } from './SeasonsCard';
import { SpecialWeeks } from './SpecialWeeks';
import type { Save, Setup } from './types';

const PERIODS: { value: TargetPeriod; label: string }[] = [
  { value: 'week', label: 'Every week' },
  { value: 'two_weeks', label: 'Every 2 weeks' },
  { value: 'month', label: 'Every month' },
];

const PERIOD_WORDS = { week: 'week', two_weeks: 'two weeks', month: 'month' } as const;

// What athletes have to do each period, and the season it applies to.
export function TargetsSection({
  team,
  setup,
  save,
  onPickSeason,
}: {
  team: MyTeam;
  setup: Setup;
  save: Save;
  onPickSeason: (seasonId: string | null) => void;
}) {
  const { scheme } = useTheme();
  const season = setup.season;
  const total = setup.targets.find((target) => target.activity_type_id === null) ?? null;
  const per = PERIOD_WORDS[team.targetPeriod];

  if (!season) {
    return <SeasonsCard team={team} setup={setup} save={save} onPick={onPickSeason} />;
  }

  // Empty box = "none". Returns undefined for something that isn't a number.
  const read = (text: string): number | null | undefined => {
    if (!text.trim()) return null;
    return parseCredits(text) ?? undefined;
  };
  const checkCredits = (text: string) => (read(text) === undefined ? 'A number, or leave it empty' : null);

  return (
    <>
      <SeasonsCard team={team} setup={setup} save={save} onPick={onPickSeason} />

      <Card title="How often" hint="Targets start again at the beginning of each period. Weeks run Monday to Sunday.">
        <Chips
          options={PERIODS}
          value={team.targetPeriod}
          onChange={(value) => value && save(teamWrites.update(team.id, { target_period: value }))}
          accent={visibleAccent(team.accentPrimary, scheme)}
        />
      </Card>

      <Card title="Target" hint={`Credits each athlete should reach every ${per}. Coaches don't have a target.`}>
        <SavedField
          label={`Required credits per ${per}`}
          saved={String(total?.min_credits ?? 0)}
          keyboardType="decimal-pad"
          check={(text) => (parseCredits(text) === null ? 'A number' : null)}
          onSave={(text) =>
            save(
              targetWrites.save(team.id, season.id, null, total, parseCredits(text) ?? 0, total?.max_credits ?? null),
            )
          }
        />
        <SavedField
          label={`Maximum credits per ${per} (optional)`}
          saved={total?.max_credits == null ? '' : String(total.max_credits)}
          placeholder="No maximum"
          keyboardType="decimal-pad"
          hint="Going over shows a gentle warning to coaches. Leave empty for no maximum."
          check={(text) => {
            const value = read(text);
            if (value === undefined) return 'A number, or leave it empty';
            return value !== null && value < (total?.min_credits ?? 0) ? 'Can’t be less than the required credits' : null;
          }}
          onSave={(text) =>
            save(targetWrites.save(team.id, season.id, null, total, total?.min_credits ?? 0, read(text) ?? null))
          }
        />
      </Card>

      <Card
        title="By activity"
        hint={`For example, at least 3 credits of Lift every ${per}, or no more than 5 of Bike. The most is a gentle limit: going over is shown, not blocked. Leave empty for none.`}
      >
        {setup.types.map((type) => {
          const target = setup.targets.find((t) => t.activity_type_id === type.id) ?? null;
          const min = target?.min_credits ?? 0;
          const max = target?.max_credits ?? null;
          return (
            <View key={`${season.id}-${type.id}`} style={styles.dates}>
              <View style={styles.date}>
                <SavedField
                  label={`${type.name}: at least`}
                  saved={min > 0 ? String(min) : ''}
                  placeholder="None"
                  keyboardType="decimal-pad"
                  check={(text) =>
                    checkCredits(text) ?? (max !== null && (read(text) ?? 0) > max ? 'More than the most' : null)
                  }
                  onSave={(text) =>
                    save(targetWrites.save(team.id, season.id, type.id, target, read(text) ?? 0, max))
                  }
                />
              </View>
              <View style={styles.date}>
                <SavedField
                  label="At most"
                  saved={max === null ? '' : String(max)}
                  placeholder="None"
                  keyboardType="decimal-pad"
                  check={(text) => {
                    const value = read(text);
                    return checkCredits(text) ?? (value != null && value < min ? 'Less than “at least”' : null);
                  }}
                  onSave={(text) =>
                    save(targetWrites.save(team.id, season.id, type.id, target, min, read(text) ?? null))
                  }
                />
              </View>
            </View>
          );
        })}
      </Card>

      <SpecialWeeks team={team} setup={setup} save={save} />
    </>
  );
}

const styles = StyleSheet.create({
  dates: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  date: {
    flex: 1,
  },
});
