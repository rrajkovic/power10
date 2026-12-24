import { supabase } from './supabase';

// Calls one of our server functions (supabase/functions) and turns a failure
// into the function's own message, which is written for people to read.
export async function callFunction(name: string, body: Record<string, unknown>, fallback: string) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (!error) return data;
  const reply = await (error as { context?: Response }).context?.json?.().catch(() => null);
  throw new Error(typeof reply?.error === 'string' ? reply.error : fallback);
}
