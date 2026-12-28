import nodemailer from 'nodemailer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createJsonTestTransporter,
  resetEmailTransporter,
  sendMagicLinkEmail,
  setEmailTransporterForTests,
} from '@/lib/email';
import { applyTestEnv } from '@/tests/helpers/test-env';

describe('lib/email.ts — abstracción Nodemailer, timeouts y cero fugas en logs', () => {
  let restoreEnv: (() => void) | null = null;

  beforeEach(() => {
    restoreEnv = applyTestEnv({
      APP_URL: 'http://127.0.0.1:3000',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: '1025',
      SMTP_FROM: 'no-reply@magic-link.local',
      EMAIL_TRANSPORT: 'json',
    });
    resetEmailTransporter();
  });

  afterEach(() => {
    resetEmailTransporter();
    restoreEnv?.();
    restoreEnv = null;
    vi.restoreAllMocks();
  });

  it('envía el correo vía jsonTransport con el enlace basado en APP_URL y nunca loguea el token', async () => {
    const secretToken = 'a1b2c3d4'.repeat(8);
    const verifyUrl = `http://127.0.0.1:3000/auth/verify?token=${secretToken}`;

    const consoleSpies = [
      vi.spyOn(console, 'log').mockImplementation(() => undefined),
      vi.spyOn(console, 'info').mockImplementation(() => undefined),
      vi.spyOn(console, 'warn').mockImplementation(() => undefined),
      vi.spyOn(console, 'error').mockImplementation(() => undefined),
      vi.spyOn(console, 'debug').mockImplementation(() => undefined),
    ];

    setEmailTransporterForTests(createJsonTestTransporter());

    const result = await sendMagicLinkEmail({
      to: 'alumno@example.com',
      verifyUrl,
      expiresInMinutes: 15,
    });

    expect(result.messageId).toBeTruthy();
    expect(result.message).toBeTruthy();

    const parsed = JSON.parse(result.message ?? '{}') as {
      from?: { address?: string };
      to?: Array<{ address?: string }>;
      subject?: string;
      text?: string;
      html?: string;
    };

    expect(parsed.from?.address).toBe('no-reply@magic-link.local');
    expect(parsed.to?.[0]?.address).toBe('alumno@example.com');
    expect(parsed.subject).toContain('Magic Link');
    expect(parsed.text).toContain(verifyUrl);
    expect(parsed.html).toContain(verifyUrl);

    for (const spy of consoleSpies) {
      for (const call of spy.mock.calls) {
        const serialized = call.map((arg) => String(arg)).join(' ');
        expect(serialized).not.toContain(secretToken);
        expect(serialized).not.toContain('/auth/verify?token=');
      }
    }
  });

  it('configura timeouts SMTP explícitos (5000/5000/10000 ms) al crear el transporte SMTP', async () => {
    delete process.env.EMAIL_TRANSPORT;
    resetEmailTransporter();

    const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'smtp-mock-id' });
    const createTransportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({ sendMail: sendMailMock } as unknown as ReturnType<
        typeof nodemailer.createTransport
      >);

    const result = await sendMagicLinkEmail({
      to: 'alumno@example.com',
      verifyUrl: 'http://127.0.0.1:3000/auth/verify?token=' + 'f'.repeat(64),
      expiresInMinutes: 15,
    });

    expect(result.messageId).toBe('smtp-mock-id');
    expect(createTransportSpy).toHaveBeenCalledTimes(1);
    expect(createTransportSpy).toHaveBeenCalledWith({
      host: '127.0.0.1',
      port: 1025,
      secure: false,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });
    expect(sendMailMock).toHaveBeenCalledTimes(1);
  });
});
