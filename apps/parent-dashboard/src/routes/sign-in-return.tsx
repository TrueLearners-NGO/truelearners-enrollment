import { createFileRoute } from '@tanstack/react-router';
import { useEffect } from 'react';
import { LoaderCircle } from 'lucide-react';

export const Route = createFileRoute('/sign-in-return')({ component: SignInReturn });
function SignInReturn() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const message = { code: params.get('code') ?? '', state: params.get('state') ?? '', error: params.get('error_description') ?? params.get('error') ?? '' };
    window.opener?.postMessage({ ...message, type: 'truelearners-opportunities-auth' }, window.location.origin);
    window.opener?.postMessage({ ...message, type: 'truelearners-admin-auth' }, window.location.origin);
    window.setTimeout(() => window.close(), 250);
  }, []);
  return <main className="grid min-h-screen place-items-center bg-background p-6"><div className="text-center text-muted-foreground"><LoaderCircle className="mx-auto mb-3 h-7 w-7 animate-spin text-primary"/><p>Returning securely to TrueLearners Opportunities…</p></div></main>;
}
