import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { callFunction } from './functions';
import { useSession } from './session';
import { supabase } from './supabase';
import { useTeams } from './teams';

// The emails on your account. The main one is for signing in; a second one
// (often a school email) proves you belong to a team that asks for it.

const emailsKey = ['my_emails'] as const;

export function useMyEmails() {
  const { session } = useSession();
  const userId = session?.user.id;
  return useQuery({
    queryKey: [...emailsKey, userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_emails')
        .select('id, email, kind, verified_at')
        .eq('user_id', userId!);
      if (error) throw error;
      const verified = data.filter((row) => row.verified_at !== null);
      return {
        primary: verified.find((row) => row.kind === 'primary') ?? null,
        secondary: verified.find((row) => row.kind === 'secondary') ?? null,
      };
    },
  });
}

// Teams you're on but can't open, because you don't have the email they ask for.
export function useLockedTeams() {
  const { session } = useSession();
  return useQuery({
    queryKey: [...emailsKey, 'locked_teams', session?.user.id],
    enabled: !!session,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('my_locked_teams');
      if (error) throw error;
      return data;
    },
  });
}

// 'second': add an email next to the main one. 'main': sign in with a
// different email from now on (which can be the second one: they swap).
export type EmailPurpose = 'second' | 'main';

// Step 1: send a code to the address.
export function useSendEmailCode() {
  return useMutation({
    mutationFn: async ({ email, purpose }: { email: string; purpose: EmailPurpose }) => {
      if (purpose === 'second') {
        await callFunction('school-email', { action: 'send', email }, 'Couldn’t send the code. Try again.');
        return;
      }
      const { error } = await supabase.auth.updateUser({ email });
      if (error) {
        throw new Error(
          error.code === 'email_exists' ? 'This email is already used by another account.' : `${error.message}.`,
        );
      }
    },
  });
}

// Step 2: type it in.
export function useConfirmEmailCode() {
  const afterChange = useAfterEmailChange();
  return useMutation({
    mutationFn: async ({ email, code, purpose }: { email: string; code: string; purpose: EmailPurpose }) => {
      if (purpose === 'second') {
        await callFunction('school-email', { action: 'confirm', code }, 'Something went wrong. Try again.');
        return;
      }
      const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email_change' });
      if (error) throw new Error('That code is wrong or has expired, or the email is already in use.');
    },
    onSuccess: afterChange,
  });
}

export function useRemoveSecondEmail() {
  const afterChange = useAfterEmailChange();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('user_emails').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: afterChange,
  });
}

// An email can open (or close) a team to you, so reload those too.
function useAfterEmailChange() {
  const queryClient = useQueryClient();
  const { refresh } = useTeams();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: emailsKey }),
      queryClient.invalidateQueries({ queryKey: ['members'] }),
      refresh(),
    ]);
}

export function matchesDomains(email: string, domains: string[]): boolean {
  const domain = email.toLowerCase().split('@')[1] ?? '';
  return domains.some((d) => domain === d.toLowerCase() || domain.endsWith(`.${d.toLowerCase()}`));
}
