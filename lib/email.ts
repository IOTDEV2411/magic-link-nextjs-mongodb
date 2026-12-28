import nodemailer from 'nodemailer';
import type { SendMailOptions } from 'nodemailer';
import { getEnv } from '@/lib/env';

export interface EmailSendResult {
  messageId: string;
  message?: string;
}

export interface EmailTransporter {
  sendMail(
    options: SendMailOptions
  ): Promise<{ messageId?: string; message?: string | Buffer }>;
}

let customTransporter: EmailTransporter | null = null;
let cachedSmtpKey: string | null = null;
let cachedSmtpTransporter: EmailTransporter | null = null;

export function createJsonTestTransporter(): EmailTransporter {
  return nodemailer.createTransport({ jsonTransport: true });
}

export function setEmailTransporterForTests(
  transporter: EmailTransporter | null
): void {
  customTransporter = transporter;
}

export function resetEmailTransporter(): void {
  customTransporter = null;
  cachedSmtpKey = null;
  cachedSmtpTransporter = null;
}

function getTransporter(): EmailTransporter {
  if (customTransporter) {
    return customTransporter;
  }

  if (process.env.EMAIL_TRANSPORT === 'json') {
    return createJsonTestTransporter();
  }

  const env = getEnv();
  const smtpKey = `${env.SMTP_HOST}:${env.SMTP_PORT}`;

  if (!cachedSmtpTransporter || cachedSmtpKey !== smtpKey) {
    cachedSmtpTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: false,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
    });
    cachedSmtpKey = smtpKey;
  }

  return cachedSmtpTransporter;
}

export interface SendMagicLinkEmailParams {
  to: string;
  verifyUrl: string;
  expiresInMinutes: number;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Envía el correo con el magic link usando la abstracción Nodemailer.
 * Prohibido loguear el enlace o el token en claro.
 */
export async function sendMagicLinkEmail({
  to,
  verifyUrl,
  expiresInMinutes,
}: SendMagicLinkEmailParams): Promise<EmailSendResult> {
  const env = getEnv();
  const transporter = getTransporter();
  const safeUrl = escapeHtml(verifyUrl);

  const info = await transporter.sendMail({
    from: env.SMTP_FROM,
    to,
    subject: 'Tu enlace de acceso (Magic Link)',
    text: [
      'Has solicitado iniciar sesión sin contraseña.',
      '',
      'Abre el siguiente enlace y pulsa "Confirmar acceso" para entrar:',
      verifyUrl,
      '',
      `Este enlace es de un solo uso y caduca en ${expiresInMinutes} minutos.`,
      'Si no solicitaste este correo, puedes ignorarlo con seguridad.',
    ].join('\n'),
    html: [
      '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111827">',
      '<h1 style="font-size:20px;margin:0 0 12px">Tu enlace de acceso</h1>',
      '<p style="margin:0 0 16px;line-height:1.5">Has solicitado iniciar sesión sin contraseña. Abre el enlace y pulsa <strong>Confirmar acceso</strong> para completar el inicio de sesión.</p>',
      `<p style="margin:0 0 20px"><a href="${safeUrl}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:600">Abrir enlace de acceso</a></p>`,
      `<p style="margin:0 0 12px;font-size:13px;color:#4b5563">Si el botón no funciona, copia y pega esta URL en tu navegador:</p>`,
      `<p style="margin:0 0 16px;font-size:12px;word-break:break-all;color:#374151">${safeUrl}</p>`,
      `<p style="margin:0;font-size:12px;color:#6b7280">Enlace de un solo uso válido durante ${expiresInMinutes} minutos. Si no lo solicitaste, ignora este mensaje.</p>`,
      '</div>',
    ].join(''),
  });

  const serializedMessage =
    typeof info.message === 'string'
      ? info.message
      : Buffer.isBuffer(info.message)
        ? info.message.toString('utf8')
        : undefined;

  return {
    messageId: info.messageId ?? 'unknown',
    ...(serializedMessage ? { message: serializedMessage } : {}),
  };
}
