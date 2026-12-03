import { z } from 'zod/v3';
import { publicFn, ZiteError } from 'zitejs/start';
import { requireHiringAdmin } from '../lib/ats.server';

const TENANT_ID = 'f9d483e0-263b-4a6b-8987-54753e70723f';
const CLIENT_ID = '5f6f85ba-4cb9-45aa-ad83-b679870efd27';
const redirectUri = z.string().url().refine(value => {
  try { return new URL(value).origin === new URL(process.env.ZITE_APP_URL).origin; } catch { return false; }
}, 'Redirect must stay on this app’s domain.');

type MicrosoftTokenError = { error?: string; error_description?: string };

export const getOpportunitiesMicrosoftConfig = publicFn({ method: 'GET', description: 'Returns the public Microsoft sign-in settings for hiring administrators' })
  .handler(async () => ({ tenantId: TENANT_ID, clientId: CLIENT_ID }));

export const exchangeOpportunitiesMicrosoftCode = publicFn({ method: 'POST', description: 'Exchanges an Opportunities Microsoft sign-in code and checks hiring-admin access' })
  .validator(z.object({ code: z.string().min(1).max(4000), verifier: z.string().min(43).max(128), redirectUri }))
  .handler(async ({ data }) => {
    const response = await fetch(`https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: process.env.ZITE_OPPORTUNITIES_MICROSOFT_CLIENT_SECRET, grant_type: 'authorization_code', code: data.code, redirect_uri: data.redirectUri, code_verifier: data.verifier, scope: 'openid profile email' }),
    });
    if (!response.ok) {
      const providerError = await response.json().catch(() => ({})) as MicrosoftTokenError;
      const aadCode = providerError.error_description?.match(/AADSTS\d+/)?.[0];
      const diagnosticCode = aadCode ?? providerError.error ?? `HTTP_${response.status}`;
      console.error('Microsoft authorization-code exchange was rejected', {
        status: response.status,
        code: diagnosticCode,
        description: providerError.error_description?.slice(0, 700),
      });
      throw new ZiteError({
        code: 'UNAUTHORIZED',
        message: `Microsoft authorization-code exchange failed (${diagnosticCode}).`,
        userFacingMessage: `Microsoft sign-in couldn't finish (code ${diagnosticCode}). Please try again. If it happens again, share this code with the app owner.`,
      });
    }
    const token = await response.json() as { access_token?: string };
    if (!token.access_token) throw new ZiteError('UNAUTHORIZED', 'Microsoft did not return a sign-in token.');
    const identity = await requireHiringAdmin(token.access_token);
    return { accessToken: token.access_token, email: identity.email, name: identity.name };
  });

export const checkOpportunitiesMicrosoftSession = publicFn({ method: 'POST', description: 'Rechecks Microsoft identity and active hiring administrator access' })
  .validator(z.object({ accessToken: z.string().min(1).max(10000) }))
  .handler(async ({ data }) => requireHiringAdmin(data.accessToken));
