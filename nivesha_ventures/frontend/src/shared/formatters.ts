export function formatINR(val?: number | null): string {
  if (val === undefined || val === null || isNaN(val)) return 'Unspecified';
  if (val === 0) return '₹0';
  if (val >= 10000000) {
    const cr = val / 10000000;
    return `₹${cr.toFixed(cr % 1 === 0 ? 0 : 2)} Cr`;
  }
  if (val >= 100000) {
    const lk = val / 100000;
    return `₹${lk.toFixed(lk % 1 === 0 ? 0 : 2)} Lakh`;
  }
  return `₹${val.toLocaleString('en-IN')}`;
}

export function formatDate(dateStr?: string | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const SYSTEM_NOTES: Array<[RegExp, string]> = [
  [/Missing investment ticket range \([^)]*\)/g, 'Smallest and largest amount per investor not added yet'],
  [/Missing minimum investment ticket \([^)]*\)/g, 'Smallest amount per investor not added yet'],
  [/Missing maximum investment ticket \([^)]*\)/g, 'Largest amount per investor not added yet'],
  [/Not yet provided in canonical record\./g, 'Not added yet.'],
  [/Ticket Range: Not configured/g, 'Amount per investor: not added yet'],
  [/\(Need Guidance\)/g, '(type of deal not decided yet)'],
];

/** The server's own notes, in words a founder or investor understands. */
export function plainNote(text: string): string {
  return SYSTEM_NOTES.reduce((out, [pattern, words]) => out.replace(pattern, words), text);
}
