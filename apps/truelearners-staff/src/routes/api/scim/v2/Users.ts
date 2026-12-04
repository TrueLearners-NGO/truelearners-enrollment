import { createFileRoute } from '@tanstack/react-router';
import { anyone } from 'zitejs/start';
import { createScimUser, listScimUsers } from '../../../../lib/scim.server';

export const Route = createFileRoute('/api/scim/v2/Users')({
  staticData: { description: 'Lists and provisions TrueLearners Staff Portal users through SCIM' },
  server: {
    middleware: [anyone],
    handlers: {
      GET: async ({ request }) => listScimUsers(request),
      POST: async ({ request }) => createScimUser(request),
    },
  },
});
