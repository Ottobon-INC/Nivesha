export function formatINR(val?: number | null): string {
  if (val === undefined || val === null || isNaN(val)) return 'Unspecified';
  if (val === 0) return '₹0';
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  const short = (n: number) => String(Number(n.toFixed(2)));
  // Rounded first: ₹99,99,999 is ₹1 Cr, not "₹100 Lakh"
  if (Number((abs / 100000).toFixed(2)) >= 100) return `${sign}₹${Number(short(abs / 10000000)).toLocaleString('en-IN')} Cr`;
  if (abs >= 100000) return `${sign}₹${short(abs / 100000)} Lakh`;
  return `${sign}₹${abs.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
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
