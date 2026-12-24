import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Button, TextButton } from '@/components/Button';
import { CodeInput } from '@/components/CodeInput';
import { Card } from '@/components/settings/parts';
import { TextField } from '@/components/TextField';
import { ErrorText, Muted } from '@/components/Typography';
import { fontSize, fontWeight, spacing, type Palette } from '@/constants/theme';
import {
  matchesDomains,
  useConfirmEmailCode,
  useMyEmails,
  useRemoveSecondEmail,
  useSendEmailCode,
  type EmailPurpose,
} from '@/lib/emails';
import { useTeams } from '@/lib/teams';
import { useThemedStyles } from '@/lib/theme';

// The emails on your account: see them, add a second one, change the main one.
export function EmailsCard() {
  const styles = useThemedStyles(makeStyles);
  const emails = useMyEmails();
  const { teams } = useTeams();
  const remove = useRemoveSecondEmail();
  // What's being added or changed. `email` is filled in when swapping.
  const [adding, setAdding] = useState<{ purpose: EmailPurpose; email: string } | null>(null);
  const [confirmingRemove, setConfirmingRemove] = useState(false);

  const primary = emails.data?.primary;
  const secondary = emails.data?.secondary;
  // Teams that would stop accepting you without the second email.
  const needsSecondary = teams.filter(
    (team) =>
      team.requiresEmailDomain &&
      secondary &&
      matchesDomains(secondary.email, team.allowedDomains) &&
      !(primary && matchesDomains(primary.email, team.allowedDomains)),
  );
  // Schools switch emails off after you graduate.
  const primaryIsSchool =
    !!primary &&
    (primary.email.endsWith('.edu') ||
      teams.some((team) => matchesDomains(primary.email, team.allowedDomains)));

  if (adding) {
    return (
      <Card title={adding.purpose === 'main' ? 'Change your main email' : 'Add an email'}>
        <VerifyEmail purpose={adding.purpose} startEmail={adding.email} onClose={() => setAdding(null)} />
      </Card>
    );
  }

  return (
    <Card title="Emails">
      {emails.isError ? <ErrorText>Couldn’t load your emails.</ErrorText> : null}
      <View style={styles.email}>
        <Text selectable style={styles.value}>
          {primary?.email ?? ' '}
        </Text>
        <Muted style={styles.small}>Main email. You sign in with this one.</Muted>
      </View>
      {secondary ? (
        <View style={styles.email}>
          <Text selectable style={styles.value}>
            {secondary.email}
          </Text>
          <Muted style={styles.small}>Second email. Used to join teams that ask for it.</Muted>
          {remove.isError ? <ErrorText>Couldn’t remove it: {remove.error.message}.</ErrorText> : null}
          {confirmingRemove ? (
            <>
              <Muted style={styles.small}>
                Remove this email?
                {needsSecondary.length
                  ? ` ${needsSecondary.map((team) => team.name).join(' and ')} needs it: you’d have 2 weeks to add another one.`
                  : ''}
              </Muted>
              <View style={styles.links}>
                <TextButton title="Keep" onPress={() => setConfirmingRemove(false)} />
                <TextButton
                  title="Remove"
                  disabled={remove.isPending}
                  onPress={() => remove.mutate(secondary.id, { onSuccess: () => setConfirmingRemove(false) })}
                />
              </View>
            </>
          ) : (
            <View style={styles.links}>
              <TextButton
                title="Make it the main one"
                onPress={() => setAdding({ purpose: 'main', email: secondary.email })}
              />
              <TextButton title="Remove" onPress={() => setConfirmingRemove(true)} />
            </View>
          )}
        </View>
      ) : null}

      {emails.data && !secondary ? (
        <>
          <Muted style={styles.small}>
            {primaryIsSchool
              ? 'Your main email looks like a school one. Add a personal email too, so you can still get in if the school ever turns it off.'
              : 'Add a school email if your team asks for one.'}
          </Muted>
          <Button
            title="Add another email"
            variant="secondary"
            onPress={() => setAdding({ purpose: 'second', email: '' })}
          />
        </>
      ) : null}
      <TextButton title="Change main email" onPress={() => setAdding({ purpose: 'main', email: '' })} />
    </Card>
  );
}

// Type an address, get a code there, type the code.
function VerifyEmail({
  purpose,
  startEmail,
  onClose,
}: {
  purpose: EmailPurpose;
  startEmail: string;
  onClose: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const [email, setEmail] = useState(startEmail);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [shakeKey, setShakeKey] = useState(0);
  const send = useSendEmailCode();
  const confirm = useConfirmEmailCode();

  const clean = email.trim().toLowerCase();
  const looksRight = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean);

  if (!sentTo) {
    return (
      <>
        <Muted style={styles.small}>
          {startEmail
            ? 'We’ll send a code there to make sure you can still open it. Your current main email becomes your second one. Your password stays the same.'
            : purpose === 'main'
              ? 'We’ll send a code to the new address. After that you sign in with it. Your password stays the same.'
              : 'We’ll send a code there to confirm it’s yours.'}
        </Muted>
        <TextField
          label="Email"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          editable={!startEmail}
        />
        {send.isError ? <ErrorText>{send.error.message}</ErrorText> : null}
        <View style={styles.buttons}>
          <View style={styles.grow}>
            <Button title="Cancel" variant="secondary" disabled={send.isPending} onPress={onClose} />
          </View>
          <View style={styles.grow}>
            <Button
              title="Send code"
              disabled={!looksRight}
              loading={send.isPending}
              onPress={() => send.mutate({ email: clean, purpose }, { onSuccess: () => setSentTo(clean) })}
            />
          </View>
        </View>
      </>
    );
  }

  return (
    <>
      <Muted style={styles.small}>Enter the 6-digit code we sent to {sentTo}.</Muted>
      <CodeInput
        value={code}
        onChange={(value) => {
          setCode(value);
          if (confirm.isError) confirm.reset();
        }}
        onComplete={(value) =>
          confirm.mutate(
            { email: sentTo, code: value, purpose },
            {
              onSuccess: onClose,
              onError: () => {
                setCode('');
                setShakeKey((key) => key + 1);
              },
            },
          )
        }
        error={confirm.isError}
        shakeKey={shakeKey}
        disabled={confirm.isPending}
      />
      {confirm.isError ? <ErrorText>{confirm.error.message}</ErrorText> : null}
      <View style={styles.links}>
        <TextButton title="Cancel" disabled={confirm.isPending} onPress={onClose} />
        <TextButton
          title="Send again"
          disabled={confirm.isPending}
          onPress={() => {
            setSentTo(null);
            setCode('');
            confirm.reset();
          }}
        />
      </View>
    </>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    email: {
      gap: spacing.xs,
    },
    value: {
      fontSize: fontSize.md,
      fontWeight: fontWeight.semibold,
      color: colors.text,
    },
    small: {
      fontSize: fontSize.sm,
    },
    links: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xl,
    },
    buttons: {
      flexDirection: 'row',
      gap: spacing.md,
    },
    grow: {
      flex: 1,
    },
  });
