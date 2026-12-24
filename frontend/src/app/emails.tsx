import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { EmailsCard } from '@/components/account/EmailsCard';
import { TextButton } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Muted, Title } from '@/components/Typography';
import { spacing } from '@/constants/theme';
import { useLockedTeams } from '@/lib/emails';

// Your emails, on their own screen: for people who need one to get into a team.
export default function Emails() {
  const locked = useLockedTeams();
  return (
    <Screen>
      <View style={styles.header}>
        <Title style={styles.title}>Your emails</Title>
        <TextButton title="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
      {locked.data?.map((team) => (
        <Muted key={team.team_id}>
          {team.team_name} needs an email ending in {team.allowed_domains.join(' or ')}.
        </Muted>
      ))}
      <EmailsCard />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  title: {
    marginBottom: 0,
  },
});
