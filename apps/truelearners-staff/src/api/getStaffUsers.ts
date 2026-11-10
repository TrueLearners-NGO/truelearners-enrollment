import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, STAFF_APP_ID } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Lists staff who can be assigned to courses',
  inputSchema: z.object({}),
  outputSchema: z.object({ users: z.array(z.object({ id: z.string(), name: z.string(), email: z.string() })), isAdmin: z.boolean() }),
  execute: async ({ context }) => {
    const current = requireStaff(context);
    const result = await zite.auth.findAllUsers({ appIds: [STAFF_APP_ID], limit: 200, sort: [{ field: 'email', direction: 'asc' }] });
    return { users: result.records.filter(u => u.email.toLowerCase().endsWith('@truelearners.org')).map(u => ({ id: u.id, name: u.name || u.email, email: u.email })), isAdmin: current.isAdmin };
  },
});
