import { router } from 'expo-router';
import { CreateTeamForm } from '@/components/onboarding/CreateTeamForm';

const home = () => router.dismissTo('/');

// Another team, when you're already on one. Opened from Profile.
export default function CreateAnotherTeam() {
  return <CreateTeamForm onDone={home} onBack={() => (router.canGoBack() ? router.back() : home())} />;
}
