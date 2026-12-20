import assert from 'node:assert/strict';
import pg from 'pg';

export async function smokeAuth({
  form,
  post,
  request,
}: {
  form: (path: string, marker: string) => Promise<FormData>;
  post: (
    path: string,
    body: FormData,
    values: Record<string, string>,
  ) => Promise<{ status: number; text: string }>;
  request: (path: string, init?: RequestInit) => Promise<Response>;
}) {
  const db = new pg.Client({
    connectionString:
      'postgresql://postgres:postgres@127.0.0.1:55432/postgres?sslmode=disable',
  });
  await db.connect();
  try {
    await db.query(
      `INSERT INTO "User" (id,username,"normalizedUsername","displayName",role,"passwordHash","updatedAt") SELECT 'smoke-login-lock','smoke-login-lock','smoke-login-lock','Synthetic login lock','VIEWER',"passwordHash",now() FROM "User" WHERE id='smoke-admin'`,
    );
    const template = await form('/login', 'username');
    const loginForm = () => {
      const result = new FormData();
      for (const [key, value] of template) result.append(key, value);
      return result;
    };
    const wrong = {
      username: 'smoke-login-lock',
      password: 'Synthetic-Wrong-Only-2026!',
    };
    const responses = await Promise.all(
      Array.from({ length: 10 }, () => post('/login', loginForm(), wrong)),
    );
    assert.ok(
      responses.every(
        (response) =>
          response.status === 200 &&
          response.text.includes('Username atau password tidak valid.'),
      ),
    );
    const account = (
      await db.query(
        `SELECT "failedLoginCount",extract(epoch from "lockedUntil" AT TIME ZONE 'UTC')*1000 AS "lockUtc" FROM "User" WHERE id='smoke-login-lock'`,
      )
    ).rows[0];
    assert.equal(account.failedLoginCount, 5);
    assert.ok(
      Number(account.lockUtc) > Date.now(),
      'The active lock must expire after the current UTC instant',
    );
    const correctWhileLocked = await post('/login', loginForm(), {
      username: wrong.username,
      password: 'Local-Smoke-Only-2026!',
    });
    assert.equal(correctWhileLocked.status, 200);
    assert.ok(
      correctWhileLocked.text.includes('Username atau password tidak valid.'),
    );
    assert.equal(
      (
        await db.query(
          `SELECT count(*)::int AS count FROM "Session" WHERE "userId"='smoke-login-lock'`,
        )
      ).rows[0].count,
      0,
    );
    console.log(
      'PASS login concurrency: ten wrong passwords produce one account lock, correct password cannot bypass the active lock, and no session is created',
    );
    await db.query(
      `INSERT INTO "User" (id,username,"normalizedUsername","displayName",role,"passwordHash","updatedAt") SELECT 'smoke-password-change','smoke-password-change','smoke-password-change','Synthetic password rotation','VIEWER',"passwordHash",now() FROM "User" WHERE id='smoke-admin'`,
    );
    const rotating = 'smoke-password-change';
    const originalPassword = 'Local-Smoke-Only-2026!';
    const replacementPassword = 'Local-Rotated-Only-2026!';
    assert.equal(
      (
        await post('/login', loginForm(), {
          username: rotating,
          password: originalPassword,
        })
      ).status,
      303,
    );
    assert.equal((await request('/dashboard')).status, 200);
    const changeForm = await form('/settings', 'currentPassword');
    const changed = await post('/settings', changeForm, {
      currentPassword: originalPassword,
      password: replacementPassword,
      confirmation: replacementPassword,
    });
    assert.ok([200, 303, 307].includes(changed.status), `Password change returned ${changed.status}`);
    const sessionCount = async () =>
      Number(
        (
          await db.query(
            `SELECT count(*) AS count FROM "Session" WHERE "userId"=$1`,
            [rotating],
          )
        ).rows[0].count,
      );
    assert.equal(await sessionCount(), 0);
    assert.equal(
      (await request('/dashboard')).status,
      307,
      'The old browser session must end after password rotation',
    );
    const oldLogin = await post('/login', loginForm(), {
      username: rotating,
      password: originalPassword,
    });
    assert.ok(oldLogin.text.includes('Username atau password tidak valid.'));
    assert.equal(await sessionCount(), 0);
    assert.equal(
      (
        await post('/login', loginForm(), {
          username: rotating,
          password: replacementPassword,
        })
      ).status,
      303,
    );
    assert.equal(await sessionCount(), 1);
    assert.equal((await request('/dashboard')).status, 200);
    console.log(
      'PASS password rotation ends old sessions, rejects the old credential and accepts one session with the new credential',
    );
  } finally {
    await db.end();
  }
}
