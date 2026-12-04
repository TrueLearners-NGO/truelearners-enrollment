import { createFileRoute } from '@tanstack/react-router';
import { OktaRedirectBridge } from '../components/OktaAuthPages';

export const Route = createFileRoute('/okta-callback.html')({ ssr: false, component: OktaRedirectBridge });
