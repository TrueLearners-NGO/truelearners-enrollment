import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

const schema = withEntraToken(z.object({ id: z.string().optional(), templateName: z.string().trim().min(1).max(100), subject: z.string().trim().min(1).max(200), body: z.string().trim().min(1).max(10000), audience: z.enum(['All families', 'Course families', 'Individual']) }));
export default createEndpoint({
  description: 'Creates or updates a reusable family communication template',
  inputSchema: schema,
  outputSchema: z.object({ id: z.string() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = schema.parse(input);
    const record = { templateName: data.templateName, subject: data.subject, body: data.body, audience: data.audience, updatedBy: null, updatedByEmail: staff.email };
    if (data.id) {
      const existing = await zite.communicationTemplates.findOne({ id: data.id });
      if (!existing) throw new Error('Template not found. Refresh and try again.');
      await zite.communicationTemplates.update({ id: data.id, record });
      await zite.auditLogs.create({ record: { action: 'Updated communication template', category: 'Communication', entityType: 'Communication Template', entityId: data.id, details: data.templateName, actor: null, actorEmail: staff.email } });
      return { id: data.id };
    }
    const created = await zite.communicationTemplates.create({ record });
    await zite.auditLogs.create({ record: { action: 'Created communication template', category: 'Communication', entityType: 'Communication Template', entityId: created.id, details: data.templateName, actor: null, actorEmail: staff.email } });
    return { id: created.id };
  },
});
