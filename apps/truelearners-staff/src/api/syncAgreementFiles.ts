import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';
import { requireStaff, withEntraToken } from '../lib/staffAccess';
import { copyAgreementToOneDrive } from '../lib/onedriveAgreements';
import { reportSystemIssue } from '../lib/issueReporter';
const schema = withEntraToken(z.object({ offset: z.number().int().min(0).default(0) }));
export default createEndpoint({
  description: 'Copies existing signed student agreements to the TrueLearners OneDrive folder',
  inputSchema: schema,
  outputSchema: z.object({ scanned: z.number(), synced: z.number(), failed: z.number(), nextOffset: z.number(), hasMore: z.boolean(), errors: z.array(z.string()) }),
  execute: async ({ input }) => {
    const staff = await requireStaff(input.entraToken); if (!staff.isAdmin) throw new Error('Only administrators can sync agreement files.');
    const data = schema.parse(input); const page = await zite.learners.findAll({ limit: 50, offset: data.offset });
    const courses = await zite.courses.findAll({ limit: 2000 }); const names = new Map(courses.records.map(row => [row.id, row.courseName ?? 'Course']));
    let synced = 0, failed = 0; const errors: string[] = [];
    for (const learner of page.records) {
      const hasAgreement = (learner.studentFiles ?? []).some(file => /signed-agreement/i.test(file.filename || file.originalName || ''));
      if (!hasAgreement || learner.agreementOneDriveLink) continue;
      try {
        const courseName = Array.isArray(learner.course) ? names.get(learner.course[0]) ?? 'Course' : names.get(learner.course ?? '') ?? 'Course';
        const result = await copyAgreementToOneDrive(learner, courseName);
        await zite.learners.update({ id: learner.id, record: { agreementOneDriveLink: result.url, agreementSyncedAt: new Date().toISOString() } }); synced++;
      } catch (error) {
        failed++; const message = error instanceof Error ? error.message : 'OneDrive sync failed.'; errors.push(`${learner.learnerName ?? learner.id}: ${message}`);
        await reportSystemIssue('Agreement PDF could not be copied to OneDrive', 'OneDrive sync', `${learner.learnerName ?? learner.id}: ${message}`, learner.id);
      }
    }
    await zite.auditLogs.create({ record: { action: 'Synced signed agreements to OneDrive', category: 'Student', entityType: 'Agreement files', entityId: null, details: `${synced} copied, ${failed} failed in batch starting at ${data.offset}`, actor: null, actorEmail: staff.email } });
    return { scanned: page.records.length, synced, failed, nextOffset: data.offset + page.records.length, hasMore: page.hasMore, errors: errors.slice(0, 10) };
  },
});
