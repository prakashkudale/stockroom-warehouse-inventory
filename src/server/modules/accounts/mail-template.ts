export type AccountMail = {
  to: string;
  subject: string;
  url: string;
  kind: 'verify' | 'invite' | 'reset';
  name?: string;
  organization?: string;
  role?: 'ADMIN' | 'MANAGER' | 'STAFF';
};

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]!));

export function renderAccountMail(mail: AccountMail) {
  const details = {
    verify: { eyebrow: 'ACCOUNT SETUP', heading: 'Welcome to Stockroom', intro: 'Your workspace is almost ready. Confirm your email and create a password to finish setting up your account.', action: 'Set up account', expiry: 'This link expires in 1 hour.', safety: 'If you did not start this account setup, you can ignore this email.' },
    invite: { eyebrow: 'TEAM INVITATION', heading: 'You have been invited', intro: `Join ${mail.organization || 'your team'} on Stockroom to work together across warehouses.`, action: 'Accept invitation', expiry: 'This invitation expires in 7 days.', safety: 'If you were not expecting this invitation, you can ignore this email.' },
    reset: { eyebrow: 'PASSWORD RESET', heading: 'Reset your password', intro: 'We received a request to change your Stockroom password. Use the button below to choose a new one.', action: 'Reset password', expiry: 'This link expires in 30 minutes and works only once.', safety: 'If you did not request this, you can ignore this email. Your password will stay the same.' },
  }[mail.kind];
  const greeting = mail.name ? `Hi ${mail.name},` : 'Hello,';
  const role = mail.kind === 'invite' && mail.role ? `Your role: ${mail.role[0]}${mail.role.slice(1).toLowerCase()}.` : '';
  const plain = [greeting, '', details.intro, role, '', `${details.action}: ${mail.url}`, '', details.expiry, details.safety, '', 'Stockroom'].filter((line,index,lines) => line !== '' || lines[index-1] !== '').join('\n');
  const safeUrl = escapeHtml(mail.url);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(mail.subject)}</title></head><body style="margin:0;padding:0;background:#eef3fa;color:#16243b;font-family:Arial,Helvetica,sans-serif"><div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden">${escapeHtml(details.intro)}</div><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#eef3fa"><tr><td align="center" style="padding:32px 16px"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="560" style="width:100%;max-width:560px;background:#ffffff;border:1px solid #dce5f1;border-radius:16px;overflow:hidden"><tr><td style="background:#10223c;padding:25px 32px"><span style="display:inline-block;vertical-align:middle;background:#425be8;color:#ffffff;border-radius:10px;padding:8px 11px;font-size:16px;font-weight:bold">S</span><span style="display:inline-block;vertical-align:middle;margin-left:12px;color:#ffffff;font-size:18px;font-weight:bold;letter-spacing:-.3px">Stockroom</span></td></tr><tr><td style="padding:34px 32px 12px"><p style="margin:0 0 14px;color:#3387ad;font-size:11px;font-weight:bold;letter-spacing:1.6px">${details.eyebrow}</p><h1 style="margin:0 0 22px;font-size:26px;line-height:1.25;letter-spacing:-.6px;color:#10223c">${escapeHtml(details.heading)}</h1><p style="margin:0 0 12px;font-size:15px;line-height:1.6">${escapeHtml(greeting)}</p><p style="margin:0 0 14px;color:#40516b;font-size:15px;line-height:1.65">${escapeHtml(details.intro)}</p>${role ? `<p style="margin:0 0 14px;color:#40516b;font-size:14px;line-height:1.6">${escapeHtml(role)}</p>` : ''}</td></tr><tr><td style="padding:8px 32px 24px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td bgcolor="#4654df" style="border-radius:9px"><a href="${safeUrl}" style="display:inline-block;padding:14px 24px;border:1px solid #4654df;border-radius:9px;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none">${details.action} &rarr;</a></td></tr></table></td></tr><tr><td style="padding:0 32px 30px"><p style="margin:0 0 16px;color:#52627b;font-size:13px;line-height:1.6">${details.expiry}</p><p style="margin:0 0 6px;color:#52627b;font-size:12px;line-height:1.5">Button not working? Copy and paste this link into your browser:</p><p style="margin:0;word-break:break-all;font-size:12px;line-height:1.6"><a href="${safeUrl}" style="color:#276ca7;text-decoration:underline">${safeUrl}</a></p></td></tr><tr><td style="border-top:1px solid #e5ebf3;background:#f8fafc;padding:20px 32px"><p style="margin:0;color:#64748b;font-size:12px;line-height:1.6">${escapeHtml(details.safety)}</p></td></tr></table><p style="margin:20px 0 0;color:#718096;font-size:11px">Stockroom · Warehouse and inventory management</p></td></tr></table></body></html>`;
  return { text: plain, html };
}
