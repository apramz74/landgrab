import { describe, expect, it } from 'vitest';
import { begin } from '../src/auth';

const guest = { signup: true, origin: 'https://wheel-deal.pages.dev', name: 'Guest' };

describe('Wheel & Deal passkeys', () => {
  it('allows an unnamed guest to register with a discoverable passkey and a choice of authenticators', async () => {
    const options = await begin(guest);
    expect(options).toMatchObject({
      rp: { name: 'Wheel & Deal', id: 'wheel-deal.pages.dev' },
      user: { displayName: 'Guest' },
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    expect(options).not.toHaveProperty('authenticatorSelection.authenticatorAttachment');
  });

  it('distinguishes players who have the same display name', async () => {
    const [first, second] = await Promise.all([begin(guest), begin(guest)]);
    if (!('user' in first && 'user' in second)) throw Error('Expected registration options');
    expect(first.user.id).not.toBe(second.user.id);
    expect(first.user.name).not.toBe(second.user.name);
  });

  it('lets the authenticator identify a returning player without entering a username', async () => {
    const options = await begin({ ...guest, origin: 'http://localhost:8787', signup: false });
    expect(options).toMatchObject({ rpId: 'localhost', userVerification: 'required' });
    expect(options).not.toHaveProperty('user');
    if ('allowCredentials' in options) expect(options.allowCredentials ?? []).toHaveLength(0);
  });
});
