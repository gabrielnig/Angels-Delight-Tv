import { describe, expect, it } from 'vitest';
import config from '../../next.config';

describe('share crawlers get the tags in the head', () => {
  const bots = config.htmlLimitedBots!;

  it.each(['WhatsApp/2.23.20.0', 'facebookexternalhit/1.1', 'Twitterbot/1.0', 'TelegramBot (like TwitterBot)', 'LinkedInBot/1.0', 'Slackbot-LinkExpanding 1.0', 'Viber/20.0', 'Mastodon/4.2 (http.rb)'])(
    '%s',
    (agent) => expect(bots.test(agent)).toBe(true),
  );

  it('leaves browsers on streaming', () => {
    expect(bots.test('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36')).toBe(false);
  });
});
