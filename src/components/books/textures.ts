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

// Pinned static textures (spines, page edges, fallback covers) are small, but
// browsing hundreds of volumes would still grow the GPU cache without bound.
// Cap them with a simple FIFO eviction that disposes the oldest entries.
const MAX_PINNED = 24;
const pinnedOrder: string[] = [];

function pinTexture(key: string, tex: THREE.CanvasTexture): THREE.CanvasTexture {
  if (textureCache.has(key)) return textureCache.get(key)!;
  textureCache.set(key, tex);
  pinnedOrder.push(key);
  while (pinnedOrder.length > MAX_PINNED) {
    const old = pinnedOrder.shift()!;
    const t = textureCache.get(old);
    textureCache.delete(old);
    t?.dispose();
  }
  return tex;
}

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

/**
 * Shared cover textures.
 *
 * The carousel mounts/unmounts volumes as they enter and leave the ring, so a
 * per-instance loader re-downloaded and re-uploaded the same JPEG every time a
 * book rotated back in — the hitch and the cover "pop-in" during transitions.
 * Textures are cached per URL for the session and shared by the carousel and
 * the 3D reader.
 */
const coverTextureCache = new Map<string, THREE.Texture>();
const coverTextureRequests = new Map<string, Promise<THREE.Texture | null>>();

export function getCachedCoverTexture(url: string | undefined | null): THREE.Texture | null {
  if (!url) return null;
  return coverTextureCache.get(url) ?? null;
}

/**
 * WebGL textures need CORS, and gutenberg.org serves cover images without the
 * ACAO header — loading those directly always failed, so every Gutenberg
 * volume fell back to its procedural cover. Route them through our same-origin
 * proxy instead.
 */
export function textureSafeCoverUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'gutenberg.org' || parsed.hostname.endsWith('.gutenberg.org')) {
      const match = parsed.pathname.match(/\/epub\/(\d+)\//) || parsed.pathname.match(/\/files\/(\d+)\//);
      if (match) return `/api/cover?id=${match[1]}`;
    }
  } catch {
    // Relative URLs (already proxied) and malformed URLs pass through.
  }
  return url;
}

/** Loads a cover once per URL; resolves to null when the image can't be used. */
export function loadCoverTexture(url: string): Promise<THREE.Texture | null> {
  const cached = coverTextureCache.get(url);
  if (cached) return Promise.resolve(cached);
  const pending = coverTextureRequests.get(url);
  if (pending) return pending;
  if (typeof window === 'undefined') return Promise.resolve(null);

  const fetchUrl = textureSafeCoverUrl(url);

  const request = new Promise<THREE.Texture | null>((resolve) => {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      fetchUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        coverTextureCache.set(url, tex);
        coverTextureRequests.delete(url);
        resolve(tex);
      },
      undefined,
      () => {
        coverTextureRequests.delete(url);
        resolve(null);
      }
    );
  });

  coverTextureRequests.set(url, request);
  return request;
}

/** Warms the cache for a volume about to rotate into view. */
export function preloadCoverTexture(book: BookItem | null | undefined): void {
  const url = book?.coverUrl;
  if (!url) return;
  if (coverTextureCache.has(url) || coverTextureRequests.has(url)) return;
  void loadCoverTexture(url);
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
  return pinTexture(cacheKey, texture);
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
    ctx.fillText('B', 128, 880);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return pinTexture(cacheKey, texture);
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

    // Real description (truncated) with source credit
    const desc = (book.description || 'A work of enduring literary significance.').slice(0, 180);

    ctx.fillStyle = '#e9dcc4';
    ctx.font = 'italic 26px Georgia, serif';
    ctx.textAlign = 'center';
    wrapText(ctx, desc, 300, 250, 470, 34);

    ctx.fillStyle = '#d9b878';
    ctx.font = '20px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText(book.gutenbergId ? 'Source: Project Gutenberg' : 'Source: Open Library', 60, 742);

    // ISBN if available
    if (book.isbn) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`ISBN: ${book.isbn}`, 60, 770);
    }

    // Genre tag
    ctx.fillStyle = '#64748b';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`CATEGORY: ${book.genre.toUpperCase()}`, 60, 800);
    ctx.fillText('FULL TEXT EDITION', 60, 824);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return pinTexture(cacheKey, texture);
}

