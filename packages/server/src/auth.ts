import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type WebAuthnCredential,
} from '@simplewebauthn/server';
import type { Env } from './worker';
const google = 'https://accounts.google.com',
  apple = 'https://appleid.apple.com';
const keys = { google: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs')), apple: createRemoteJWKSet(new URL(apple + '/auth/keys')) };
export type Flow = {
  provider: 'apple' | 'google' | 'passkey';
  signup: boolean;
  nonce: string;
  origin: string;
  device: string;
  name: string;
  piece: string;
  path: string;
};
export async function begin(f: Flow, env: Env) {
  const rpID = new URL(f.origin).hostname;
  if (f.provider === 'passkey') {
    const opts = f.signup
      ? await generateRegistrationOptions({
          rpID,
          rpName: 'Wheel & Deal',
          userName: f.name + ' · ' + crypto.randomUUID().slice(0, 6),
          authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
        })
      : await generateAuthenticationOptions({ rpID, userVerification: 'required' });
    f.nonce = opts.challenge;
    return { opts };
  }
  const g = f.provider === 'google';
  const client_id = g ? env.GOOGLE_CLIENT_ID : env.APPLE_CLIENT_ID;
  if (!client_id || (g && !env.GOOGLE_CLIENT_SECRET)) throw Error('Provider unavailable');
  const url = new URL(g ? google + '/o/oauth2/v2/auth' : apple + '/auth/authorize');
  url.search = new URLSearchParams({
    client_id,
    redirect_uri: f.origin + '/api/account/callback',
    response_type: g ? 'code' : 'code id_token',
    response_mode: g ? 'query' : 'form_post',
    scope: g ? 'openid email' : 'email',
    nonce: f.nonce,
    state: crypto.randomUUID(),
  }).toString();
  return { url: url.href, state: url.searchParams.get('state')! };
}
export async function identity(f: Flow, env: Env, data: any, lookup: (id: string) => WebAuthnCredential | undefined) {
  if (f.provider === 'passkey') {
    const common = { expectedChallenge: f.nonce, expectedOrigin: f.origin, expectedRPID: new URL(f.origin).hostname, requireUserVerification: true };
    if (f.signup) {
      const result = await verifyRegistrationResponse({ ...common, response: data });
      if (!result.verified) throw Error();
      const credential = result.registrationInfo.credential;
      return { id: 'passkey:' + credential.id, credential };
    }
    const credential = lookup('passkey:' + data.id);
    if (!credential) throw Error();
    const result = await verifyAuthenticationResponse({ ...common, response: data, credential });
    if (!result.verified) throw Error();
    return { id: 'passkey:' + credential.id, credential: { ...credential, counter: result.authenticationInfo.newCounter } };
  }
  const g = f.provider === 'google';
  const audience = g ? env.GOOGLE_CLIENT_ID : env.APPLE_CLIENT_ID;
  if (!audience) throw Error();
  let token = data.id_token;
  if (g) {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        client_id: audience,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        code: data.code,
        grant_type: 'authorization_code',
        redirect_uri: f.origin + '/api/account/callback',
      }),
    });
    if (!res.ok) throw Error();
    token = (await res.json<{ id_token: string }>()).id_token;
  }
  const { payload } = await jwtVerify(token, keys[f.provider], {
    issuer: g ? google : apple,
    audience,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'sub', 'nonce'],
  });
  if (payload.nonce !== f.nonce || !payload.sub) throw Error();
  return { id: f.provider + ':' + payload.sub, email: typeof payload.email === 'string' ? payload.email : null };
}
