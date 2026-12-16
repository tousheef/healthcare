export const LOGIN_ID_SYNTHETIC_DOMAIN = 'tpa-login.healthcare.local';

export interface NormalizedAuthIdentifier {
  authEmail: string;
  displayIdentifier: string;
  isSyntheticLoginId: boolean;
}

export function normalizeAuthIdentifier(raw: string): NormalizedAuthIdentifier {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    throw new Error('Please enter a Login ID or Email.');
  }

  if (trimmed.includes('@')) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) || trimmed.length > 200) {
      throw new Error('Please enter a valid email address or a Login ID without "@".');
    }
    const suffix = `@${LOGIN_ID_SYNTHETIC_DOMAIN}`;
    const isSynthetic = trimmed.endsWith(suffix);
    return {
      authEmail: trimmed,
      displayIdentifier: isSynthetic ? trimmed.slice(0, -suffix.length) : trimmed,
      isSyntheticLoginId: isSynthetic,
    };
  }

  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(trimmed)) {
    throw new Error(
      'Login ID must be 3–32 characters using letters, numbers, dots (.), underscores (_), or hyphens (-).',
    );
  }

  return {
    authEmail: `${trimmed}@${LOGIN_ID_SYNTHETIC_DOMAIN}`,
    displayIdentifier: trimmed,
    isSyntheticLoginId: true,
  };
}

export function formatAuthIdentifierForDisplay(emailOrId?: string): string {
  const value = (emailOrId || '').trim();
  if (!value) return '';
  const suffix = `@${LOGIN_ID_SYNTHETIC_DOMAIN}`;
  if (value.toLowerCase().endsWith(suffix)) {
    return value.slice(0, -suffix.length);
  }
  return value;
}
