import { router, useLocalSearchParams } from 'expo-router';
import { JoinTeamForm } from '@/components/onboarding/JoinTeamForm';

const home = () => router.dismissTo('/');

// Another team, when you're already on one. Opened from Profile, or by an
// invite link.
export default function JoinAnotherTeam() {
  const { invite } = useLocalSearchParams<{ invite?: string }>();
  return (
    <JoinTeamForm
      invite={invite}
      onDone={home}
      onBack={() => (router.canGoBack() ? router.back() : home())}
    />
  );
}
