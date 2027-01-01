import nodemailer from "nodemailer";

export const isEmailConfigured = () =>
  Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.EMAIL_FROM);

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));

export type InviteEmail = {
  to: string;
  organisation: string;
  inviter: string;
  rubric?: string | null;
  deadline: string;
  link: string;
  proctored: boolean;
  questions: number;
};

export function buildInviteMessage(i: InviteEmail) {
  const subject = `${i.organisation} invited you to a PearlAI survey`;
  const facts = [
    `About ${i.questions} questions, roughly 10 minutes`,
    `Open until ${i.deadline}`,
    ...(i.rubric ? [`Scored against: ${i.rubric}`] : []),
  ];
  const proctorNote = i.proctored
    ? "This survey is proctored: use a laptop or desktop computer with a camera. You will be asked to share your entire screen, and the session is recorded. It locks if you leave the page. Your organisation's administrators and managers can see the recording."
    : "";
  const signIn = `You will sign in with this email address (${i.to}) using a one-time code, so no password is needed.`;

  const text = [
    `Hello,`,
    ``,
    `${i.inviter} at ${i.organisation} has invited you to take a short PearlAI survey.`,
    ``,
    ...facts.map((f) => `- ${f}`),
    ...(proctorNote ? [``, proctorNote] : []),
    ``,
    `Start here: ${i.link}`,
    ``,
    signIn,
    ``,
    `If you were not expecting this, you can ignore this email.`,
  ].join("\n");

  const html = `<!doctype html><html><body style="margin:0;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<div style="max-width:560px;margin:0 auto;padding:24px">
<div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:28px">
<p style="margin:0 0 4px;font-size:12px;font-weight:bold;letter-spacing:.08em;text-transform:uppercase;color:#047857">PearlAI survey</p>
<h1 style="margin:0 0 16px;font-size:20px">${esc(i.organisation)} invited you</h1>
<p style="margin:0 0 16px;font-size:15px;line-height:1.5">${esc(i.inviter)} has invited you to take a short survey on how you judge AI outputs at work.</p>
<ul style="margin:0 0 16px;padding-left:20px;font-size:15px;line-height:1.7">${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
${proctorNote ? `<p style="margin:0 0 16px;padding:12px;background:#fffbeb;border-radius:8px;font-size:14px;line-height:1.5">${esc(proctorNote)}</p>` : ""}
<p style="margin:24px 0"><a href="${esc(i.link)}" style="background:#047857;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold;font-size:15px;display:inline-block">Start the survey</a></p>
<p style="margin:0 0 8px;font-size:13px;color:#475569;line-height:1.5">${esc(signIn)}</p>
<p style="margin:0;font-size:12px;color:#64748b;word-break:break-all">If the button does not work, copy this link: ${esc(i.link)}</p>
</div>
<p style="margin:16px 0 0;font-size:12px;color:#64748b;text-align:center">If you were not expecting this, you can ignore this email.</p>
</div></body></html>`;
  return { subject, text, html };
}

export async function sendEmail(to: string, subject: string, text: string, html: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isEmailConfigured()) return { ok: false, error: "Email is not set up yet (SMTP settings are missing)." };
  try {
    const port = Number(process.env.SMTP_PORT) || 587;
    const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465;
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 10_000,
      socketTimeout: 15_000,
    });
    await transport.sendMail({ from: process.env.EMAIL_FROM, to, subject, text, html });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e instanceof Error ? e.message : "Could not send the email.").slice(0, 200) };
  }
}
