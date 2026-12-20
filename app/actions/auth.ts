'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';

import {
  createSession,
  destroySession,
  isLocalDemoMode,
} from '@/lib/auth/session';
import { verifyPassword } from '@/lib/auth/password';
import { prisma } from '@/lib/prisma';

export type LoginState = { error?: string };

const loginSchema = z.object({
  username: z.string().trim().min(3).max(80),
  password: z.string().min(8).max(200),
});

const DUMMY_PASSWORD_HASH =
  '$2b$12$C6UzMDM.H6dfI/f/IKcEe.0RD6DbvA3xvIMhuJU5ALftvVmf0/Ua2';

export async function loginAction(
  _: LoginState,
  formData: FormData,
): Promise<LoginState> {
  const parsed = loginSchema.safeParse({
    username: formData.get('username'),
    password: formData.get('password'),
  });
  if (!parsed.success) return { error: 'Periksa username dan password Anda.' };
  if (isLocalDemoMode() && parsed.data.username.toLowerCase() === 'demo')
    redirect('/dashboard');

  const normalizedUsername = parsed.data.username.toLowerCase();
  const user = await prisma.user.findUnique({ where: { normalizedUsername } });
  const passwordMatches = await verifyPassword(
    parsed.data.password,
    user?.passwordHash ?? DUMMY_PASSWORD_HASH,
  );
  if (!user) return { error: 'Username atau password tidak valid.' };
  const authenticated = await prisma.$transaction(async (tx) => {
    // Password verification can overlap across requests. Count failures
    // against the locked row rather than the earlier account snapshot.
    await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${user.id} FOR UPDATE`;
    const current = await tx.user.findUnique({
      where: { id: user.id },
      select: {
        isActive: true,
        passwordHash: true,
        failedLoginCount: true,
        lockedUntil: true,
      },
    });
    if (
      !current?.isActive ||
      current.passwordHash !== user.passwordHash ||
      (current.lockedUntil && current.lockedUntil > new Date())
    )
      return false;
    if (passwordMatches) {
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null },
      });
      return true;
    }
    const failedLoginCount = current.failedLoginCount + 1;
    await tx.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount,
        lockedUntil:
          failedLoginCount >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null,
      },
    });
    return false;
  });
  if (!authenticated) {
    return { error: 'Username atau password tidak valid.' };
  }
  if (!(await createSession(user.id, user.passwordHash)))
    return { error: 'Username atau password tidak valid.' };
  redirect('/dashboard');
}

export async function logoutAction() {
  await destroySession();
  redirect('/login');
}
