import { router, useLocalSearchParams } from 'expo-router';
import { JoinTeamForm } from '@/components/onboarding/JoinTeamForm';

export default function JoinTeam() {
  const { invite } = useLocalSearchParams<{ invite?: string }>();
  return (
    <JoinTeamForm
      invite={invite}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
    />
  );
}
