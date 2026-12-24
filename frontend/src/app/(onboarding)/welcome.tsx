import { router } from 'expo-router';
import { Button, TextButton } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Muted, Title } from '@/components/Typography';
import { useLockedTeams } from '@/lib/emails';
import { useSession } from '@/lib/session';
import { signOut } from '@/lib/push';

export default function Welcome() {
  const { session } = useSession();
  const locked = useLockedTeams();
  const firstName = session?.user.user_metadata?.name?.split(' ')[0];

  return (
    <Screen centered>
      <Title>{firstName ? `Welcome, ${firstName}` : 'Welcome'}</Title>
      <Muted>
        Teams track their training together. Ask your coach or captain for a team code, or
        create a new team.
      </Muted>

      {locked.data?.map((team) => (
        <Muted key={team.team_id}>
          You’re on {team.team_name}, but it needs a school email ending in{' '}
          {team.allowed_domains.join(' or ')}. Add one to get back in.
        </Muted>
      ))}
      {locked.data?.length ? (
        <Button title="Add a school email" onPress={() => router.push('/emails')} />
      ) : null}

      <Button title="Join a team" onPress={() => router.push('/join-team')} />
      <Button title="Create a team" variant="secondary" onPress={() => router.push('/create-team')} />

      <TextButton title="Sign out" onPress={signOut} />
    </Screen>
  );
}
