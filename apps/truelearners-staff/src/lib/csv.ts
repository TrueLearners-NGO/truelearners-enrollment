export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && char === ',') { row.push(cell); cell = ''; }
    else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); if (row.some(value => value.trim())) rows.push(row); }
  const headers = (rows.shift() ?? []).map(value => value.trim().toLowerCase());
  return rows.map(values => Object.fromEntries(headers.map((header, i) => [header, (values[i] ?? '').trim()])));
}
export const CSV_HEADERS = ['child_first_name','child_last_name','child_email','child_dob','child_gender','child_grade','child_age','parent_first_name','parent_last_name','parent_email','emergency_contact_name','emergency_contact_phone','selected_classes','agreement_signed'];
export function downloadCsvTemplate() {
  const blob = new Blob([CSV_HEADERS.join(',') + '\n'], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob); const link = document.createElement('a');
  link.href = url; link.download = 'truelearners-registration-template.csv'; link.click(); URL.revokeObjectURL(url);
}
