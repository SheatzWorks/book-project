import * as THREE from 'three';
import { BookItem } from '@/types/book';
import { hashString } from '@/lib/uniqueCover';

// Cache generated canvas textures in memory to prevent re-creating them on every frame
const textureCache = new Map<string, THREE.CanvasTexture>();

// Open-page textures are ~14MB of GPU memory each (1600x2240 RGBA), so the cache
// evicts and disposes the oldest page textures beyond this cap. Small static
// textures (spines, page edges, fallback covers) are pinned and never evicted.
// 16 entries ≈ 8 spreads of history — enough for smooth back-navigation while
// keeping worst-case page-texture memory around 300MB instead of ~900MB.
const MAX_CACHED_PAGE_TEXTURES = 16;

function setPageTexture(key: string, texture: THREE.CanvasTexture): THREE.CanvasTexture {
  textureCache.set(key, texture);

  const pageKeys = [...textureCache.keys()].filter((k) => k.startsWith('open-page-'));
  if (pageKeys.length > MAX_CACHED_PAGE_TEXTURES) {
    for (const oldKey of pageKeys.slice(0, pageKeys.length - MAX_CACHED_PAGE_TEXTURES)) {
      const evicted = textureCache.get(oldKey);
      evicted?.dispose();
      textureCache.delete(oldKey);
    }
  }

  return texture;
}

function createSSRFallbackTexture(): THREE.CanvasTexture {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    // In server environment, return a minimal texture without referencing document
    const data = new Uint8Array([240, 240, 240, 255]);
    const tex = new THREE.DataTexture(data, 1, 1) as unknown as THREE.CanvasTexture;
    return tex;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  return new THREE.CanvasTexture(canvas);
}

/**
 * Creates a procedural paper-edge texture with ivory color and fine horizontal striated lines
 * representing thousands of compressed physical book pages.
 */
export function createPageEdgeTexture(): THREE.CanvasTexture {
  const cacheKey = 'page-edge-texture';
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey)!;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return createSSRFallbackTexture();
  }

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Ivory / cream paper base
    ctx.fillStyle = '#f8f5ee';
    ctx.fillRect(0, 0, 512, 512);

    // Procedural horizontal striations (page layers)
    for (let y = 0; y < 512; y += 2) {
      const alpha = 0.05 + Math.sin(y * 12.3) * 0.04 + (Math.random() * 0.06);
      ctx.fillStyle = `rgba(120, 100, 70, ${alpha.toFixed(3)})`;
      ctx.fillRect(0, y, 512, 1);
    }

    // Occasional darker section dividers (signatures of paper)
    for (let y = 16; y < 512; y += 32) {
      ctx.fillStyle = 'rgba(90, 70, 45, 0.18)';
      ctx.fillRect(0, y, 512, 1.5);
    }

    // Subtle edge aging / vignette on borders
    const grad = ctx.createLinearGradient(0, 0, 512, 0);
    grad.addColorStop(0, 'rgba(80, 60, 40, 0.15)');
    grad.addColorStop(0.1, 'rgba(80, 60, 40, 0.02)');
    grad.addColorStop(0.9, 'rgba(80, 60, 40, 0.02)');
    grad.addColorStop(1, 'rgba(80, 60, 40, 0.15)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 4);
  texture.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(cacheKey, texture);
  return texture;
}

/**
 * Creates an authentic embossed spine texture with title, author, publisher glyph,
 * and metallic foil ornamental bands.
 */
