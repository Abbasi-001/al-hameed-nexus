import nodemailer from "nodemailer";

export class MailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MailError";
  }
}

export interface Mail { to: string; subject: string; text: string }

/** Test-only outbox (NEXUS_MAIL_MODE=memory). Never used in production. */
export const memoryOutbox: Mail[] = [];

/**
 * Delivery is configured ONLY through server-side environment variables:
 *   NEXUS_MAIL_MODE = smtp | memory (tests) | off (default: refuse to send)
 *   NEXUS_SMTP_HOST, NEXUS_SMTP_PORT, NEXUS_SMTP_USER, NEXUS_SMTP_PASS, NEXUS_SMTP_FROM, NEXUS_SMTP_SECURE=true|false
 * Message bodies (which contain one-time codes) are never written to logs or the database.
 */
export async function sendMail(mail: Mail): Promise<void> {
  const mode = process.env.NEXUS_MAIL_MODE ?? "off";
  if (mode === "memory") {
    if (process.env.NODE_ENV === "production") throw new MailError("Test mail mode is not allowed in production");
    memoryOutbox.push(mail);
    return;
  }
  if (mode !== "smtp") throw new MailError("Email is not configured on this server");
  const { NEXUS_SMTP_HOST: host, NEXUS_SMTP_PORT: port, NEXUS_SMTP_USER: user, NEXUS_SMTP_PASS: pass, NEXUS_SMTP_FROM: from } = process.env;
  if (!host || !port || !from) throw new MailError("Email is not configured on this server");
  const transport = nodemailer.createTransport({
    host,
    port: Number(port),
    secure: process.env.NEXUS_SMTP_SECURE === "true",
    auth: user ? { user, pass } : undefined,
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  try {
    await transport.sendMail({ from, to: mail.to, subject: mail.subject, text: mail.text });
  } catch {
    throw new MailError("The email could not be sent. Try again later.");
  }
}