// Helper to wrap text to canvas
function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(' ');
  let line = '';
  for (let n = 0; n < words.length; n++) {
    const testLine = line + words[n] + ' ';
    const metrics = ctx.measureText(testLine);
    const testWidth = metrics.width;
    if (testWidth > maxWidth && n > 0) {
      ctx.fillText(line, x, y);
      line = words[n] + ' ';
      y += lineHeight;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line, x, y);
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
  return pinTexture(cacheKey, texture);
}

export interface PageContent {
  chapterHeading?: string;
  /** True on the first page of a chapter (where the drop cap belongs). */
  chapterStart?: boolean;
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
  // The page number alone is not a stable identity: while a Gutenberg volume
  // loads, page 1 is the "Fetching…" placeholder and page 1 afterwards is the
  // real text. Keying on a content signature keeps the placeholder from being
  // served for the rest of the session.
  const contentSignature = `${safePage.paragraphs.length}:${hashString(
    `${safePage.chapterHeading ?? ''}|${safePage.paragraphs[0] ?? ''}|${safePage.paragraphs[safePage.paragraphs.length - 1] ?? ''}`
  )}`;
  const cacheKey = `open-page-${book.id}-${safePage.pageNumber}-${isLeftPage ? 'L' : 'R'}-${contentSignature}`;
  if (textureCache.has(cacheKey)) {
    const hit = textureCache.get(cacheKey)!;
    // Refresh insertion order so eviction drops the least-recently-used page.
    textureCache.delete(cacheKey);
    textureCache.set(cacheKey, hit);
    return hit;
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
    // 6. Paragraph Typography: justified prose, first-line indents, and a
    // shrink-to-fit pass so a dense page (long excerpt paragraphs) gets smaller
    // type instead of silently losing its last lines.
    const FONT_STACK = '"Georgia", "Merriweather", "Times New Roman", serif';
    const LINE_RATIO = 1.48;
    const PARAGRAPH_GAP = 0.28; // extra leading after a paragraph, in line heights
    const maxY = 2060;
    const indentPx = (size: number) => Math.round(size * 0.62);

    // A chapter's opening page gets a drop cap: the initial is drawn ~2.9 lines
    // tall and the first lines wrap beside it, the way a printed book opens.
    const openingParagraph = (safePage.paragraphs[0] ?? '').trim();
    const dropCharacter =
      safePage.chapterStart && openingParagraph.length > 3 ? openingParagraph.charAt(0) : '';
    const hasDropCap = dropCharacter.length > 0 && /[A-Za-z"'“]/.test(dropCharacter);
    const DROP_LINES = 3;

    interface Line {
      words: string[];
      paraEnd: boolean;
      /** Pixels reserved at the left of this line (drop cap column or indent). */
      indentX: number;
    }

    const layoutParagraphs = (size: number): Line[] => {
      ctx.font = `normal ${size}px ${FONT_STACK}`;
      const lines: Line[] = [];
      const space = ctx.measureText(' ').width;

      // Reserve the cap's column by measuring it in its own font.
      let dropWidth = 0;
      if (hasDropCap) {
        ctx.font = `bold ${Math.round(size * 2.9)}px ${FONT_STACK}`;
        dropWidth = Math.round(ctx.measureText(dropCharacter).width) + Math.round(size * 0.4);
        ctx.font = `normal ${size}px ${FONT_STACK}`;
      }

      safePage.paragraphs.forEach((para, paraIndex) => {
        let words = para.split(/\s+/).filter(Boolean);
        if (words.length === 0) return;

        const isOpening = paraIndex === 0 && hasDropCap;
        if (isOpening) {
          // The initial is drawn as the cap, so the flow starts after it.
          words = [words[0].slice(1), ...words.slice(1)].filter((word) => word.length > 0);
        }

        let current: string[] = [];
        let currentWidth = 0;
        let firstLine = true;
        let lineInPara = 0;

        // Lines 1–3 of the opening paragraph clear the cap; later lines use the
        // normal paragraph indent.
        const indentForLine = () => {
          if (isOpening && lineInPara < DROP_LINES) return dropWidth;
          return firstLine ? indentPx(size) : 0;
        };

        for (const word of words) {
          const wordWidth = ctx.measureText(word).width;
          const indent = indentForLine();
          const limit = contentWidth - indent;
          const nextWidth = current.length === 0 ? wordWidth : currentWidth + space + wordWidth;
          if (current.length > 0 && nextWidth > limit) {
            lines.push({ words: current, paraEnd: false, indentX: indent });
            current = [word];
            currentWidth = wordWidth;
            firstLine = false;
            lineInPara++;
          } else {
            current.push(word);
            currentWidth = nextWidth;
          }
        }
        if (current.length > 0) {
          lines.push({ words: current, paraEnd: true, indentX: indentForLine() });
        }
      });
      return lines;
    };

    const heightOf = (lines: Line[], lh: number) =>
      lines.reduce((h, line) => h + lh + (line.paraEnd ? lh * PARAGRAPH_GAP : 0), 0);

    // Start at comfortable reading size; step down only if the page overflows.
    const candidates = [88, 82, 76, 70, 64];
    let fontSize = candidates[0];
    let lineHeight = Math.round(fontSize * LINE_RATIO);
    let lines = layoutParagraphs(fontSize);
    const budget = maxY - textY;

    for (const size of candidates) {
      const lh = Math.round(size * LINE_RATIO);
      const candidate = layoutParagraphs(size);
      if (heightOf(candidate, lh) <= budget) {
        fontSize = size;
        lineHeight = lh;
        lines = candidate;
        break;
      }
      // Remember the smallest attempt as the fallback if nothing fits.
      fontSize = size;
      lineHeight = lh;
      lines = candidate;
    }

    ctx.fillStyle = '#0a0f1d';
    ctx.font = `normal ${fontSize}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    const spaceWidth = ctx.measureText(' ').width;

    // The drop cap itself, drawn once under the first three lines.
    if (hasDropCap) {
      const capSize = Math.round(fontSize * 2.9);
      ctx.font = `bold ${capSize}px ${FONT_STACK}`;
      ctx.fillText(dropCharacter, leftMargin, textY + Math.round(capSize * 0.78));
      ctx.font = `normal ${fontSize}px ${FONT_STACK}`;
    }

    const drawLine = (line: Line, y: number) => {
      const x = leftMargin + line.indentX;
      const target = contentWidth - line.indentX;
      const text = line.words.join(' ');
      const natural = ctx.measureText(text).width;
      // Justify every line but the last of a paragraph, and never stretch a
      // short line into rivers of white space.
      const gapCount = line.words.length - 1;
      const extra = target - natural;
      // A line with only a few words would need huge gaps to fill the measure;
      // leave those ragged rather than opening river-like holes in the text.
      if (line.paraEnd || gapCount <= 0 || extra <= 0 || extra > fontSize * gapCount * 0.45) {
        ctx.fillText(text, x, y);
        return;
      }
      const gap = extra / gapCount;
      let cursorX = x;
      for (const word of line.words) {
        ctx.fillText(word, cursorX, y);
        cursorX += ctx.measureText(word).width + spaceWidth + gap;
      }
    };

    for (const line of lines) {
      if (textY + lineHeight > maxY) break;
      drawLine(line, textY);
      textY += lineHeight;
      if (line.paraEnd) textY += Math.round(lineHeight * PARAGRAPH_GAP);
    }

    // 7. Page Number in Footer
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 34px "Georgia", serif';
    ctx.textAlign = isLeftPage ? 'left' : 'right';
    const footerX = isLeftPage ? leftMargin : 1600 - rightMargin;
    ctx.fillText(`${safePage.pageNumber}`, footerX, 2140);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // LinearFilter never samples mip levels, so generating them would just waste
  // ~33% more GPU memory on every 14MB page texture.
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 16;
  return setPageTexture(cacheKey, texture);
}

