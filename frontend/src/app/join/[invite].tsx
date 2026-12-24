import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { Screen } from '@/components/Screen';
import { rememberInvite } from '@/lib/deviceMemory';

// Where invite links lead: power10://join/<code>. It only remembers the
// invite, because you may have to sign up first; RootNavigator takes you on
// from here.
export default function InviteLink() {
  const { invite } = useLocalSearchParams<{ invite: string }>();
  useState(() => {
    if (invite) rememberInvite(invite);
  });
  return (
    <Screen centered>
      <ActivityIndicator size="large" />
    </Screen>
  );
}
