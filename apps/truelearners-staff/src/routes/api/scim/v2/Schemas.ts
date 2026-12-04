import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { scimSchemas } from '../../../../lib/scim.server';

export const Route = createFileRoute('/api/scim/v2/Schemas')({
  staticData: { description: 'Publishes the SCIM user schema for Okta import' },
  server: { middleware: [anyone], handlers: { GET: async ({ request }) => scimSchemas(request) } },
});
