import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requirePortalIdentity } from '../lib/portalAccess';
import { reportIssue } from '../lib/reportIssue';
const phoneSchema = z.string().trim().max(40).refine(value => !value || (/^\+?[\d\s().-]{7,40}$/.test(value) && (value.match(/\d/g)?.length ?? 0) >= 7), 'Enter a valid phone number.');
const schema = z.object({ sessionToken: z.string().optional(), guardianName: z.string().trim().min(2).max(120), phone: phoneSchema, emergencyContactName: z.string().trim().max(120), emergencyContactPhone: phoneSchema });
export default createEndpoint({ description: 'Updates family contact details on active enrollment records', inputSchema: schema, outputSchema: z.object({ success: z.boolean() }), execute: async ({ input, context }) => {
  const data = schema.parse(input); const family = await requirePortalIdentity(context.user, data.sessionToken);
  try {
    await Promise.all(family.enrollments.map(row => zite.enrollments.update({ id: row.id, record: { guardianName: data.guardianName, phone: data.phone || null, emergencyContactName: data.emergencyContactName || null, emergencyContactPhone: data.emergencyContactPhone || null } })));
    await zite.auditLogs.create({ record: { action: 'Parent updated family contact details', category: 'Student', entityType: 'Enrollment', entityId: family.enrollments[0]?.id ?? null, details: `Updated family contact details for ${family.familyEmail}`, actor: null, actorEmail: family.familyEmail } });
    return { success: true };
  } catch (error) { await reportIssue({ title: 'Parent family details could not be saved', source: 'Parent portal', details: error instanceof Error ? error.message : 'Family details save failed.' }); throw new Error('Your changes could not be saved. Please try again.'); }
} });
