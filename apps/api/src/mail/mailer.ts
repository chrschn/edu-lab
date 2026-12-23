/** Sends the account emails over SMTP, as configured in `config/mail.json`. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { loadLocale, t } from '@edulab/i18n';
import type { LocaleCode } from '@edulab/protocol';
import type { Transporter } from 'nodemailer';
import nodemailer from 'nodemailer';
import { z } from 'zod';

const DEFAULT_MAIL_CONFIG_PATH = path.resolve(import.meta.dirname, '../../../../config/mail.json');

/** Where mail links point without a configuration: the dev server. */
const DEV_PUBLIC_BASE_URL = 'http://localhost:1999';

export const MailConfigSchema = z.object({
  host: z.string().min(1),
  port: z.number().int().positive(),
  /** Hostname for TLS SNI and certificate verification when `host` is an IP or internal alias. */
  tlsServername: z.string().min(1).optional(),
  /** TLS from the start (port 465); otherwise STARTTLS is required by default. */
  secure: z.boolean().default(false),
  /** Require STARTTLS upgrade when `secure` is false (default true). */
  requireTLS: z.boolean().default(true),
  user: z.string().optional(),
  /** The environment variable holding the SMTP password. */
  passwordEnv: z.string().optional(),
  from: z.string().min(1),
});
export type MailConfig = z.infer<typeof MailConfigSchema>;

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  /** The address of the web app, for links in mails. */
  readonly publicBaseUrl: string;
  send(message: MailMessage): Promise<void>;
}

/** Reads the mail configuration, or returns undefined if there is none. */
export function loadMailConfig(
  configPath = process.env.EDU_LAB_MAIL_CONFIG || DEFAULT_MAIL_CONFIG_PATH,
): MailConfig | undefined {
  if (!fs.existsSync(configPath)) return undefined;
  const parsed = MailConfigSchema.safeParse(JSON.parse(fs.readFileSync(configPath, 'utf-8')));
  if (!parsed.success) {
    throw new Error(`Invalid mail configuration in ${configPath}: ${parsed.error.message}`);
  }
  return parsed.data;
}

/** Sends mails with SMTP. */
class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    private readonly config: MailConfig,
    readonly publicBaseUrl: string,
  ) {
    const password = config.passwordEnv ? process.env[config.passwordEnv] : undefined;
    this.transport = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      ...(!config.secure ? { requireTLS: config.requireTLS } : {}),
      ...(config.tlsServername ? { tls: { servername: config.tlsServername } } : {}),
      ...(config.user ? { auth: { user: config.user, pass: password ?? '' } } : {}),
    });
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.config.from, ...message });
  }
}

/** Writes mails to the log instead of sending them, for development. */
export class LogMailer implements Mailer {
  /** @param outbox A file the dev server also appends each mail to. */
  constructor(
    readonly publicBaseUrl: string = DEV_PUBLIC_BASE_URL,
    private readonly outbox?: string,
  ) {}

  send(message: MailMessage): Promise<void> {
    const text = `📧 Mail to ${message.to}: ${message.subject}\n${message.text}\n`;
    console.log(text);
    if (this.outbox) {
      fs.mkdirSync(path.dirname(this.outbox), { recursive: true });
      fs.appendFileSync(this.outbox, `${new Date().toISOString()} ${text}\n`);
    }
    return Promise.resolve();
  }
}

/** Keeps mails in memory, for tests. */
export class MemoryMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  readonly publicBaseUrl = DEV_PUBLIC_BASE_URL;

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    return Promise.resolve();
  }
}

/** Discards mails without printing sensitive reset codes or email addresses to `stdout`. */
export class NoopMailer implements Mailer {
  constructor(readonly publicBaseUrl: string = DEV_PUBLIC_BASE_URL) {}

  send(_message: MailMessage): Promise<void> {
    return Promise.resolve();
  }
}

export interface CreateMailerOptions {
  dev?: boolean;
  outbox?: string;
  publicBaseUrl?: string;
}

/** The SMTP mailer of the configuration, `LogMailer` in `--dev`, or `NoopMailer` otherwise. */
export function createMailer(
  config: MailConfig | undefined,
  options: CreateMailerOptions = {},
): Mailer {
  const publicBaseUrl = (options.publicBaseUrl ?? DEV_PUBLIC_BASE_URL).replace(/\/$/, '');
  if (config) return new SmtpMailer(config, publicBaseUrl);
  if (options.dev) {
    console.warn('⚠️ No mail configuration: account mails are written to the dev log.');
    return new LogMailer(publicBaseUrl, options.outbox);
  }
  return new NoopMailer(publicBaseUrl);
}

/** Whom an account mail goes to: the user, or the parents of a user under 16. */
export type MailRecipient = 'user' | 'parents';

export type InactivityMailStage = 'warn_30d' | 'warn_7d' | 'deleted';

/** The account mails, in the user's language. */
export async function composeMail(
  kind: 'verify' | 'reset',
  recipient: MailRecipient,
  locale: LocaleCode,
  params: { account: string; link: string; publicBaseUrl: string; code?: string },
): Promise<Pick<MailMessage, 'subject' | 'text'>> {
  await loadLocale(locale);
  const values = {
    account: params.account,
    link: params.link,
    code: params.code ?? '',
    privacy: `${params.publicBaseUrl}/privacy`,
  };
  const to = recipient === 'parents' ? 'PARENTS_' : '';
  const prefix = `MAIL_${to}${kind === 'verify' ? 'VERIFY' : 'RESET'}`;
  const signature = t(`MAIL_${to}SIGNATURE`, undefined, locale);
  return {
    subject: t(`${prefix}_SUBJECT`, values, locale),
    text: `${t(`${prefix}_TEXT`, values, locale)}\n\n${signature}`,
  };
}

/** The 36-month inactivity warning and deletion confirmation mails. */
export async function composeInactivityMail(
  stage: InactivityMailStage,
  recipient: MailRecipient,
  locale: LocaleCode,
  params: { account: string; publicBaseUrl: string },
): Promise<Pick<MailMessage, 'subject' | 'text'>> {
  await loadLocale(locale);
  const values = {
    account: params.account,
    url: params.publicBaseUrl,
    privacy: `${params.publicBaseUrl}/privacy`,
  };
  const to = recipient === 'parents' ? 'PARENTS_' : '';
  const stageKey =
    stage === 'warn_30d'
      ? 'INACTIVITY_WARN_30D'
      : stage === 'warn_7d'
        ? 'INACTIVITY_WARN_7D'
        : 'INACTIVITY_DELETED';
  const prefix = `MAIL_${to}${stageKey}`;
  const signature = t(`MAIL_${to}SIGNATURE`, undefined, locale);
  return {
    subject: t(`${prefix}_SUBJECT`, values, locale),
    text: `${t(`${prefix}_TEXT`, values, locale)}\n\n${signature}`,
  };
}
