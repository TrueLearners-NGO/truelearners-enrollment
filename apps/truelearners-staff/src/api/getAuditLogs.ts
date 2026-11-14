import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, withEntraToken } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Lists recent staff access and administrative change history',
  inputSchema: withEntraToken(z.object({})),
  outputSchema: z.object({ logs: z.array(z.any()) }),
  execute: async ({ input }) => {
    await requireStaff(input.entraToken);
    const result = await zite.auditLogs.findAll({ sort: [{ field: 'occurredAt', direction: 'desc' }], limit: 500 });
    return { logs: result.records.map(row => ({ ...row, actorName: row.actorEmail ?? 'Staff member' })) };
  },
});
