export type ParsedResume = { text: string; phone: string; linkedInUrl: string; skills: string[]; workHistory: string[]; links: string[] };

export async function extractResumeText(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.docx')) {
    const mammoth = await import('mammoth');
    const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return result.value.trim();
  }
  if (lower.endsWith('.pdf')) {
    const [pdfjs, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages: string[] = [];
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push(content.items.map(item => 'str' in item ? item.str : '').join(' '));
    }
    return pages.join('\n').trim();
  }
  throw new Error('Choose a PDF or DOCX resume.');
}

export function parseResume(text: string): ParsedResume {
  const clean = text.replace(/\u0000/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const phone = clean.match(/(?:\+?\d[\d().\s-]{7,}\d)/)?.[0]?.trim() ?? '';
  const links = [...new Set(clean.match(/https?:\/\/[^\s<>"')]+/gi) ?? [])].slice(0, 15);
  const linkedInUrl = links.find(url => /linkedin\.com\/(in|pub)\//i.test(url)) ?? clean.match(/(?:www\.)?linkedin\.com\/(?:in|pub)\/[\w-]+/i)?.[0] ?? '';
  const lines = clean.split('\n').map(line => line.trim()).filter(Boolean);
  const skillIndex = lines.findIndex(line => /^skills?\b/i.test(line));
  const skills = skillIndex >= 0 ? lines.slice(skillIndex + 1, skillIndex + 8).join(',').split(/[,|•·]/).map(item => item.trim()).filter(item => item.length > 1).slice(0, 30) : [];
  const workHistory = lines.filter(line => /\b(19|20)\d{2}\b/.test(line) || /\b(present|current)\b/i.test(line)).slice(0, 12);
  return { text: clean.slice(0, 60000), phone, linkedInUrl: /^https?:/i.test(linkedInUrl) ? linkedInUrl : linkedInUrl ? `https://${linkedInUrl}` : '', skills, workHistory, links };
}

export function suggestAnswer(questionLabel: string, profile: ParsedResume) {
  const label = questionLabel.toLowerCase();
  if (/phone|mobile|telephone/.test(label)) return profile.phone;
  if (/linkedin/.test(label)) return profile.linkedInUrl;
  if (/skill|technology|tech stack/.test(label)) return profile.skills.join(', ');
  if (/work history|work experience|employment|experience/.test(label)) return profile.workHistory.join('\n');
  if (/portfolio|website|personal site/.test(label)) return profile.links.find(link => !/linkedin\.com/i.test(link)) ?? '';
  return '';
}
