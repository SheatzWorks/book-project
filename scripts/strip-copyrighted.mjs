import fs from 'node:fs';

const path = 'src/data/featuredBooks.ts';
const ids = [
  'ol-dune',
  'ol-1984',
  'ol-fahrenheit-451',
  'ol-neuromancer',
  'ol-hobbit',
  'ol-brave-new-world',
  'ol-atomic-habits',
  'ol-sapiens',
  'ol-deep-work',
  'ol-psychology-money',
  'ol-foundation'
];

let src = fs.readFileSync(path, 'utf8');

// Use regex to find and modify each book object
for (const id of ids) {
  // Match the full book object from its opening { to the matching }
  const pattern = new RegExp(`(id: "${id}"[\\s\\S]*?)(?=\\n  },\\s*\\n  \\{|\\n\\])`);
  const match = src.match(pattern);
  if (match) {
    let objStr = match[1];
    // Remove pdfUrl and archiveOrgId lines
    objStr = objStr.replace(/^\s*(pdfUrl|archiveOrgId):.*\n/gm, '');
    // Remove sampleExcerpt block
    const sampleStart = objStr.indexOf('sampleExcerpt:');
    if (sampleStart !== -1) {
      let depth = 0;
      let braceStart = -1;
      let sampleEnd = -1;
      for (let i = sampleStart; i < objStr.length; i++) {
        if (objStr[i] === '{') {
          if (depth === 0) braceStart = i;
          depth++;
        } else if (objStr[i] === '}') {
          depth--;
          if (depth === 0 && braceStart !== -1) {
            sampleEnd = i;
            break;
          }
        }
      }
      if (sampleEnd !== -1) {
        let end = sampleEnd + 1;
        while (end < objStr.length && /[\s,]/.test(objStr[end])) end++;
        objStr = objStr.slice(0, sampleStart) + objStr.slice(end);
      }
    }
    src = src.replace(match[1], objStr);
  }
}

fs.writeFileSync(path, src);
console.log('stripped copyrighted excerpts/scan links from', ids.length, 'entries');