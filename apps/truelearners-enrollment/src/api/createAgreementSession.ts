import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';

const schema = z.object({ guardianName: z.string().trim().min(2).max(120), learners: z.array(z.object({ id: z.string().min(1).max(80), name: z.string().trim().min(2).max(160) })).min(1).max(20) });
function token() { const bytes = crypto.getRandomValues(new Uint8Array(32)); return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''); }

export default createEndpoint({
  description: 'Creates a short-lived QR signing session for a family agreement',
  authenticated: true,
  inputSchema: schema,
  outputSchema: z.object({ token: z.string(), expiresAt: z.string() }),
  execute: async ({ input }) => {
    const data = schema.parse(input);
    const expired = await zite.agreementSigningSessions.findAll({ filters: { expiresAt: { lt: new Date().toISOString() } }, limit: 100 });
    await Promise.all(expired.records.map(row => zite.agreementSigningSessions.delete({ id: row.id })));
    const sessionToken = token();
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    await zite.agreementSigningSessions.create({ record: {
      sessionName: `${data.guardianName} · Agreement signing`, sessionToken,
      learnerName: data.learners.map(item => item.name).join(', '), learnerDetails: JSON.stringify(data.learners),
      studentSignatures: null, guardianName: data.guardianName, guardianSignature: null,
      status: 'Pending', expiresAt,
    } });
    return { token: sessionToken, expiresAt };
  },
});
