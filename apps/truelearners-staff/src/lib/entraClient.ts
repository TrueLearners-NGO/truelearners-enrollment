import { useEffect, useState } from 'react';
import type { AccountInfo, PublicClientApplication } from '@azure/msal-browser';
import { ENTRA_CLIENT_ID, ENTRA_SCOPES, ENTRA_TENANT_ID } from './entraConfig';
import { OKTA_AUTHORIZE_ENDPOINT, OKTA_CLIENT_ID, OKTA_ISSUER, OKTA_LOGOUT_ENDPOINT, OKTA_SCOPES, OKTA_TOKEN_ENDPOINT } from './oktaConfig';

export type EntraUser = { email: string; name: string; objectId: string };
const authority = `https://login.microsoftonline.com/${ENTRA_TENANT_ID}`;
const PROVIDER_KEY = 'truelearners-auth-provider';
const OKTA_TOKEN_KEY = 'truelearners-okta-id-token';
let client: PublicClientApplication | undefined;
let ready: Promise<void> | undefined;

async function getClient() {
  if (!client) {
    const { PublicClientApplication } = await import('@azure/msal-browser');
    const origin = window.location.origin;
    const redirectUri = `${origin}/redirect.html`;
    const auth = { clientId: ENTRA_CLIENT_ID, authority, redirectUri, postLogoutRedirectUri: redirectUri, ...(window.self !== window.top ? { popupRelayUri: `${origin}/popup-relay.html` } : {}) };
    client = new PublicClientApplication({ auth, cache: { cacheLocation: 'sessionStorage' } });
  }
  return client;
}
async function initialize() {
  const app = await getClient();
  if (!ready) ready = app.initialize().then(async () => {
    const result = await app.handleRedirectPromise();
    if (result?.account) app.setActiveAccount(result.account);
    if (!app.getActiveAccount() && app.getAllAccounts()[0]) app.setActiveAccount(app.getAllAccounts()[0]);
  });
  await ready;
}
function userFromAccount(account: AccountInfo): EntraUser {
  const claims = account.idTokenClaims as Record<string, unknown> | undefined;
  return { email: String(claims?.preferred_username ?? claims?.email ?? account.username ?? '').trim().toLowerCase(), name: String(claims?.name ?? account.name ?? account.username ?? ''), objectId: String(claims?.oid ?? account.localAccountId ?? '') };
}
function decodeJwt(token: string) {
  const part = token.split('.')[1];
  if (!part) throw new Error('The Okta identity token is malformed.');
  const bytes = Uint8Array.from(atob(part.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}
function userFromOktaToken(token: string): EntraUser {
  const claims = decodeJwt(token);
  const email = String(claims.email ?? '').trim().toLowerCase();
  if (claims.iss !== OKTA_ISSUER || claims.email_verified !== true || !email) throw new Error('Okta must return a verified email address for staff sign-in.');
  return { email, name: String(claims.name ?? email), objectId: String(claims.sub ?? '') };
}
function clearOktaSession() {
  sessionStorage.removeItem(OKTA_TOKEN_KEY);
  if (sessionStorage.getItem(PROVIDER_KEY) === 'okta') sessionStorage.removeItem(PROVIDER_KEY);
}
function randomValue(size = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
async function challengeFor(verifier: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function currentEntraUser() {
  if (sessionStorage.getItem(PROVIDER_KEY) === 'okta') {
    const token = sessionStorage.getItem(OKTA_TOKEN_KEY);
    if (token) {
      try {
        const claims = decodeJwt(token);
        if (Number(claims.exp ?? 0) > Date.now() / 1000 + 30) return userFromOktaToken(token);
      } catch { /* An expired or malformed token is treated as signed out. */ }
    }
    clearOktaSession();
  }
  await initialize();
  const account = (await getClient()).getActiveAccount();
  return account ? userFromAccount(account) : null;
}

export async function signInWithEntra(email: string) {
  await initialize();
  const result = await (await getClient()).loginPopup({ authority, loginHint: email.trim(), prompt: 'select_account', scopes: ENTRA_SCOPES });
  if (!result.account || !result.idToken) throw new Error('Microsoft sign-in did not return an identity token.');
  (await getClient()).setActiveAccount(result.account);
  sessionStorage.setItem(PROVIDER_KEY, 'microsoft');
  return userFromAccount(result.account);
}

export async function signInWithOkta(email: string) {
  if (!OKTA_CLIENT_ID) throw new Error('Okta sign-in is ready for setup, but the Client ID from your Okta SPA app has not been added yet.');
  const popup = window.open('about:blank', 'truelearners-okta-signin', 'popup,width=520,height=680');
  if (!popup) throw new Error('Allow pop-ups for the Staff Portal, then try Okta sign-in again.');
  const state = randomValue();
  const nonce = randomValue();
  const verifier = randomValue(48);
  const redirectUri = `${window.location.origin}/okta-callback.html`;
  try {
    const challenge = await challengeFor(verifier);
    const authorize = new URL(OKTA_AUTHORIZE_ENDPOINT);
    authorize.search = new URLSearchParams({
      client_id: OKTA_CLIENT_ID,
      response_type: 'code',
      response_mode: 'query',
      scope: OKTA_SCOPES.join(' '),
      redirect_uri: redirectUri,
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      login_hint: email.trim(),
    }).toString();
    popup.location.replace(authorize.toString());

    const code = await new Promise<string>((resolve, reject) => {
      const finish = () => { window.removeEventListener('message', receive); window.clearInterval(watch); window.clearTimeout(timeout); };
      const receive = (event: MessageEvent) => {
        if (event.origin !== window.location.origin || event.source !== popup || event.data?.type !== 'truelearners-okta-callback') return;
        finish();
        if (event.data.state !== state) return reject(new Error('Okta sign-in state did not match. Start sign-in again.'));
        if (event.data.error) return reject(new Error(String(event.data.errorDescription || 'Okta sign-in was not completed.')));
        if (typeof event.data.code !== 'string') return reject(new Error('Okta did not return an authorization code.'));
        resolve(event.data.code);
      };
      window.addEventListener('message', receive);
      const watch = window.setInterval(() => { if (popup.closed) { finish(); reject(new Error('Okta sign-in was closed before it finished.')); } }, 500);
      const timeout = window.setTimeout(() => { finish(); popup.close(); reject(new Error('Okta sign-in timed out. Try again.')); }, 180_000);
    });

    const tokenResponse = await fetch(OKTA_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: OKTA_CLIENT_ID, redirect_uri: redirectUri, code, code_verifier: verifier }),
    });
    const tokenData = await tokenResponse.json() as { id_token?: string; error_description?: string };
    if (!tokenResponse.ok || !tokenData.id_token) throw new Error(tokenData.error_description || 'Okta did not return an identity token.');
    const claims = decodeJwt(tokenData.id_token);
    if (claims.nonce !== nonce || Number(claims.exp ?? 0) <= Date.now() / 1000 || claims.aud !== OKTA_CLIENT_ID) throw new Error('Okta identity verification failed. Start sign-in again.');
    const user = userFromOktaToken(tokenData.id_token);
    sessionStorage.setItem(OKTA_TOKEN_KEY, tokenData.id_token);
    sessionStorage.setItem(PROVIDER_KEY, 'okta');
    return user;
  } catch (error) {
    popup.close();
    throw error;
  }
}

export async function getEntraToken() {
  if (sessionStorage.getItem(PROVIDER_KEY) === 'okta') {
    const token = sessionStorage.getItem(OKTA_TOKEN_KEY);
    if (!token || Number(decodeJwt(token).exp ?? 0) <= Date.now() / 1000 + 30) {
      clearOktaSession();
      throw new Error('Your Okta session expired. Sign in again.');
    }
    return token;
  }
  await initialize();
  const app = await getClient();
  const account = app.getActiveAccount();
  if (!account) throw new Error('Sign in with Microsoft or Okta to continue.');
  try {
    const result = await app.acquireTokenSilent({ account, scopes: ENTRA_SCOPES });
    if (!result.idToken) throw new Error('Microsoft did not return an identity token.');
    return result.idToken;
  } catch {
    throw new Error('Your Microsoft session needs attention. Sign out and sign in again.');
  }
}

export async function signOutOfEntra() {
  if (sessionStorage.getItem(PROVIDER_KEY) === 'okta') {
    const token = sessionStorage.getItem(OKTA_TOKEN_KEY);
    const popup = window.open('about:blank', 'truelearners-okta-signout', 'popup,width=520,height=620');
    clearOktaSession();
    if (token && popup && OKTA_CLIENT_ID) {
      const state = randomValue();
      const postLogoutUri = `${window.location.origin}/okta-logout.html`;
      const logout = new URL(OKTA_LOGOUT_ENDPOINT);
      logout.search = new URLSearchParams({ client_id: OKTA_CLIENT_ID, id_token_hint: token, post_logout_redirect_uri: postLogoutUri, state }).toString();
      popup.location.replace(logout.toString());
    } else popup?.close();
    return;
  }
  await initialize();
  const app = await getClient();
  const account = app.getActiveAccount();
  app.setActiveAccount(null);
  sessionStorage.removeItem(PROVIDER_KEY);
  if (account) await app.logoutPopup({ account, mainWindowRedirectUri: window.location.origin });
}

export function useEntraAuth() {
  const [user, setUser] = useState<EntraUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  useEffect(() => { currentEntraUser().then(setUser).catch(() => setUser(null)).finally(() => setIsLoading(false)); }, []);
  const login = async (email: string) => { setIsBusy(true); try { const signedIn = await signInWithEntra(email); setUser(signedIn); return signedIn; } finally { setIsBusy(false); } };
  const loginOkta = async (email: string) => { setIsBusy(true); try { const signedIn = await signInWithOkta(email); setUser(signedIn); return signedIn; } finally { setIsBusy(false); } };
  const logout = async () => { setIsBusy(true); try { await signOutOfEntra(); setUser(null); } finally { setIsBusy(false); } };
  return { user, isLoading, isBusy, login, loginOkta, logout };
}
