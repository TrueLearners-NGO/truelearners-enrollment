import { createFileRoute } from '@tanstack/react-router';
import { EntraRedirectBridge } from '../components/EntraAuthPages';

export const Route = createFileRoute('/redirect.html')({
  ssr: false,
  component: EntraRedirectBridge,
});
