import { afterEach, describe, expect, test, vi } from 'vitest';
import { FEEDBACK_TYPES } from '$lib/feedback/submit';
import { POST } from './+server';

function eventFor({
  env = {},
  body = { type: 'help', message: 'please help with my private launch note' },
  ip = '203.0.113.40',
  user = { id: 'user_123', email: 'person@example.com' },
}: {
  env?: Record<string, unknown>;
  body?: unknown;
  ip?: string;
  user?: { id: string; email: string } | null;
} = {}) {
  return {
    request: new Request('https://shippie.app/api/contact', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': ip,
      },
      body: JSON.stringify(body),
    }),
    platform: { env },
    locals: { user },
  } as unknown as Parameters<typeof POST>[0];
}

describe('/api/contact', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('does not log contact PII when the production email binding is missing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const res = await POST(eventFor({
      env: { SHIPPIE_ENV: 'production' },
      body: { type: 'help', message: 'secret launch note from person@example.com' },
    }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(log).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(
      '[api/contact] EMAIL binding missing in production; contact submit acknowledged without log body',
      { type: 'help', signedIn: true },
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('person@example.com');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret launch note');
  });

  test('sends support mail to hello at Shippie when the binding exists', async () => {
    const send = vi.fn(async () => undefined);

    const res = await POST(eventFor({
      env: {
        AUTH_EMAIL_FROM: 'support <noreply@shippie.app>',
        EMAIL: { send },
      },
      body: { type: 'help', message: 'route is confusing' },
    }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      to: 'hello@shippie.app',
      from: 'support <noreply@shippie.app>',
      subject: '[Shippie] Contact: help',
      text: expect.stringContaining('route is confusing'),
    }));
  });

  test('accepts every type shown in the contact sheet', async () => {
    for (const [index, option] of FEEDBACK_TYPES.entries()) {
      const send = vi.fn(async () => undefined);

      const res = await POST(eventFor({
        env: {
          AUTH_EMAIL_FROM: 'support <noreply@shippie.app>',
          EMAIL: { send },
        },
        ip: `203.0.113.${50 + index}`,
        body: { type: option.value, message: `${option.label} from the contact sheet` },
      }));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(send).toHaveBeenCalledWith(expect.objectContaining({
        subject: `[Shippie] Contact: ${option.value}`,
      }));
    }
  });
});
