import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';

const schema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) });
const output = z.object({ guardianName: z.string(), learners: z.array(z.object({ id: z.string(), name: z.string() })), complete: z.boolean(), guardianSignature: z.string().optional(), studentSignatures: z.array(z.object({ id: z.string(), name: z.string(), signature: z.string() })).optional(), signedAt: z.string().optional() });
export default createEndpoint({
  description: 'Checks the status of a family QR agreement signing session',
  inputSchema: schema,
  outputSchema: output,
  execute: async ({ input }) => {
    const data = schema.parse(input);
    const row = await zite.agreementSigningSessions.findOne({ filters: { sessionToken: data.token } });
    if (!row || !row.expiresAt || Date.parse(row.expiresAt) <= Date.now()) throw new Error('This signing link has expired. Return to the enrollment form and create a new QR code.');
    let learners: Array<{ id: string; name: string }>;
    try { learners = JSON.parse(row.learnerDetails || '[]'); } catch { throw new Error('This signing session is invalid. Please create a new QR code.'); }
    let studentSignatures: Array<{ id: string; name: string; signature: string }> | undefined;
    if (row.status === 'Complete') {
      try { studentSignatures = JSON.parse(row.studentSignatures || '[]'); } catch { studentSignatures = []; }
    }
    return { guardianName: row.guardianName ?? '', learners, complete: row.status === 'Complete', ...(row.guardianSignature ? { guardianSignature: row.guardianSignature } : {}), ...(studentSignatures ? { studentSignatures } : {}), ...(row.signedAt ? { signedAt: row.signedAt } : {}) };
  },
});
