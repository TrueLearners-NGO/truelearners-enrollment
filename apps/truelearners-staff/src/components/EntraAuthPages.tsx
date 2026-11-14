import { useEffect, useState } from 'react';
import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';
import { runPopupRelay } from '@azure/msal-browser/popup-relay';
import { Button } from '@project/components/ui/button';

export function EntraRedirectBridge() {
  useEffect(() => {
    broadcastResponseToMainFrame().catch(error => console.error('Could not return Microsoft sign-in to the staff portal:', error));
  }, []);
  return <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground"><p>Finishing Microsoft sign-in…</p></main>;
}

export function EntraPopupRelay() {
  const [error, setError] = useState('');
  const continueToMicrosoft = () => {
    setError('');
    try {
      runPopupRelay({ allowedAuthorityOrigins: ['https://login.microsoftonline.com'] });
    } catch (err) {
      console.error('Could not relay Microsoft sign-in to the staff portal:', err);
      setError('Could not open Microsoft sign-in. Allow pop-ups for this site and try again.');
    }
  };
  return <main className="grid min-h-screen place-items-center bg-background p-6 text-foreground"><section className="w-full max-w-sm space-y-4 text-center"><p>Continue securely to Microsoft to finish signing in.</p><Button onClick={continueToMicrosoft}>Continue to Microsoft</Button>{error && <p role="alert" className="text-sm text-destructive">{error}</p>}</section></main>;
}
