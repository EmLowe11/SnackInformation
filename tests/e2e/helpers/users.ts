// The seeded test users of the Supabase mock (owner = super_admin with TOTP, user = plain user).
//
// Source order: environment variables, then a `SEED_USERS` export of tests/mocks/supabase-mock.mjs
// (Nora is asked to add it), then the placeholders below.
// ASSUMPTION (Quinn, Wave 1): emails come from docs/10 §1; the passwords and the TOTP secret below
// are placeholders that Nora's mock must match or export. No real credential exists anywhere.

export type SeededUser = { email: string; password: string; totpSecret?: string };
export type SeededUsers = { owner: SeededUser & { totpSecret: string }; user: SeededUser };

const PLACEHOLDERS: SeededUsers = {
  owner: {
    email: 'owner@example.test',
    password: 'test-password-owner-12345',
    totpSecret: 'JBSWY3DPEHPK3PXP', // placeholder base32, not a secret
  },
  user: { email: 'user@example.test', password: 'test-password-user-12345' },
};

let cached: Promise<SeededUsers> | undefined;

export function seededUsers(): Promise<SeededUsers> {
  cached ??= load();
  return cached;
}

async function load(): Promise<SeededUsers> {
  let fromMock: Partial<SeededUsers> | undefined;
  try {
    const specifier = '../../mocks/supabase-mock.mjs'; // a variable, so tsc doesn't need the file
    const mod = (await import(specifier)) as { SEED_USERS?: Partial<SeededUsers> };
    fromMock = mod.SEED_USERS;
  } catch {
    // The mock is optional here: the harness self-test runs without it.
  }
  const env = process.env;
  return {
    owner: {
      email: env.E2E_OWNER_EMAIL ?? fromMock?.owner?.email ?? PLACEHOLDERS.owner.email,
      password: env.E2E_OWNER_PASSWORD ?? fromMock?.owner?.password ?? PLACEHOLDERS.owner.password,
      totpSecret: env.E2E_OWNER_TOTP_SECRET ?? fromMock?.owner?.totpSecret ?? PLACEHOLDERS.owner.totpSecret,
    },
    user: {
      email: env.E2E_USER_EMAIL ?? fromMock?.user?.email ?? PLACEHOLDERS.user.email,
      password: env.E2E_USER_PASSWORD ?? fromMock?.user?.password ?? PLACEHOLDERS.user.password,
    },
  };
}
