import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff , withEntraToken} from '../lib/staffAccess';

export default createEndpoint({
  description: 'Updates a family registration status and staff notes',
  inputSchema: withEntraToken(z.object({ enrollmentId: z.string(), status: z.enum(['New', 'Contacted', 'Enrolled', 'Cancelled']), staffNotes: z.string().optional() })),
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken);
    const data = z.object({ enrollmentId: z.string().min(1), status: z.enum(['New', 'Contacted', 'Enrolled', 'Cancelled']), staffNotes: z.string().optional() }).parse(input);
    const enrollment = await zite.enrollments.findOne({ id: data.enrollmentId });
    if (!enrollment) throw new Error('Registration not found. Refresh the list and try again.');
    const details = `Status: ${enrollment.status ?? ''} → ${data.status}; staff notes updated`;
    await zite.enrollments.update({ id: data.enrollmentId, record: { status: data.status, staffNotes: data.staffNotes ?? '' } });
    if (enrollment.status !== data.status || (data.staffNotes !== undefined && data.staffNotes !== enrollment.staffNotes)) {
      await zite.auditLogs.create({ record: { action: data.status === 'Enrolled' && enrollment.status !== 'Enrolled' ? 'Approved application' : enrollment.status !== data.status ? 'Updated application status' : 'Updated application notes', category: 'Application', entityType: 'Enrollment', entityId: data.enrollmentId, details, actor: null, actorEmail: staff.email } });
    }
    return { success: true };
  },
});
