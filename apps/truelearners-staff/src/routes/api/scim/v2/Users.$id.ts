import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { deleteScimUser, getScimUser, updateScimUser } from '../../../../lib/scim.server';

export const Route = createFileRoute('/api/scim/v2/Users/$id')({
  staticData: { description: 'Reads, updates, or deactivates one TrueLearners Staff Portal SCIM user' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async ({ request, params }) => getScimUser(request, params.id),
      PUT: async ({ request, params }) => updateScimUser(request, params.id, false),
      PATCH: async ({ request, params }) => updateScimUser(request, params.id, true),
      DELETE: async ({ request, params }) => deleteScimUser(request, params.id),
    },
  },
});
