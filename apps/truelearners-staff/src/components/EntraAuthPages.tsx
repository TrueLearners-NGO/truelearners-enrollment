import { useEffect } from 'react';
import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';
import { runPopupRelay } from '@azure/msal-browser/popup-relay';

export function EntraRedirectBridge() {
  useEffect(() => {
    broadcastResponseToMainFrame().catch(error => console.error('Could not return Microsoft sign-in to the staff portal:', error));
  }, []);
  return <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground"><p>Finishing Microsoft sign-in…</p></main>;
}

export function EntraPopupRelay() {
  useEffect(() => {
    try {
      runPopupRelay({ allowedAuthorityOrigins: ['https://login.microsoftonline.com'] });
    } catch (error) {
      console.error('Could not relay Microsoft sign-in to the staff portal:', error);
    }
  }, []);
  return <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground"><p>Connecting securely to Microsoft…</p></main>;
}