export function createSpineTexture(book: BookItem): THREE.CanvasTexture {
  const spineCol = book.spineColor || '#1e293b';
  const cacheKey = `spine-${book.id}-${spineCol}`;
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey)!;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return createSSRFallbackTexture();
  }

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = spineCol;
    ctx.fillRect(0, 0, 256, 1024);

    // Subtle leather/cloth weave noise
    const noiseGrad = ctx.createLinearGradient(0, 0, 256, 0);
    noiseGrad.addColorStop(0, 'rgba(0, 0, 0, 0.35)');
    noiseGrad.addColorStop(0.2, 'rgba(255, 255, 255, 0.12)');
    noiseGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.0)');
    noiseGrad.addColorStop(0.8, 'rgba(0, 0, 0, 0.15)');
    noiseGrad.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    ctx.fillStyle = noiseGrad;
    ctx.fillRect(0, 0, 256, 1024);

    // Gold / metallic foil ribs at top and bottom
    const goldColor = '#f59e0b';
    ctx.fillStyle = goldColor;
    ctx.fillRect(20, 60, 216, 4);
    ctx.fillRect(20, 72, 216, 2);

    ctx.fillRect(20, 940, 216, 2);
    ctx.fillRect(20, 952, 216, 4);

    // Book Title running down the spine (vertical)
    ctx.save();
    ctx.translate(128, 512);
    ctx.rotate(Math.PI / 2);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const displayTitle = book.title.toUpperCase();
    ctx.fillText(displayTitle, -40, 0);

    // Author name below title
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '500 24px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    ctx.fillText(book.author.toUpperCase(), 240, 0);

    ctx.restore();

    // Publisher emblem at bottom of spine
    ctx.beginPath();
    ctx.arc(128, 880, 18, 0, Math.PI * 2);
    ctx.fillStyle = goldColor;
    ctx.fill();

    ctx.fillStyle = '#000000';
    ctx.font = '900 16px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('K', 128, 880);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(cacheKey, texture);
  return texture;
}

/**
 * Creates a back cover texture with book description snippet and barcode
 */
export function createBackCoverTexture(book: BookItem): THREE.CanvasTexture {
  const cacheKey = `back-cover-${book.id}`;
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey)!;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return createSSRFallbackTexture();
  }

  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const baseColor = book.coverColor || '#0f172a';
    ctx.fillStyle = baseColor;
    ctx.fillRect(0, 0, 600, 900);

    // Border line
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 2;
    ctx.strokeRect(30, 30, 540, 840);

    // Praise quote or description
    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 20px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('"An absolute triumph of imagination."', 300, 140);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px sans-serif';
    ctx.fillText('- The New York Times Book Review', 300, 175);

    // Short summary lines
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '15px sans-serif';
    ctx.textAlign = 'left';
    const lines = [
      (book.description ? book.description.slice(0, 80) : 'A seminal work of contemporary fiction') + '...',
      'Featuring groundbreaking storytelling, gripping characters,',
      'and insights that redefine the genre for modern readers.',
    ];
    lines.forEach((line, i) => {
      ctx.fillText(line, 60, 260 + i * 28);
    });

    // Barcode block at bottom right
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(360, 720, 180, 110);
    ctx.fillStyle = '#000000';
    for (let x = 375; x < 525; x += 4) {
      if (Math.random() > 0.3) {
        const barW = Math.random() > 0.6 ? 3 : 1.5;
        ctx.fillRect(x, 735, barW, 65);
      }
    }
    ctx.font = '11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('978-0-123456-78-9', 450, 818);

    // Genre tag
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`CATEGORY: ${book.genre.toUpperCase()}`, 60, 770);
    ctx.fillText('FULL TEXT EDITION', 60, 792);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(cacheKey, texture);
  return texture;
}

/**
 * Procedural fallback cover in case external image takes time to load or network error occurs
 */
