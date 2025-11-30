import nodemailer from 'nodemailer';

export async function buildEmailDraft(outlet: string, to: string[], subject: string, body: string) {
  return { to, subject: `[Pitch] ${outlet} — ${subject}`, text: body };
}

export async function sendEmailGmail(oauth: any, draft: { to: string[]; subject: string; text: string }) {
  const transporter = nodemailer.createTransport(oauth);
  await transporter.sendMail({ from: oauth.auth.user, to: draft.to.join(','), subject: draft.subject, text: draft.text });
}

