import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';

const signature = z.string().regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/).max(1_000_000);
const schema = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), guardianSignature: signature, studentSignatures: z.array(z.object({ id: z.string().min(1), name: z.string().trim().min(2).max(160), signature })).min(1).max(20) });
export default createEndpoint({
  description: 'Saves student and guardian signatures from a QR agreement session',
  inputSchema: schema,
  outputSchema: z.object({ success: z.boolean() }),
  execute: async ({ input }) => {
    const data = schema.parse(input);
    const row = await zite.agreementSigningSessions.findOne({ filters: { sessionToken: data.token } });
    if (!row || !row.expiresAt || Date.parse(row.expiresAt) <= Date.now()) throw new Error('This signing link has expired. Return to the enrollment form and create a new QR code.');
    if (row.status === 'Complete') throw new Error('This agreement has already been signed. Return to the enrollment form.');
    let expected: Array<{ id: string; name: string }>;
    try { expected = JSON.parse(row.learnerDetails || '[]'); } catch { throw new Error('This signing session is invalid. Please return to the enrollment form.'); }
    if (expected.length !== data.studentSignatures.length || expected.some((learner, index) => learner.id !== data.studentSignatures[index].id || learner.name !== data.studentSignatures[index].name)) throw new Error('The learner list changed. Please return to the enrollment form and create a new QR code.');
    await zite.agreementSigningSessions.update({ id: row.id, record: { guardianSignature: data.guardianSignature, studentSignatures: JSON.stringify(data.studentSignatures), status: 'Complete', signedAt: new Date().toISOString() } });
    return { success: true };
  },
});
