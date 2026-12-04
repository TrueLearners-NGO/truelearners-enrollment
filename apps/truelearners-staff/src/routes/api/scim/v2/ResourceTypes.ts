import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { scimResourceTypes } from '../../../../lib/scim.server';

export const Route = createFileRoute('/api/scim/v2/ResourceTypes')({
  staticData: { description: 'Lists SCIM resource types supported by the Staff Portal' },
  server: { middleware: [anyone], handlers: { GET: async ({ request }) => scimResourceTypes(request) } },
});
