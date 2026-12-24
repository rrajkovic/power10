import { router } from 'expo-router';
import { CreateTeamForm } from '@/components/onboarding/CreateTeamForm';

export default function CreateTeam() {
  return <CreateTeamForm onBack={() => router.back()} />;
}
