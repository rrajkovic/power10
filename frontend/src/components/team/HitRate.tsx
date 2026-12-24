import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Label, Muted } from '@/components/Typography';
import { fontSize, fontWeight, radius, spacing, type Palette } from '@/constants/theme';
import { withAlpha } from '@/lib/color';
import { todayInTimeZone } from '@/lib/logging';
import { monthOfPeriod, periodLabel, useHitRate, type HitRatePeriod } from '@/lib/progress';
import type { MyTeam } from '@/lib/teams';
import { useThemedStyles } from '@/lib/theme';

const CHART_HEIGHT = 96;

const share = (period: HitRatePeriod) =>
  period.athletes ? period.on_target / period.athletes : 0;
const percent = (value: number) => `${Math.round(value * 100)}%`;

// Team tab: the share of athletes on target, one bar per target period of the
// season. Tap a bar to read it. The current period isn't over, so it's marked
// "so far" and left out of the season average.
export function HitRate({ team, accent }: { team: MyTeam; accent: string }) {
  const styles = useThemedStyles(makeStyles);
  const hitRate = useHitRate(team.id);
  const scroller = useRef<ScrollView>(null);
  // null = the latest period; otherwise the start of the period tapped.
  const [selectedStart, setSelectedStart] = useState<string | null>(null);

  if (hitRate.isError) {
    return (
      <View style={styles.card}>
        <Label>Season hit rate</Label>
        <Muted style={styles.small}>Couldn’t load the hit rate. Pull down to try again.</Muted>
      </View>
    );
  }

  // Periods before anyone had joined have nothing to show.
  const periods = (hitRate.data ?? []).filter((period) => period.athletes > 0);
  if (periods.length === 0) return null;

  const today = todayInTimeZone(team.timeZone);
  const isOver = (period: HitRatePeriod) => period.period_end < today;
  const selected =
    periods.find((period) => period.period_start === selectedStart) ?? periods[periods.length - 1];

  const finished = periods.filter(isOver);
  const possible = finished.reduce((sum, period) => sum + period.athletes, 0);
  const hits = finished.reduce((sum, period) => sum + period.on_target, 0);

  return (
    <View style={styles.card}>
      <Label>Season hit rate</Label>
      <View>
        <Text style={styles.big}>
          {percent(share(selected))}
          <Text style={styles.of}>
            {' '}
            {selected.on_target} / {selected.athletes} athletes
          </Text>
        </Text>
        <Muted style={styles.small}>
          {periodLabel(team.targetPeriod, selected.period_start, selected.period_end)}
          {isOver(selected) ? '' : ' · so far'}
        </Muted>
      </View>

      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        // A long season doesn't fit: start at the latest period.
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={styles.chart}
      >
        {periods.map((period, index) => {
          const isSelected = period === selected;
          const month = monthOfPeriod(period.period_start);
          const newMonth = index === 0 || month !== monthOfPeriod(periods[index - 1].period_start);
          return (
            <Pressable
              key={period.period_start}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${periodLabel(team.targetPeriod, period.period_start, period.period_end)}: ${percent(share(period))} on target, ${period.on_target} of ${period.athletes} athletes${isOver(period) ? '' : ', so far'}`}
              onPress={() => setSelectedStart(period.period_start)}
              style={styles.column}
            >
              {/* The outline also marks a selected 0% bar, which has no fill. */}
              <View style={[styles.track, isSelected && { borderColor: accent }]}>
                <View
                  style={[
                    styles.bar,
                    {
                      height: `${share(period) * 100}%`,
                      backgroundColor: isSelected ? accent : withAlpha(accent, 0.45),
                    },
                  ]}
                />
              </View>
              <Text style={styles.month} numberOfLines={1}>
                {newMonth ? month : ' '}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {possible > 0 ? (
        <Muted style={styles.small}>Season average: {percent(hits / possible)}</Muted>
      ) : null}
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
    big: {
      fontSize: fontSize.xl,
      fontWeight: fontWeight.bold,
      color: colors.text,
    },
    of: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.regular,
      color: colors.textMuted,
    },
    small: {
      fontSize: fontSize.sm,
    },
    chart: {
      flexGrow: 1,
    },
    // The whole column is tappable, not just the bar.
    column: {
      width: 28,
      alignItems: 'center',
      gap: spacing.xs,
    },
    track: {
      width: 16,
      height: CHART_HEIGHT,
      justifyContent: 'flex-end',
      borderRadius: 4,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.track,
      backgroundColor: colors.track,
    },
    bar: {
      width: '100%',
      borderTopLeftRadius: 4,
      borderTopRightRadius: 4,
    },
    month: {
      fontSize: fontSize.xs,
      color: colors.textMuted,
    },
  });
