import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff, withEntraToken } from '../lib/staffAccess';

export const getAuditLogs = publicFn({
  method: 'POST',
  description: 'Lists recent staff access and administrative change history',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }): Promise<any> => {
    await requireStaff(input.entraToken);
    const result = await zite.auditLogs.findAll({ sort: [{ field: 'occurredAt', direction: 'desc' }], limit: 500 });
    return { logs: result.records.map(row => ({ ...row, actorName: row.actorEmail ?? 'Staff member' })) };
  });
