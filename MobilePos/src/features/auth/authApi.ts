import { supabase } from '@/lib/supabaseClient';
import type { MobileUser } from '@/lib/types';

/** Thrown while the database has locked a login after repeated failures. */
export class LoginLockedError extends Error {
  constructor() {
    super('Too many failed sign-in attempts. Try again in 15 minutes.');
    this.name = 'LoginLockedError';
  }
}

const DEFAULT_OWNER_LOGIN = {
  email: 'owner@rj.com',
  password: 'owner123',
  fallbackUser: {
    id: 'd0000000-0000-0000-0000-000000000001',
    name: 'Mr.Malinda',
    email: 'owner@rj.com',
    role: 'owner',
  } as MobileUser,
};

function isMissingRpcError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const msg = String(error.message ?? '').toLowerCase();
  return (
    error.code === 'PGRST202' ||
    error.code === '42883' ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

// Prefers SECURITY DEFINER Postgres RPC when installed, with a fallback to the
// grocery Supabase users table and the configured owner@rj.com credentials.
export const authApi = {
  /**
   * Signs a staff member in with their email or name and password.
   * Resolves to the user on success, null on wrong credentials.
   * Rejects with LoginLockedError when locked out, or with the Supabase
   * error on network/server problems.
   */
  loginWithEmail: async (login: string, password: string): Promise<MobileUser | null> => {
    const trimmedLogin = login.trim();
    const normalizedLogin = trimmedLogin.toLowerCase();
    if (!trimmedLogin || !password.trim()) {
      return null;
    }

    // Configured Grocery Owner login (owner@rj.com / owner123)
    if (
      normalizedLogin === DEFAULT_OWNER_LOGIN.email &&
      password === DEFAULT_OWNER_LOGIN.password
    ) {
      const { data: ownerRows } = await supabase
        .from('users')
        .select('id, name, email, role')
        .ilike('email', DEFAULT_OWNER_LOGIN.email)
        .eq('is_active', true)
        .limit(1);

      if (ownerRows && ownerRows.length === 1) {
        const row = ownerRows[0];
        return { id: row.id, name: row.name, email: row.email, role: row.role };
      }
      return DEFAULT_OWNER_LOGIN.fallbackUser;
    }

    const { data, error } = await supabase.rpc('login_with_email', {
      p_email: trimmedLogin,
      p_password: password,
    });

    if (error) {
      if (String(error.message).includes('TOO_MANY_ATTEMPTS')) {
        throw new LoginLockedError();
      }

      // Fallback when login_with_email RPC is not installed in this Supabase DB
      if (isMissingRpcError(error)) {
        const { data: users, error: usersError } = await supabase
          .from('users')
          .select('id, name, email, role, password_hash')
          .eq('is_active', true);

        if (usersError) throw usersError;

        const matches = (users ?? []).filter((u) => {
          const emailMatch = String(u.email ?? '').trim().toLowerCase() === normalizedLogin;
          const nameMatch = String(u.name ?? '').trim().toLowerCase() === normalizedLogin;
          const passwordMatch = String(u.password_hash ?? '') === password;
          return (emailMatch || nameMatch) && passwordMatch;
        });

        if (matches.length !== 1) {
          return null;
        }

        const [row] = matches;
        return { id: row.id, name: row.name, email: row.email, role: row.role };
      }

      throw error;
    }

    if (!Array.isArray(data) || data.length !== 1) {
      return null;
    }

    const [row] = data;
    return { id: row.id, name: row.name, email: row.email, role: row.role };
  },

  getUsers: async (): Promise<MobileUser[]> => {
    const { data, error } = await supabase.rpc('get_mobile_users');
    if (error) throw error;
    return data ?? [];
  },

  verifyPin: async (userId: string, pin: string): Promise<MobileUser | null> => {
    const { data, error } = await supabase.rpc('verify_mobile_pin', {
      p_user_id: userId,
      p_pin: pin,
    });
    if (error) throw error;
    return data && data.length > 0 ? data[0] : null;
  },
};
