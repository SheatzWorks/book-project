import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const coversDir = path.resolve('public/images/covers');
if (!fs.existsSync(coversDir)) {
  fs.mkdirSync(coversDir, { recursive: true });
}

const books = [
  {
    fileName: 'project-hail-mary.jpg',
    title: 'PROJECT HAIL MARY',
    author: 'ANDY WEIR',
    subtitle: '#1 NEW YORK TIMES BESTSELLER • AUTHOR OF THE MARTIAN',
    tag: 'ASTRONOMICAL THRILLER',
    bgGradient: ['#030712', '#1e1b4b', '#b45309'],
    accentColor: '#f59e0b',
    illustration: `
      <defs>
        <radialGradient id="sunGlow" cx="50%" cy="40%" r="60%">
          <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.9"/>
          <stop offset="35%" stop-color="#ea580c" stop-opacity="0.6"/>
          <stop offset="70%" stop-color="#7c2d12" stop-opacity="0.2"/>
          <stop offset="100%" stop-color="#030712" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="orbitGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#f59e0b"/>
          <stop offset="100%" stop-color="#ec4899"/>
        </linearGradient>
      </defs>
      <circle cx="600" cy="850" r="380" fill="url(#sunGlow)"/>
      <ellipse cx="600" cy="850" rx="460" ry="160" fill="none" stroke="url(#orbitGrad)" stroke-width="4" stroke-dasharray="16 10" transform="rotate(-25 600 850)"/>
      <!-- Spaceship silhouette -->
      <polygon points="600,680 620,730 650,750 620,760 610,790 590,790 580,760 550,750 580,730" fill="#ffffff" opacity="0.95"/>
      <circle cx="600" cy="800" r="14" fill="#38bdf8" filter="blur(4px)"/>
    `
  },
  {
    fileName: 'atomic-habits.jpg',
    title: 'ATOMIC HABITS',
    author: 'JAMES CLEAR',
    subtitle: 'AN EASY &amp; PROVEN WAY TO BUILD GOOD HABITS &amp; BREAK BAD ONES',
    tag: 'OVER 15 MILLION COPIES SOLD',
    bgGradient: ['#f8fafc', '#e2e8f0', '#cbd5e1'],
    textColor: '#0f172a',
    accentColor: '#dc2626',
    illustration: `
      <defs>
        <radialGradient id="atomicBurst" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#dc2626" stop-opacity="0.8"/>
          <stop offset="30%" stop-color="#f97316" stop-opacity="0.5"/>
          <stop offset="60%" stop-color="#facc15" stop-opacity="0.3"/>
          <stop offset="100%" stop-color="#cbd5e1" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <!-- Concentric dots radiating -->
      <circle cx="600" cy="880" r="280" fill="url(#atomicBurst)"/>
      ${Array.from({ length: 48 }).map((_, i) => {
        const angle = (i / 48) * Math.PI * 2;
        const dist = 140 + (i % 5) * 35;
        const x = 600 + Math.cos(angle) * dist;
        const y = 880 + Math.sin(angle) * dist;
        const r = 3 + (i % 4) * 2;
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="#0f172a" opacity="${0.4 + (i % 3) * 0.25}"/>`;
      }).join('\n')}
      <circle cx="600" cy="880" r="18" fill="#dc2626"/>
    `
  },
  {
    fileName: 'dune.jpg',
    title: 'D U N E',
    author: 'FRANK HERBERT',
    subtitle: 'THE EPIC MASTERPIECE OF SCIENCE FICTION',
    tag: 'THE INSPIRATION FOR THE MAJOR MOTION PICTURE',
    bgGradient: ['#1c1917', '#78350f', '#d97706'],
    accentColor: '#fef08a',
    illustration: `
      <defs>
        <linearGradient id="duneSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#0f172a"/>
          <stop offset="60%" stop-color="#b45309"/>
          <stop offset="100%" stop-color="#d97706"/>
        </linearGradient>
      </defs>
      <!-- Two Moons of Arrakis -->
      <circle cx="480" cy="620" r="60" fill="#fef08a" opacity="0.85"/>
      <circle cx="720" cy="560" r="95" fill="#fde047" opacity="0.4"/>
      <!-- Desert Dune curves -->
      <path d="M 0 850 Q 300 760 650 860 T 1200 820 L 1200 1400 L 0 1400 Z" fill="#92400e" opacity="0.9"/>
      <path d="M 0 950 Q 450 820 850 970 T 1200 930 L 1200 1400 L 0 1400 Z" fill="#78350f"/>
      <path d="M 0 1080 Q 350 940 750 1100 T 1200 1020 L 1200 1400 L 0 1400 Z" fill="#451a03"/>
    `
  },
  {
    fileName: 'klara-and-the-sun.jpg',
    title: 'KLARA AND THE SUN',
    author: 'KAZUO ISHIGURO',
    subtitle: 'FROM THE WINNER OF THE NOBEL PRIZE IN LITERATURE',
    tag: 'A NOVEL OF INNOCENCE AND DEVOTION',
    bgGradient: ['#0f172a', '#334155', '#ea580c'],
    accentColor: '#fb923c',
    illustration: `
      <!-- Stylized geometric sun -->
      <circle cx="600" cy="800" r="180" fill="#ea580c" opacity="0.85"/>
      ${Array.from({ length: 16 }).map((_, i) => {
        const angle = (i / 16) * Math.PI * 2;
        const x1 = 600 + Math.cos(angle) * 210;
        const y1 = 800 + Math.sin(angle) * 210;
        const x2 = 600 + Math.cos(angle) * 310;
        const y2 = 800 + Math.sin(angle) * 310;
        return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#fdba74" stroke-width="8" stroke-linecap="round"/>`;
      }).join('\n')}
      <!-- Silhouette of Klara looking at sun -->
      <circle cx="600" cy="1150" r="40" fill="#0f172a"/>
      <path d="M 560 1190 L 640 1190 L 660 1350 L 540 1350 Z" fill="#0f172a"/>
    `
  },
  {
    fileName: 'deep-work.jpg',
    title: 'DEEP WORK',
    author: 'CAL NEWPORT',
    subtitle: 'RULES FOR FOCUSED SUCCESS IN A DISTRACTED WORLD',
    tag: 'WALL STREET JOURNAL BESTSELLER',
    bgGradient: ['#020617', '#0f172a', '#0369a1'],
    accentColor: '#38bdf8',
    illustration: `
      <!-- Concentrated focal beams and monolith -->
      <rect x="530" y="650" width="140" height="340" rx="12" fill="#0284c7" opacity="0.9"/>
      <rect x="550" y="670" width="100" height="300" rx="8" fill="#0369a1" stroke="#38bdf8" stroke-width="4"/>
      <!-- Grid perspective lines vanishing toward center -->
      <line x1="100" y1="1200" x2="530" y2="990" stroke="#38bdf8" stroke-width="2" opacity="0.5"/>
      <line x1="300" y1="1200" x2="560" y2="990" stroke="#38bdf8" stroke-width="2" opacity="0.5"/>
      <line x1="900" y1="1200" x2="640" y2="990" stroke="#38bdf8" stroke-width="2" opacity="0.5"/>
      <line x1="1100" y1="1200" x2="670" y2="990" stroke="#38bdf8" stroke-width="2" opacity="0.5"/>
    `
  },
  {
    fileName: 'psychology-of-money.jpg',
    title: 'THE PSYCHOLOGY OF MONEY',
    author: 'MORGAN HOUSEL',
    subtitle: 'TIMELESS LESSONS ON WEALTH, GREED, AND HAPPINESS',
    tag: 'MORE THAN 4 MILLION COPIES SOLD',
    bgGradient: ['#064e3b', '#047857', '#10b981'],
    accentColor: '#6ee7b7',
    illustration: `
      <!-- Golden coin / hourglass motif -->
      <circle cx="600" cy="800" r="160" fill="none" stroke="#6ee7b7" stroke-width="12" opacity="0.8"/>
      <circle cx="600" cy="800" r="130" fill="#065f46" stroke="#34d399" stroke-width="4"/>
      <text x="600" y="835" font-family="sans-serif" font-size="110" font-weight="900" fill="#a7f3d0" text-anchor="middle">$</text>
      <!-- Leaf / growth spirals -->
      <path d="M 450 960 Q 600 880 750 960" fill="none" stroke="#6ee7b7" stroke-width="6" stroke-dasharray="8 6"/>
    `
  }
];

async function generate() {
  for (const book of books) {
    const textColor = book.textColor || '#ffffff';
    const subtextColor = book.textColor ? '#475569' : '#cbd5e1';
    
    const svg = `
    <svg width="1200" height="1800" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${book.bgGradient[0]}"/>
          <stop offset="50%" stop-color="${book.bgGradient[1]}"/>
          <stop offset="100%" stop-color="${book.bgGradient[2]}"/>
        </linearGradient>
        <filter id="shadow">
          <feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#000" flood-opacity="0.5"/>
        </filter>
      </defs>

      <!-- Base Canvas Background -->
      <rect width="1200" height="1800" fill="url(#bgGrad)"/>

      <!-- Texture / Subtle Border -->
      <rect x="40" y="40" width="1120" height="1720" fill="none" stroke="${book.accentColor}" stroke-width="3" opacity="0.3"/>
      <rect x="48" y="48" width="1104" height="1704" fill="none" stroke="${book.accentColor}" stroke-width="1" opacity="0.2"/>

      <!-- Tag / Badge at Top -->
      <text x="600" y="160" font-family="'Helvetica Neue', Arial, sans-serif" font-size="24" font-weight="700" letter-spacing="6" fill="${book.accentColor}" text-anchor="middle">
        ${book.tag}
      </text>

      <!-- Main Title -->
      <text x="600" y="320" font-family="'Helvetica Neue', Arial, sans-serif" font-size="${book.title.length > 18 ? 68 : 84}" font-weight="900" letter-spacing="4" fill="${textColor}" text-anchor="middle" filter="url(#shadow)">
        ${book.title}
      </text>

      <!-- Subtitle -->
      <text x="600" y="420" font-family="'Helvetica Neue', Arial, sans-serif" font-size="26" font-weight="500" letter-spacing="2" fill="${subtextColor}" text-anchor="middle">
        ${book.subtitle}
      </text>

      <!-- Central Graphic Illustration -->
      <g>
        ${book.illustration}
      </g>

      <!-- Author Name at Bottom -->
      <line x1="450" y1="1490" x2="750" y2="1490" stroke="${book.accentColor}" stroke-width="2" opacity="0.6"/>
      <text x="600" y="1570" font-family="'Helvetica Neue', Arial, sans-serif" font-size="54" font-weight="800" letter-spacing="8" fill="${textColor}" text-anchor="middle">
        ${book.author}
      </text>
      
      <!-- Publisher Emblem -->
      <circle cx="600" cy="1660" r="16" fill="${book.accentColor}" opacity="0.8"/>
      <text x="600" y="1665" font-family="'Helvetica Neue', Arial, sans-serif" font-size="12" font-weight="900" fill="#000000" text-anchor="middle">K</text>
    </svg>
    `;

    const outputPath = path.join(coversDir, book.fileName);
    await sharp(Buffer.from(svg))
      .jpeg({ quality: 92 })
      .toFile(outputPath);

    console.log(`Generated: ${outputPath}`);
  }
}

generate();
