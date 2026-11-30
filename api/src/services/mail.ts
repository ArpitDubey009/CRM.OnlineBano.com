import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { logger } from '../lib/logger.js';

let transporter: nodemailer.Transporter | null = null;

function getTransport(): nodemailer.Transporter {
  if (!transporter) {
    const c = config();
    if (c.SMTP_HOST && c.SMTP_USER) {
      transporter = nodemailer.createTransport({
        host: c.SMTP_HOST, port: c.SMTP_PORT, secure: c.SMTP_PORT === 465,
        auth: { user: c.SMTP_USER, pass: c.SMTP_PASS },
      });
    } else {
      // Dev/demo mode: log emails instead of sending (no SMTP configured)
      transporter = nodemailer.createTransport({ jsonTransport: true });
    }
  }
  return transporter;
}

export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  try {
    const info = await getTransport().sendMail({ from: config().MAIL_FROM, to, subject, text });
    if (!config().SMTP_HOST) logger.info({ to, subject, preview: text.slice(0, 200) }, 'mail (dev transport — not sent)');
    else logger.info({ to, subject, messageId: info.messageId }, 'mail sent');
  } catch (e) {
    logger.error({ err: e, to, subject }, 'mail send failed');
  }
}
