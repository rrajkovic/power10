import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Card } from '@/components/settings/parts';
import { TextField } from '@/components/TextField';
import { ErrorText, Muted } from '@/components/Typography';
import { fontSize, spacing } from '@/constants/theme';
import { callFunction } from '@/lib/functions';
import { supabase } from '@/lib/supabase';

// Deleting your account for good. "delete" has to be typed in, so it can't
// happen by accident.
export function DeleteAccount() {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState('');

  const remove = useMutation({
    mutationFn: () =>
      callFunction('delete-account', { confirm: 'delete' }, 'Couldn’t delete your account. Try again.'),
    onSuccess: async () => {
      // The account is already gone; this only clears it from this device.
      await supabase.auth.signOut({ scope: 'local' });
      queryClient.clear();
    },
  });

  if (!confirming) {
    return (
      <Card title="Delete account">
        <Button title="Delete my account…" variant="secondary" onPress={() => setConfirming(true)} />
      </Card>
    );
  }

  return (
    <Card title="Delete account">
      <Muted style={styles.small}>
        This deletes your account and everything you’ve added: your workouts (they leave your teams’
        totals too), photos, comments and reactions. A team with nobody else on it is deleted. It
        can’t be undone.
      </Muted>
      <TextField
        label="Type “delete” to confirm"
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="none"
        autoCorrect={false}
      />
      {remove.isError ? <ErrorText>{remove.error.message}</ErrorText> : null}
      <View style={styles.buttons}>
        <View style={styles.button}>
          <Button
            title="Keep it"
            variant="secondary"
            disabled={remove.isPending}
            onPress={() => {
              setConfirming(false);
              setTyped('');
              remove.reset();
            }}
          />
        </View>
        <View style={styles.button}>
          <Button
            title="Delete forever"
            disabled={typed.trim().toLowerCase() !== 'delete'}
            loading={remove.isPending}
            onPress={() => remove.mutate()}
          />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  small: {
    fontSize: fontSize.sm,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  button: {
    flex: 1,
  },
});
