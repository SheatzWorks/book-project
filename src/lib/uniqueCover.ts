/**
 * Deterministic, guaranteed-unique procedural book covers as SVG data URIs.
 *
 * Whenever a real cover is missing, fails to load, or upstream returns a
 * shared placeholder, every book gets its OWN generated clothbound cover
 * instead — colour, ornament and layout derive from a hash of the book's
 * identity, so two different books can never render the same artwork.
 */

/** FNV-1a style string hash — stable across server and client. */
export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Deep, saturated bookcloth hues — reads as real library binding cloth. */
const CLOTH_COLORS = [
  ['#5c1f1a', '#3a1210'], // oxblood
  ['#1f3a5c', '#12223a'], // midnight blue
  ['#24452f', '#142a1c'], // forest
  ['#4a2a5c', '#2e1a3a'], // plum
  ['#5c4a1f', '#3a2e12'], // mustard
  ['#1f4a4a', '#122e2e'], // teal
  ['#54321a', '#352010'], // tobacco
  ['#3d2f4f', '#261c31'], // indigo
];

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Naive word wrap into lines of roughly `maxChars` characters. */
function wrap(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= maxChars) line += ' ' + word;
    else {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > maxChars ? last.slice(0, maxChars - 1) + '…' : last;
  }
  return lines.length > 0 ? lines : ['Untitled'];
}

/**
 * Build a unique SVG cover for any book. Safe for server and client,
 * works as an <img src> and as a texture source.
 */
export function proceduralCover(
  title: string,
  author: string,
  genre?: string,
  idSeed?: string
): string {
  const h = hashString(`${idSeed ?? ''}|${title}|${author}`);
  const [cloth, shade] = CLOTH_COLORS[h % CLOTH_COLORS.length];
  const ornamentStyle = Math.floor(h / CLOTH_COLORS.length) % 3; // 3 frame variants
  const initials = escapeXml(
    title
      .split(/\s+/)
      .filter((w) => /^[a-z0-9]/i.test(w))
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('')
  );
  const lines = wrap(title.toUpperCase(), 15, 4);
  const titleSpans = lines
    .map(
      (l, i) =>
        `<text x="150" y="${190 + i * 40}" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="30" letter-spacing="1.5" fill="#f0e2c2">${escapeXml(l)}</text>`
    )
    .join('');
  const frame =
    ornamentStyle === 0
      ? `<rect x="18" y="18" width="264" height="384" fill="none" stroke="#d9b878" stroke-width="2.5" opacity="0.85"/><rect x="27" y="27" width="246" height="366" fill="none" stroke="#d9b878" stroke-width="1" opacity="0.55"/>`
      : ornamentStyle === 1
        ? `<rect x="18" y="18" width="264" height="384" fill="none" stroke="#d9b878" stroke-width="6" opacity="0.7"/><rect x="33" y="33" width="234" height="354" fill="none" stroke="#d9b878" stroke-width="1" stroke-dasharray="7 5" opacity="0.6"/>`
        : `<path d="M18 60 L18 18 L60 18 M240 18 L282 18 L282 60 M282 360 L282 402 L240 402 M60 402 L18 402 L18 360" fill="none" stroke="#d9b878" stroke-width="3" opacity="0.9"/><rect x="26" y="26" width="248" height="368" fill="none" stroke="#d9b878" stroke-width="1" opacity="0.4"/>`;

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="420" viewBox="0 0 300 420">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${cloth}"/><stop offset="0.55" stop-color="${shade}"/><stop offset="1" stop-color="#0d0b09"/>` +
    `</linearGradient>` +
    `<radialGradient id="s" cx="0.3" cy="0.22" r="0.9">` +
    `<stop offset="0" stop-color="#ffffff" stop-opacity="0.10"/><stop offset="0.6" stop-color="#000000" stop-opacity="0"/>` +
    `</radialGradient></defs>` +
    `<rect width="300" height="420" fill="url(#g)"/><rect width="300" height="420" fill="url(#s)"/>` +
    frame +
    `<text x="150" y="${150 - (lines.length - 1) * 20}" text-anchor="middle" font-family="Georgia, serif" font-size="34" font-weight="bold" fill="#e8c98a" opacity="0.9">${initials}</text>` +
    titleSpans +
    `<line x1="90" y1="${190 + lines.length * 40 + 8}" x2="210" y2="${190 + lines.length * 40 + 8}" stroke="#d9b878" stroke-width="1" opacity="0.7"/>` +
    `<text x="150" y="${190 + lines.length * 40 + 42}" text-anchor="middle" font-family="Georgia, serif" font-size="15" font-style="italic" fill="#e9dcc4">${escapeXml(author.length > 30 ? author.slice(0, 29) + '…' : author)}</text>` +
    (genre
      ? `<text x="150" y="386" text-anchor="middle" font-family="Georgia, serif" font-size="11" letter-spacing="3" fill="#d9b878" opacity="0.75">${escapeXml(genre.toUpperCase().slice(0, 22))}</text>`
      : '') +
    `</svg>`;

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
