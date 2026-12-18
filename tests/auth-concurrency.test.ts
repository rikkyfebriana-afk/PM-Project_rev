import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { loadServerModule } from './server-module-harness.ts';

type Account = {
  id: string;
  isActive: boolean;
  passwordHash: string;
  failedLoginCount: number;
  lockedUntil: Date | null;
};

function loginHarness(
  attempts: number,
  initial: Partial<Account> = {},
  verified?: (account: Account) => boolean,
) {
  const account: Account = {
    id: 'test-login-user',
    isActive: true,
    passwordHash: 'synthetic-test-hash',
    failedLoginCount: 0,
    lockedUntil: null,
    ...initial,
  };
  let verifications = 0;
  let startVerifications!: () => void;
  const verificationBarrier = new Promise<void>((resolve) => {
    startVerifications = resolve;
  });
  let lockQueue = Promise.resolve();
  const user = {
    findUnique: async () => ({ ...account }),
    update: async ({ data }: { data: Partial<Account> }) =>
      Object.assign(account, data),
  };
  const prisma = {
    user,
    async $transaction<T>(
      callback: (tx: {
        user: typeof user;
        $queryRaw: (
          sql: TemplateStringsArray,
          ...values: unknown[]
        ) => Promise<unknown[]>;
      }) => Promise<T>,
    ) {
      let releaseLock: (() => void) | undefined;
      const tx = {
        user,
        async $queryRaw(sql: TemplateStringsArray) {
          assert.match(sql.join(''), /FOR UPDATE/);
          const previous = lockQueue;
          lockQueue = new Promise<void>((resolve) => {
            releaseLock = resolve;
          });
          await previous;
          return [{ id: account.id }];
        },
      };
      try {
        return await callback(tx);
      } finally {
        releaseLock?.();
      }
    },
  };
  const action = loadServerModule<typeof import('../app/actions/auth.ts')>(
    new URL('../app/actions/auth.ts', import.meta.url),
    {
      zod: { z },
      'next/navigation': {
        redirect: () => assert.fail('Wrong password logged in'),
      },
      '@/lib/auth/session': {
        isLocalDemoMode: () => false,
        createSession: () => assert.fail('Wrong password created a session'),
      },
      '@/lib/auth/password': {
        async verifyPassword() {
          verifications++;
          if (verifications === attempts) startVerifications();
          await verificationBarrier;
          return verified?.(account) ?? false;
        },
      },
      '@/lib/prisma': { prisma },
    },
  );
  const form = new FormData();
  form.set('username', 'test-login-user');
  form.set('password', 'synthetic-wrong-password');
  return { account, attempt: () => action.loginAction({}, form) };
}

test('concurrent failed logins reach the five-attempt lock without lost increments', async () => {
  const { account, attempt } = loginHarness(20);
  const results = await Promise.all(Array.from({ length: 20 }, attempt));
  assert.ok(
    results.every(
      (result) => result.error === 'Username atau password tidak valid.',
    ),
  );
  assert.equal(account.failedLoginCount, 5);
  assert.ok(account.lockedUntil && account.lockedUntil > new Date());
});

test('failed requests cannot reset or extend an existing account lock', async () => {
  const lockedUntil = new Date(Date.now() + 10 * 60 * 1000);
  const { account, attempt } = loginHarness(4, {
    failedLoginCount: 5,
    lockedUntil,
  });
  await Promise.all(Array.from({ length: 4 }, attempt));
  assert.equal(account.failedLoginCount, 5);
  assert.equal(account.lockedUntil, lockedUntil);
});

test('a correct password verified before a concurrent account lock cannot clear that lock', async () => {
  const lockedUntil = new Date(Date.now() + 15 * 60 * 1000);
  const { account, attempt } = loginHarness(1, {}, (current) => {
    current.failedLoginCount = 5;
    current.lockedUntil = lockedUntil;
    return true;
  });
  assert.equal((await attempt()).error, 'Username atau password tidak valid.');
  assert.equal(account.failedLoginCount, 5);
  assert.equal(account.lockedUntil, lockedUntil);
});

test('a credential changed while verification is in flight cannot create a session from the old hash', async () => {
  const { account, attempt } = loginHarness(1, {}, (current) => {
    current.passwordHash = 'new-hash';
    return true;
  });
  assert.equal((await attempt()).error, 'Username atau password tidak valid.');
  assert.equal(account.failedLoginCount, 0);
});
