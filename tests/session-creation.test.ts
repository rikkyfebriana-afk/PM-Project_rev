import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { loadServerModule } from './server-module-harness.ts';

function sessionHarness(
  afterCommit?: (
    index: number,
    account: {
      passwordHash: string;
      isActive: boolean;
      lockedUntil: Date | null;
    },
    sessions: unknown[],
  ) => void,
) {
  const account = {
    id: 'fixture-account',
    passwordHash: 'synthetic-original-credential',
    isActive: true,
    failedLoginCount: 0,
    lockedUntil: null as Date | null,
  };
  const sessions: { tokenHash: string; userId: string; expiresAt: Date }[] = [];
  const events: string[] = [];
  let commits = 0;
  let cookie: { name: string; value: string } | null = null;
  const user = {
    findUnique: async () => ({ ...account }),
    update: async ({ data }: { data: Partial<typeof account> }) =>
      Object.assign(account, data),
  };
  const session = {
    create: async ({ data }: { data: (typeof sessions)[number] }) => {
      events.push('session-created');
      sessions.push(data);
      return data;
    },
    findUnique: async ({ where }: { where: { tokenHash: string } }) => {
      const found = sessions.find((row) => row.tokenHash === where.tokenHash);
      return found ? { ...found, user: { ...account } } : null;
    },
  };
  const tx = {
    user,
    session,
    $queryRaw: async (sql: TemplateStringsArray) => {
      assert.match(sql.join(''), /User.*FOR UPDATE/);
      return [{ id: account.id }];
    },
  };
  const prisma = {
    user,
    session,
    async $transaction<T>(run: (db: typeof tx) => Promise<T>) {
      const value = await run(tx);
      commits++;
      events.push(`commit-${commits}`);
      afterCommit?.(commits, account, sessions);
      return value;
    },
  };
  const api = loadServerModule<typeof import('../lib/auth/session.ts')>(
    new URL('../lib/auth/session.ts', import.meta.url),
    {
      'server-only': {},
      'node:crypto': { createHash, randomBytes },
      'next/headers': {
        headers: async () => new Headers(),
        cookies: async () => ({
          set: (name: string, value: string) => {
            cookie = { name, value };
            events.push('cookie-set');
          },
          get: (name: string) =>
            cookie?.name === name ? { value: cookie.value } : undefined,
        }),
      },
      '@/lib/prisma': { prisma },
    },
  );
  const action = loadServerModule<typeof import('../app/actions/auth.ts')>(
    new URL('../app/actions/auth.ts', import.meta.url),
    {
      'next/navigation': {
        redirect(path: string) {
          throw new Error(`TEST_REDIRECT:${path}`);
        },
      },
      zod: { z },
      '@/lib/auth/session': api,
      '@/lib/auth/password': { verifyPassword: async () => true },
      '@/lib/prisma': { prisma },
    },
  );
  return {
    account,
    sessions,
    events,
    api,
    async login() {
      const form = new FormData();
      form.set('username', 'fixture-account');
      form.set('password', 'synthetic-password');
      try {
        return await action.loginAction({}, form);
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === 'TEST_REDIRECT:/dashboard'
        )
          return { redirected: true };
        throw error;
      }
    },
  };
}

test('session creation rechecks account changes after the login verification transaction', async () => {
  for (const change of ['credential', 'disabled', 'locked']) {
    const h = sessionHarness((index, account) => {
      if (index !== 1) return;
      if (change === 'credential')
        account.passwordHash = 'synthetic-updated-credential';
      if (change === 'disabled') account.isActive = false;
      if (change === 'locked')
        account.lockedUntil = new Date(Date.now() + 60000);
    });
    const result = await h.login();
    assert.ok('error' in result, change);
    assert.equal(result.error, 'Username atau password tidak valid.', change);
    assert.equal(h.sessions.length, 0, change);
    assert.ok(!h.events.includes('cookie-set'), change);
  }
});

test('an unchanged verified account receives one session and a cookie only after its commit', async () => {
  const h = sessionHarness();
  assert.equal(await h.api.createSession(h.account.id, ''), false);
  assert.equal(h.sessions.length, 0);
  assert.deepEqual(await h.login(), { redirected: true });
  assert.equal(h.sessions.length, 1);
  assert.ok(h.events.indexOf('session-created') < h.events.indexOf('commit-2'));
  assert.ok(h.events.indexOf('commit-2') < h.events.indexOf('cookie-set'));
  assert.equal((await h.api.getCurrentUser())?.id, h.account.id);
});

test('a password update after session commit can still revoke it before the next page request', async () => {
  const h = sessionHarness((index, account, sessions) => {
    if (index !== 2) return;
    account.passwordHash = 'synthetic-updated-credential';
    sessions.length = 0;
  });
  assert.deepEqual(await h.login(), { redirected: true });
  assert.equal(h.sessions.length, 0);
  assert.equal(await h.api.getCurrentUser(), null);
});
