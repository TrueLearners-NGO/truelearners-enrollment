import { createFileRoute } from '@tanstack/react-router';
import { OktaLogoutBridge } from '../components/OktaAuthPages';

export const Route = createFileRoute('/okta-logout.html')({ ssr: false, component: OktaLogoutBridge });
