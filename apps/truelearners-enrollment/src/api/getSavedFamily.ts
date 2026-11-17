import { z } from 'zod';
import { createEndpoint } from 'zitejs/backend';
import { zite } from 'zitejs/db';

const outputSchema = z.object({ family: z.object({ guardianName: z.string(), familyEmail: z.string(), phone: z.string(), learners: z.array(z.object({ firstName: z.string(), lastName: z.string(), email: z.string(), grade: z.string() })) }).nullable() });
function nextGrade(value?: string) {
  const text = (value ?? '').trim().toLowerCase();
  if (text === 'kindergarten' || text === 'k') return 'Grade 1';
  const match = text.match(/^(?:grade\s*)?(\d{1,2})/);
  if (!match) return '';
  return `Grade ${Math.min(12, Number(match[1]) + 1)}`;
}
export default createEndpoint({
  description: 'Loads a returning family profile for next year’s enrollment',
  authenticated: true,
  inputSchema: z.object({}),
  outputSchema,
  execute: async ({ context }) => {
    const familyAccount = context.user?.id;
    if (!familyAccount) return { family: null };
    const records = await zite.enrollments.findAll({ filters: { familyAccount }, sort: [{ field: 'submittedAt', direction: 'desc' }], limit: 10 });
    const latest = records.records.find(row => row.status !== 'Cancelled') ?? (await zite.enrollments.findAll({ sort: [{ field: 'submittedAt', direction: 'desc' }], limit: 2000 })).records.find(row => row.status !== 'Cancelled' && row.familyEmail?.trim().toLowerCase() === context.user.email.trim().toLowerCase());
    if (!latest) return { family: null };
    const learners = await zite.learners.findAll({ filters: { enrollment: latest.id }, limit: 100 });
    const names = new Set<string>();
    const children = learners.records.filter(row => {
      const key = `${row.firstName ?? ''}|${row.lastName ?? ''}`;
      if (names.has(key)) return false;
      names.add(key); return true;
    }).map(row => ({ firstName: row.firstName ?? '', lastName: row.lastName ?? '', email: row.learnerEmail ?? '', grade: nextGrade(row.grade) }));
    return { family: { guardianName: latest.guardianName ?? '', familyEmail: latest.familyEmail ?? context.user.email, phone: latest.phone ?? '', learners: children } };
  },
});
