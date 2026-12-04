import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { scimServiceProviderConfig } from '../../../../lib/scim.server';

export const Route = createFileRoute('/api/scim/v2/ServiceProviderConfig')({
  staticData: { description: 'Reports supported SCIM operations and bearer authentication' },
  server: { middleware: [anyone], handlers: { GET: async ({ request }) => scimServiceProviderConfig(request) } },
});
