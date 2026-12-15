export const minimumPasswordLength = 15;
export const maximumPasswordLength = 128;

const common = new Set(['password','password123','password1234','password12345','password123456','password123456789','123456789012345','qwerty123456789','admin123456789','letmein123456789']);

export function passwordChecks(value: string) {
  const compact = value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const predictable = common.has(compact) || /^(.)\1{7,}$/u.test(value) || /^(?:123456|abcdef|qwerty|password|letmein|admin)/i.test(compact) || /(?:0123456789|1234567890|abcdefghij|qwertyuiop)/i.test(compact);
  return {
    length: value.length >= minimumPasswordLength,
    maximum: value.length <= maximumPasswordLength,
    content: /\S/u.test(value),
    predictable: !predictable,
  };
}

export function newPasswordProblem(value: string) {
  const checks = passwordChecks(value);
  const remaining = minimumPasswordLength - value.length;
  if (!value) return 'Enter a password.';
  if (remaining > 0) return `Add ${remaining} more character${remaining === 1 ? '' : 's'}.`;
  if (!checks.maximum) return `Use at most ${maximumPasswordLength} characters.`;
  if (!checks.content) return 'Include something besides spaces.';
  if (!checks.predictable) return 'This password is too easy to guess. Try a less familiar phrase.';
  return '';
}

export function passwordStrength(value: string) {
  if (!value) return 0;
  if (newPasswordProblem(value)) return 1;
  const words = value.trim().split(/\s+/u).filter(Boolean).length;
  const variety = Number(/[a-z]/u.test(value)) + Number(/[A-Z]/u.test(value)) + Number(/\d/u.test(value)) + Number(/[^\w\s]/u.test(value));
  return Math.min(4, 2 + Number(value.length >= 20 || words >= 3) + Number(value.length >= 28 || variety >= 3));
}
