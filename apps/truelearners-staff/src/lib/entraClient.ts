import { useEffect, useState } from 'react';
import type { AccountInfo, PublicClientApplication } from '@azure/msal-browser';
import { ENTRA_CLIENT_ID, ENTRA_SCOPES, ENTRA_TENANT_ID } from './entraConfig';

export type EntraUser = { email: string; name: string; objectId: string };
const authority = `https://login.microsoftonline.com/${ENTRA_TENANT_ID}`;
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
  return {
    email: String(claims?.preferred_username ?? claims?.email ?? account.username ?? '').trim().toLowerCase(),
    name: String(claims?.name ?? account.name ?? account.username ?? ''),
    objectId: String(claims?.oid ?? account.localAccountId ?? ''),
  };
}

export async function currentEntraUser() {
  await initialize();
  const account = (await getClient()).getActiveAccount();
  return account ? userFromAccount(account) : null;
}

export async function signInWithEntra(email: string) {
  await initialize();
  const result = await (await getClient()).loginPopup({ authority, loginHint: email.trim(), prompt: 'select_account', scopes: ENTRA_SCOPES });
  if (!result.account || !result.idToken) throw new Error('Microsoft sign-in did not return an identity token.');
  (await getClient()).setActiveAccount(result.account);
  return userFromAccount(result.account);
}

export async function getEntraToken() {
  await initialize();
  const app = await getClient();
  const account = app.getActiveAccount();
  if (!account) throw new Error('Sign in with your TrueLearners Microsoft account to continue.');
  try {
    const result = await app.acquireTokenSilent({ account, scopes: ENTRA_SCOPES });
    if (!result.idToken) throw new Error('Microsoft did not return an identity token.');
    return result.idToken;
  } catch {
    throw new Error('Your Microsoft session needs attention. Sign out and sign in again.');
  }
}

export async function signOutOfEntra() {
  await initialize();
  const app = await getClient();
  const account = app.getActiveAccount();
  app.setActiveAccount(null);
  if (account) await app.logoutPopup({ account, mainWindowRedirectUri: window.location.origin });
}

export function useEntraAuth() {
  const [user, setUser] = useState<EntraUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  useEffect(() => { currentEntraUser().then(setUser).catch(() => setUser(null)).finally(() => setIsLoading(false)); }, []);
  const login = async (email: string) => { setIsBusy(true); try { const signedIn = await signInWithEntra(email); setUser(signedIn); return signedIn; } finally { setIsBusy(false); } };
  const logout = async () => { setIsBusy(true); try { await signOutOfEntra(); setUser(null); } finally { setIsBusy(false); } };
  return { user, isLoading, isBusy, login, logout };
}
