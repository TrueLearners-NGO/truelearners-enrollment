import { z } from 'zod/v3';
import { publicFn } from 'zitejs/start';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export const getCommunicationData = publicFn({
  method: 'POST',
  description: 'Loads reusable communication templates and sent-message history',
})
  .validator(withEntraToken(z.object({})))
  .handler(async ({ data: input }): Promise<any> => {
    await requireStaff(input.entraToken);
    const [templates, messages] = await Promise.all([
      zite.communicationTemplates.findAll({ sort: [{ field: 'updatedAt', direction: 'desc' }], limit: 200 }),
      zite.sentMessages.findAll({ sort: [{ field: 'sentAt', direction: 'desc' }], limit: 100 }),
    ]);
    return { templates: templates.records, messages: messages.records };
  });
