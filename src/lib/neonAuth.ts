import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

export const NEON_AUTH_URL = (import.meta.env.VITE_NEON_AUTH_URL as string | undefined)?.trim() || '';

export const authClient = NEON_AUTH_URL
  ? createAuthClient(NEON_AUTH_URL, {
      adapter: BetterAuthReactAdapter(),
    })
  : null;

export interface NeonSessionUser {
  id: string;
  email: string;
  name?: string;
}

export async function getNeonAccessToken(): Promise<string | null> {
  if (!authClient) return null;
  try {
    const res = await authClient.token();
    const token = (res as { data?: { token?: string } })?.data?.token;
    return token ?? null;
  } catch {
    return null;
  }
}

export async function getNeonCurrentUser(): Promise<NeonSessionUser | null> {
  if (!authClient) return null;
  try {
    const res = await authClient.getSession();
    const user = (res as { data?: { user?: NeonSessionUser } })?.data?.user;
    return user ?? null;
  } catch {
    return null;
  }
}