export function createFallbackCoverTexture(book: BookItem): THREE.CanvasTexture {
  const cacheKey = `fallback-cover-${book.id}`;
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey)!;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return createSSRFallbackTexture();
  }

  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 900;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Per-book variation: same-genre books share coverColor, so the frame of
    // the gradient and the border ornament derive from the book's own hash —
    // no two fallback covers look identical.
    const h = hashString(book.id + book.title);
    const deepTops = ['#0f172a', '#1c1210', '#101c14', '#1a1020', '#101a1c', '#201608'];
    const deepBottoms = ['#020617', '#0a0605', '#040a06', '#0a0510', '#04080a', '#0c0903'];
    const grad = ctx.createLinearGradient(0, 0, 0, 900);
    grad.addColorStop(0, deepTops[h % deepTops.length]);
    grad.addColorStop(0.5, book.coverColor || '#1e293b');
    grad.addColorStop(1, deepBottoms[h % deepBottoms.length]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 600, 900);

    // Framing border — variant picks double rule vs corner ticks.
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, 528, 828);
    if (h % 3 === 0) {
      ctx.lineWidth = 1;
      ctx.strokeRect(48, 48, 504, 804);
    } else if (h % 3 === 1) {
      ctx.beginPath();
      ctx.moveTo(36, 140); ctx.lineTo(36, 36); ctx.lineTo(140, 36);
      ctx.moveTo(460, 36); ctx.lineTo(564, 36); ctx.lineTo(564, 140);
      ctx.moveTo(564, 760); ctx.lineTo(564, 864); ctx.lineTo(460, 864);
      ctx.moveTo(140, 864); ctx.lineTo(36, 864); ctx.lineTo(36, 760);
      ctx.lineWidth = 5;
      ctx.stroke();
    }

    // Title
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(book.title, 300, 260);

    // Author
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 22px sans-serif';
    ctx.fillText(book.author, 300, 320);

    // Genre
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText(book.genre.toUpperCase(), 300, 480);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(cacheKey, texture);
  return texture;
}

export interface PageContent {
  chapterHeading?: string;
  paragraphs: string[];
  pageNumber: number;
  totalPages: number;
}

/**
 * Creates a high-definition canvas texture for an open book page spread.
 * Features realistic cream paper texture, spine gutter shadow gradient,
 * running headers, justified book serif typography, and page numbers.
 */
