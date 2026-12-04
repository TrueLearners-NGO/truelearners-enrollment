import { useEffect, useState } from 'react';
import { Button } from '@project/components/ui/button';

export function OktaRedirectBridge() {
  const [message, setMessage] = useState('Returning to the Staff Portal…');
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const payload = {
      type: 'truelearners-okta-callback',
      code: params.get('code'),
      state: params.get('state'),
      error: params.get('error'),
      errorDescription: params.get('error_description'),
    };
    if (window.opener && window.opener !== window) {
      window.opener.postMessage(payload, window.location.origin);
      window.close();
    } else {
      setMessage('This sign-in page was opened without its original window. Close it and start again from the Staff Portal.');
    }
  }, []);
  return <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground"><p>{message}</p></main>;
}

export function OktaLogoutBridge() {
  const [message, setMessage] = useState('Signing out…');
  useEffect(() => {
    const state = new URLSearchParams(window.location.search).get('state');
    if (window.opener && window.opener !== window) {
      window.opener.postMessage({ type: 'truelearners-okta-logout', state }, window.location.origin);
      window.close();
    } else {
      setMessage('You are signed out. You can close this window.');
    }
  }, []);
  return <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground"><section className="space-y-4 text-center"><p>{message}</p><Button variant="outline" onClick={() => window.close()}>Close window</Button></section></main>;
}
