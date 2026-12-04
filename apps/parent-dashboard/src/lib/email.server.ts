import { Email } from 'zitejs/email';
import { integrations } from 'zitejs/integrations';

export type TransactionalEmail = {
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  cc?: string[];
  bcc?: string[];
  replyTo?: string | string[];
  fromName?: string;
  logo?: { url: string; width?: number; height?: number };
  attachments?: { filename: string; url: string; contentType?: string }[];
  idempotencyKey?: string;
  layout?: 'formatted' | 'plain';
  lang?: string;
  brevoOnly?: boolean;
};

const BREVO_API = 'https://api.brevo.com/v3';
const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#39;');
const htmlFromText = (text: string) => `<p style="margin:0;white-space:pre-wrap;">${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`;
const textFromHtml = (html: string) => html.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<\/(p|div|h[1-6]|tr)>/gi, '\n').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

export async function sendTransactionalEmail(email: TransactionalEmail) {
  const html = email.html ?? htmlFromText(email.text ?? '');
  const text = email.text ?? textFromHtml(html);
  const replyTo = Array.isArray(email.replyTo) ? email.replyTo[0] : email.replyTo;
  const recipients = (items: string[] | undefined) => items?.map(address => ({ email: address }));
  try {
    const { accessToken: apiKey } = await integrations.get('brevo');
    const logo = email.logo ? `<p style="margin:0 0 20px;"><img src="${escapeHtml(email.logo.url)}" alt="TrueLearners" width="${email.logo.width ?? 140}" height="${email.logo.height ?? 100}" style="display:block;max-width:100%;height:auto;border:0;"></p>` : '';
    const response = await fetch(`${BREVO_API}/smtp/email`, {
      method: 'POST',
      headers: { 'api-key': apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: email.fromName ?? 'TrueLearners', email: 'hello@engage.truelearners.org' },
        to: (Array.isArray(email.to) ? email.to : [email.to]).map(address => ({ email: address })),
        cc: recipients(email.cc),
        bcc: recipients(email.bcc),
        replyTo: replyTo ? { email: replyTo } : undefined,
        subject: email.subject,
        htmlContent: `${logo}${html}`,
        textContent: text,
        attachment: email.attachments?.map(file => ({ url: file.url, name: file.filename })),
      }),
    });
    if (!response.ok) throw new Error(`Brevo returned ${response.status}: ${await response.text()}`);
    const result = await response.json().catch(() => ({})) as { messageId?: string };
    return { success: true as const, provider: 'Brevo' as const, messageId: `brevo:${result.messageId ?? 'accepted'}` };
  } catch (brevoError) {
    console.error('Brevo transactional email failed.', brevoError);
    if (email.brevoOnly) throw new Error('Email could not be delivered through Brevo.');
    try {
      const result = await Email.send({
        to: email.to,
        subject: email.subject,
        cc: email.cc,
        bcc: email.bcc,
        replyTo,
        fromName: email.fromName,
        logo: email.logo,
        attachments: email.attachments,
        idempotencyKey: email.idempotencyKey,
        lang: email.lang ?? 'en',
        html,
        text,
        layout: email.layout,
      });
      if (!result.success) throw new Error(result.warnings?.join('; ') || 'Outlook did not confirm delivery.');
      return { success: true as const, provider: 'Outlook' as const, messageId: `outlook:${result.messageId ?? 'accepted'}` };
    } catch (outlookError) {
      console.error('Outlook fallback email failed.', outlookError);
      throw new Error('Email could not be delivered through Brevo or Outlook.');
    }
  }
}
