import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff } from '../lib/staffAccess';

export default createEndpoint({
  description: 'Updates a family registration status and staff notes',
  inputSchema: z.object({ enrollmentId: z.string(), status: z.enum(['New', 'Contacted', 'Enrolled', 'Cancelled']), staffNotes: z.string().optional() }),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input, context }) => {
    requireStaff(context);
    const data = z.object({ enrollmentId: z.string().min(1), status: z.enum(['New', 'Contacted', 'Enrolled', 'Cancelled']), staffNotes: z.string().optional() }).parse(input);
    const enrollment = await zite.enrollments.findOne({ id: data.enrollmentId });
    if (!enrollment) throw new Error('Registration not found. Refresh the list and try again.');
    await zite.enrollments.update({ id: data.enrollmentId, record: { status: data.status, staffNotes: data.staffNotes ?? '' } });
    return { success: true };
  },
});