export function createOpenPageTexture(
  book: BookItem,
  page: PageContent | undefined,
  isLeftPage: boolean
): THREE.CanvasTexture {
  // The reader can request a texture for a spread that doesn't exist yet
  // (full text still loading, page 2 of a 1-page loading state). Render a
  // quiet blank leaf instead of crashing the whole WebGL subtree.
  const safePage: PageContent =
    page ?? {
      chapterHeading: undefined,
      paragraphs: [],
      pageNumber: 1,
      totalPages: 1,
    };
  const cacheKey = `open-page-${book.id}-${safePage.pageNumber}-${isLeftPage ? 'L' : 'R'}`;
  if (textureCache.has(cacheKey)) {
    return textureCache.get(cacheKey)!;
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return createSSRFallbackTexture();
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 2240;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 1. Natural warm book paper background (crisp ivory)
    ctx.fillStyle = '#fdfcf9';
    ctx.fillRect(0, 0, 1600, 2240);

    // Subtle paper grain noise
    for (let i = 0; i < 600; i++) {
      const gx = Math.random() * 1600;
      const gy = Math.random() * 2240;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(0, 0, 0, 0.008)' : 'rgba(255, 255, 255, 0.015)';
      ctx.fillRect(gx, gy, 2, 2);
    }

    // 2. Spine gutter depth shadow (gentle and narrow so it NEVER obscures text)
    // Left page: spine is on right edge (x = 1600)
    // Right page: spine is on left edge (x = 0)
    const gutterWidth = 100;
    const gutterGrad = ctx.createLinearGradient(
      isLeftPage ? 1600 : 0,
      0,
      isLeftPage ? 1600 - gutterWidth : gutterWidth,
      0
    );
    gutterGrad.addColorStop(0, 'rgba(20, 10, 5, 0.08)');
    gutterGrad.addColorStop(0.5, 'rgba(20, 10, 5, 0.02)');
    gutterGrad.addColorStop(1, 'rgba(20, 10, 5, 0)');
    ctx.fillStyle = gutterGrad;
    if (isLeftPage) {
      ctx.fillRect(1600 - gutterWidth, 0, gutterWidth, 2240);
    } else {
      ctx.fillRect(0, 0, gutterWidth, 2240);
    }

    // 3. Subtle page outer edge vignette
    const edgeWidth = 70;
    const edgeGrad = ctx.createLinearGradient(
      isLeftPage ? 0 : 1600,
      0,
      isLeftPage ? edgeWidth : 1600 - edgeWidth,
      0
    );
    edgeGrad.addColorStop(0, 'rgba(40, 25, 10, 0.04)');
    edgeGrad.addColorStop(1, 'rgba(40, 25, 10, 0)');
    ctx.fillStyle = edgeGrad;
    if (isLeftPage) {
      ctx.fillRect(0, 0, edgeWidth, 2240);
    } else {
      ctx.fillRect(1600 - edgeWidth, 0, edgeWidth, 2240);
    }

    // Margins (wide clearance from spine so both left & right pages are 100% legible)
    const leftMargin = isLeftPage ? 130 : 200;
    const rightMargin = isLeftPage ? 200 : 130;
    const contentWidth = 1600 - leftMargin - rightMargin;

    // 4. Running Header
    ctx.fillStyle = '#334155';
    ctx.font = 'bold 28px "Georgia", serif';
    ctx.textAlign = isLeftPage ? 'left' : 'right';
    const headerX = isLeftPage ? leftMargin : 1600 - rightMargin;
    const headerText = isLeftPage
      ? book.title.toUpperCase()
      : (safePage.chapterHeading || book.author).toUpperCase();
    ctx.fillText(headerText, headerX, 150);

    // Header hairline rule
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(leftMargin, 180);
    ctx.lineTo(1600 - rightMargin, 180);
    ctx.stroke();

    // 5. Chapter Heading (if page has a chapter heading)
    let textY = 290;
    if (safePage.chapterHeading) {
      ctx.fillStyle = '#050814';
      ctx.font = 'bold 46px "Georgia", serif';
      ctx.textAlign = 'center';
      const headingX = 1600 / 2 + (isLeftPage ? -35 : 35);
      ctx.fillText(safePage.chapterHeading, headingX, textY);
      textY += 60;

      // Small ornamental rule below chapter heading
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(headingX - 90, textY - 20);
      ctx.lineTo(headingX + 90, textY - 20);
      ctx.stroke();
      textY += 40;
    }

    // 6. Paragraph Typography with Word Wrapping (High Contrast Deep Jet Black Ink)
    ctx.fillStyle = '#0a0f1d';
    ctx.font = '600 38px/1.65 "Georgia", "Merriweather", "Times New Roman", serif';
    ctx.textAlign = 'left';

    const lineHeight = 64;
    const maxLines = Math.floor((2060 - textY) / lineHeight);
    let lineCount = 0;

    for (let pIdx = 0; pIdx < safePage.paragraphs.length; pIdx++) {
      if (lineCount >= maxLines) break;
      const para = safePage.paragraphs[pIdx];
      const words = para.split(' ');
      let currentLine = '       '; // Indented opening

      for (let w = 0; w < words.length; w++) {
        const testLine = currentLine + words[w] + ' ';
        const metrics = ctx.measureText(testLine);
        if (metrics.width > contentWidth && currentLine.trim().length > 0) {
          ctx.fillText(currentLine.trimEnd(), leftMargin, textY);
          textY += lineHeight;
          lineCount++;
          currentLine = words[w] + ' ';
          if (lineCount >= maxLines) break;
        } else {
          currentLine = testLine;
        }
      }

      if (currentLine.trim().length > 0 && lineCount < maxLines) {
        ctx.fillText(currentLine.trimEnd(), leftMargin, textY);
        textY += lineHeight * 1.35; // Paragraph spacing
        lineCount++;
      }
    }

    // 7. Page Number in Footer
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 30px "Georgia", serif';
    ctx.textAlign = isLeftPage ? 'left' : 'right';
    const footerX = isLeftPage ? leftMargin : 1600 - rightMargin;
    ctx.fillText(`${safePage.pageNumber}`, footerX, 2140);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 16;
  return setPageTexture(cacheKey, texture);
}

