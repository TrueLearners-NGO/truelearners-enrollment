// The client ID is public and is issued when the Okta SPA integration is created.
// Fill this in after registering the callback URI shown in the setup instructions.
export const OKTA_ISSUER = 'https://truelearners.okta.com';
export const OKTA_CLIENT_ID = '';
export const OKTA_AUTHORIZE_ENDPOINT = `${OKTA_ISSUER}/oauth2/v1/authorize`;
export const OKTA_TOKEN_ENDPOINT = `${OKTA_ISSUER}/oauth2/v1/token`;
export const OKTA_LOGOUT_ENDPOINT = `${OKTA_ISSUER}/oauth2/v1/logout`;
export const OKTA_SCOPES = ['openid', 'profile', 'email'];
