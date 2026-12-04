import { createFileRoute } from '@tanstack/react-router';
import { EntraPopupRelay } from '../components/EntraAuthPages';

export const Route = createFileRoute('/popup-relay.html')({
  ssr: false,
  component: EntraPopupRelay,
});
