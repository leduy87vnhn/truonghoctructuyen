export const AUTH_POLICY_MODES = ['EMAIL_ONLY', 'PHONE_ONLY', 'EMAIL_AND_PHONE', 'EMAIL_OR_PHONE'];

export function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

export function normalizePhone(value) {
  const raw = String(value || '').trim().replace(/[\s().-]/g, '');
  if (!/^\+?[0-9]{9,15}$/.test(raw)) return null;
  if (raw.startsWith('+')) return raw;
  if (raw.startsWith('0')) return `+84${raw.slice(1)}`;
  return `+${raw}`;
}

export function policySatisfied(mode, account) {
  const email = Boolean(account?.email_verified_at);
  const phone = Boolean(account?.phone_verified_at);
  if (mode === 'EMAIL_ONLY') return email;
  if (mode === 'PHONE_ONLY') return phone;
  if (mode === 'EMAIL_AND_PHONE') return email && phone;
  if (mode === 'EMAIL_OR_PHONE') return email || phone;
  return false;
}

export function maskContact(kind, value) {
  const s = String(value || '');
  if (kind === 'email') {
    const [name, domain] = s.split('@');
    return domain ? `${name.slice(0, 2)}***@${domain}` : '***';
  }
  return s.length > 4 ? `${s.slice(0, 3)}***${s.slice(-3)}` : '***';
}
