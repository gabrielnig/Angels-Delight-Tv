import { resolve } from 'node:path';
import type { NextConfig } from 'next';
import { HTML_LIMITED_BOT_UA_RE } from 'next/dist/shared/lib/router/utils/html-bots';

const config: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  reactStrictMode: true,
  // These read tags from the head only, so they never get streamed metadata. Setting this replaces the Next list.
  htmlLimitedBots: new RegExp(`${HTML_LIMITED_BOT_UA_RE.source}|TelegramBot|Viber|Mastodon|Pinterest`, 'i'),
  // Lets a page call forbidden() so the response is a real 403 (admin pages for the wrong role).
  experimental: { authInterrupts: true },
  // Workspace packages ship TypeScript source, so Next compiles them.
  transpilePackages: [
    '@ad/auth',
    '@ad/i18n',
    '@ad/mailer',
    '@ad/security',
    '@ad/shared',
    '@ad/config',
    '@ad/ui',
    '@ad/db',
    '@ad/storage',
    '@ad/theme',
    '@ad/player',
    '@ad/help',
  ],
  serverExternalPackages: ['pg', '@node-rs/argon2', 'nodemailer', 'qrcode'],
  // Lets the standalone build trace files from the monorepo root.
  outputFileTracingRoot: resolve(import.meta.dirname, '../..'),
};

export default config;
