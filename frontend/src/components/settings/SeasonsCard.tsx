import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { DateField } from '@/components/calendar/Pickers';
import { Chips } from '@/components/Chips';
import { TextField } from '@/components/TextField';
import { Muted } from '@/components/Typography';
import { fontSize, spacing } from '@/constants/theme';
import { visibleAccent } from '@/lib/color';
import { todayInTimeZone } from '@/lib/logging';
import { addDays } from '@/lib/progress';
import { seasonWrites, type Season } from '@/lib/settings';
import type { MyTeam } from '@/lib/teams';
import { useTheme } from '@/lib/theme';
import { Card, SavedField, SmallButton } from './parts';
import type { Save, Setup } from './types';

// The team's seasons: pick one to set its targets and dates, or add the next.
// Everything else in the Targets section is about the season picked here.
export function SeasonsCard({
  team,
  setup,
  save,
  onPick,
}: {
  team: MyTeam;
  setup: Setup;
  save: Save;
  onPick: (seasonId: string | null) => void;
}) {
  const { scheme } = useTheme();
  const accent = visibleAccent(team.accentPrimary, scheme);
  const [adding, setAdding] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { season, seasons } = setup;

  return (
    <Card
      title={adding ? 'New season' : seasons.length > 1 ? 'Seasons' : 'Season'}
      hint="A season has its own dates and targets, and sets the range for season totals. Two-week periods count from the Monday of its first week."
    >
      {seasons.length > 1 && !adding ? (
        <Chips
          options={seasons.map((s) => ({ value: s.id, label: s.name }))}
          value={season?.id ?? null}
          onChange={(id) => {
            setConfirmingDelete(false);
            onPick(id);
          }}
          accent={accent}
        />
      ) : null}

      {adding ? null : season ? (
        <>
          <SavedField
            key={`${season.id}-name`}
            label="Name"
            saved={season.name}
            check={(text) =>
              text.trim().length < 1 || text.trim().length > 60 ? 'Between 1 and 60 letters' : null
            }
            onSave={(name) => save(seasonWrites.update(season.id, { name }))}
          />
          <DateField
            label="First day"
            value={season.start_date}
            onChange={(start_date) =>
              start_date <= season.end_date && save(seasonWrites.update(season.id, { start_date }))
            }
            accent={accent}
          />
          <DateField
            label="Last day"
            value={season.end_date}
            onChange={(end_date) => save(seasonWrites.update(season.id, { end_date }))}
            earliest={season.start_date}
            accent={accent}
          />
        </>
      ) : (
        <Muted>This team has no season yet. Targets need one.</Muted>
      )}

      {adding ? (
        <NewSeason
          team={team}
          seasons={seasons}
          accent={accent}
          copiedFrom={season?.name}
          onCancel={() => setAdding(false)}
          onAdd={(values) => {
            save(seasonWrites.add(team.id, values, season?.id ?? null));
            setAdding(false);
          }}
        />
      ) : (
        <Button title="Add a season" variant="secondary" onPress={() => setAdding(true)} />
      )}

      {season && seasons.length > 1 && !adding ? (
        confirmingDelete ? (
          <>
            <Muted style={styles.small}>
              Delete {season.name} and its targets? Workouts are kept, but they no longer belong to a
              season.
            </Muted>
            <View style={styles.row}>
              <SmallButton title="Keep" onPress={() => setConfirmingDelete(false)} />
              <SmallButton
                title="Delete season"
                onPress={() => {
                  save(seasonWrites.remove(season.id));
                  setConfirmingDelete(false);
                  onPick(null);
                }}
              />
            </View>
          </>
        ) : (
          <SmallButton title="Delete this season" quiet onPress={() => setConfirmingDelete(true)} />
        )
      ) : null}
    </Card>
  );
}

function NewSeason({
  team,
  seasons,
  accent,
  copiedFrom,
  onAdd,
  onCancel,
}: {
  team: MyTeam;
  seasons: Season[];
  accent: string;
  copiedFrom: string | undefined;
  onAdd: (values: { name: string; start: string; end: string }) => void;
  onCancel: () => void;
}) {
  // Starts the day after the last one ends.
  const last = seasons.reduce<string | null>(
    (latest, s) => (latest === null || s.end_date > latest ? s.end_date : latest),
    null,
  );
  const [name, setName] = useState('');
  const [start, setStart] = useState(last ? addDays(last, 1) : todayInTimeZone(team.timeZone));
  const [end, setEnd] = useState(() => addDays(start, 180));
  const clash = seasons.find((s) => start <= s.end_date && end >= s.start_date);
  const problem = end < start ? 'On or after the first day' : clash ? `Overlaps with ${clash.name}` : null;

  return (
    <View style={styles.form}>
      <TextField label="Name" placeholder="Spring 2027" value={name} onChangeText={setName} maxLength={60} />
      <DateField label="First day" value={start} onChange={setStart} accent={accent} />
      <DateField label="Last day" value={end} onChange={setEnd} earliest={start} accent={accent} error={problem} />
      {copiedFrom ? (
        <Muted style={styles.small}>It starts with a copy of {copiedFrom}’s targets.</Muted>
      ) : null}
      <View style={styles.row}>
        <View style={styles.grow}>
          <Button title="Cancel" variant="secondary" onPress={onCancel} />
        </View>
        <View style={styles.grow}>
          <Button
            title="Add season"
            disabled={!name.trim() || !!problem}
            onPress={() => onAdd({ name: name.trim(), start, end })}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  small: {
    fontSize: fontSize.sm,
  },
  form: {
    gap: spacing.md,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  grow: {
    flex: 1,
  },
});
