import { describe, expect, it, vi } from 'vitest';

type Named = Record<string, new (...args: never[]) => Error>;

/** The production build can put its own copy of a package in each server bundle, so load every package twice. */
async function twoCopies(load: () => Promise<unknown>): Promise<[Named, Named]> {
  vi.resetModules();
  const first = (await load()) as Named;
  vi.resetModules();
  const second = (await load()) as Named;
  return [first, second];
}

const PACKAGES: [string, () => Promise<unknown>, string[]][] = [
  [
    '@ad/shared',
    () => import('../../shared/src/errors'),
    [
      'Unauthorized',
      'Forbidden',
      'NotFound',
      'Conflict',
      'ValidationFailed',
      'RateLimited',
      'ChallengeRequired',
    ],
  ],
  [
    '@ad/auth',
    () => import('./types'),
    [
      'InvalidCredentials',
      'AccountUnavailable',
      'InviteRequired',
      'FieldErrors',
      'TokenRejected',
      'ReauthRequired',
    ],
  ],
  ['@ad/auth keys', () => import('./keys'), ['KeyUnavailable']],
  ['@ad/security', () => import('../../security/src/rate-limit'), ['LimiterUnavailable']],
  ['@ad/mailer', () => import('../../mailer/src/mailer'), ['MailDeliveryError']],
  ['@ad/i18n', () => import('../../i18n/src/import'), ['ImportRefused']],
];

describe.each(PACKAGES)('%s errors cross server bundles', (_name, load, names) => {
  it.each(names)('%s is recognised when another copy of the package threw it', async (name) => {
    const [a, b] = await twoCopies(load);
    const [Thrown, Caught] = [a[name]!, b[name]!];
    expect(Thrown).not.toBe(Caught);
    const error = new Thrown();
    expect(error instanceof Caught).toBe(true);
    for (const other of names.filter((n) => n !== name)) {
      expect(error instanceof b[other]!, `${name} is not ${other}`).toBe(false);
    }
    expect(new Error('x') instanceof Caught).toBe(false);
    expect((null as unknown) instanceof Caught).toBe(false);
  });
});

describe('subclasses', () => {
  it('a caption warning is a conflict, and a plain conflict is not a caption warning', async () => {
    vi.resetModules();
    const thrown = await import('../../video/src/captions/service');
    const plain = (await import('../../shared/src/errors')).Conflict;
    vi.resetModules();
    const { CaptionNeedsConfirmation } = await import('../../video/src/captions/service');
    const { AppError, Conflict } = await import('../../shared/src/errors');
    const warning = new thrown.CaptionNeedsConfirmation([]);
    expect(warning instanceof CaptionNeedsConfirmation).toBe(true);
    expect(warning instanceof Conflict).toBe(true);
    expect(warning instanceof AppError).toBe(true);
    expect(new plain() instanceof CaptionNeedsConfirmation).toBe(false);
  });

  it('a subclass that is not registered keeps the normal rule', async () => {
    const { Conflict } = await import('../../shared/src/errors');
    class Local extends Conflict {}
    expect(new Local() instanceof Local).toBe(true);
    expect(new Conflict() instanceof Local).toBe(false);
  });
});
