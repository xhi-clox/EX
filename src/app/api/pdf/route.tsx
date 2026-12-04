import { NextRequest, NextResponse } from 'next/server';
import * as React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import type { Browser } from 'playwright-core';
import { PaperPage } from '../../editor/paper-render';
import type { Paper, PaperSettings, PageContent } from '../../editor/page';

export const runtime = 'nodejs';
export const maxDuration = 60;

export interface HalfPayload {
  content: PageContent[];
  isFirstPage: boolean;
}

export interface BookletSpread {
  left: HalfPayload | null;
  right: HalfPayload | null;
}

interface GenerateRequest {
  paper: Paper;
  settings: PaperSettings;
  spreads: BookletSpread[];
}

// Inline every KaTeX font as a data URI. Relying on a CDN (or any network
// request) means the page's `load` event can hang when the CDN is slow or
// unreachable, and in a serverless function the platform eventually kills the
// browser mid-render ("Target page, context or browser has been closed").
// Embedding the woff2 files removes that failure mode entirely.
const katexCss = (() => {
  try {
    const distDir = path.join(process.cwd(), 'node_modules', 'katex', 'dist');
    const css = fs.readFileSync(path.join(distDir, 'katex.min.css'), 'utf8');
    return css.replace(
      /src:url\(["']?fonts\/([^"')]+)["']?\)[^}]*/g,
      (match, file: string) => {
        try {
          const woff2 = file.replace(/\.(?:woff2?|ttf)$/i, '') + '.woff2';
          const data = fs.readFileSync(path.join(distDir, 'fonts', woff2)).toString('base64');
          return `src:url(data:font/woff2;base64,${data}) format("woff2")`;
        } catch {
          return match;
        }
      }
    );
  } catch {
    return '';
  }
})();

// Embed it for page rendering: used in preview, so the same font must be used
// in the generated PDF. Base64-embedding the TTF guarantees the PDF looks
// identical on every device/server regardless of locally installed fonts.
const solaimanLipiCss = (() => {
  try {
    const fontPath = path.join(process.cwd(), 'public', 'fonts', 'SolaimanLipi.ttf');
    const fontData = fs.readFileSync(fontPath).toString('base64');
    return `
@font-face {
  font-family: 'SolaimanLipi';
  src: url(data:font/truetype;base64,${fontData}) format('truetype');
  font-weight: normal;
  font-style: normal;
}`;
  } catch {
    return '';
  }
})();

const notoSerifBengaliCss = (() => {
  try {
    const fontPath = path.join(process.cwd(), 'public', 'fonts', 'NotoSerifBengali-Regular.ttf');
    const fontData = fs.readFileSync(fontPath).toString('base64');
    return `
@font-face {
  font-family: 'Noto Serif Bengali';
  src: url(data:font/truetype;base64,${fontData}) format('truetype');
  font-weight: 400;
  font-style: normal;
}`;
  } catch {
    return '';
  }
})();

const tallyMarksCss = (() => {
  try {
    const fontPath = path.join(process.cwd(), 'public', 'fonts', 'TallyMarks.woff2');
    const fontData = fs.readFileSync(fontPath).toString('base64');
    return `
@font-face {
  font-family: 'TallyMarks';
  src: url(data:font/woff2;base64,${fontData}) format('woff2');
  font-weight: normal;
  font-style: normal;
  unicode-range: U+1D377-1D378;
}`;
  } catch {
    return '';
  }
})();

// The artboard (sheet) is fully dynamic: it always matches the paper settings
// page size, so content is rendered 1:1 at the assigned size. A sheet holds two
// halves side by side (booklet spread), each exactly settings.width x settings.height.
const baseCss = (sheetW: number, sheetH: number, halfW: number) => `
@page { size: ${sheetW}px ${sheetH}px; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; line-height: 1.5; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1, h2, h3, h4, h5, h6 { margin: 0; font-size: inherit; font-weight: inherit; }
p { margin: 0; }
ul, ol { list-style: none; margin: 0; padding: 0; }
blockquote, dl, dd { margin: 0; }
textarea, input { font-family: inherit; font-size: inherit; }
.sheet {
  width: ${sheetW}px;
  height: ${sheetH}px;
  overflow: hidden;
  position: relative;
  break-inside: avoid;
}
.half {
  position: absolute;
  top: 0;
  width: ${halfW}px;
  height: ${sheetH}px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.half.right { left: ${halfW}px; }

.bg-white { background-color: #fff; }
.text-black { color: #000; }
.font-serif { font-family: 'TallyMarks', 'Times New Roman', 'SolaimanLipi', 'Noto Serif Bengali', serif; }
.bengali-school-name { font-family: 'Noto Serif Bengali', 'SolaimanLipi', serif; }
.katex .brahmic_fallback { font-family: 'SolaimanLipi', serif; }
.text-center { text-align: center; }
.font-bold { font-weight: 700; }
.font-semibold { font-weight: 600; }
.underline { text-decoration: underline; }
.decoration-dotted { text-decoration-style: dotted; }
.mb-6 { margin-bottom: 1.5rem; }
.mb-2 { margin-bottom: 0.5rem; }
.mb-1 { margin-bottom: 0.25rem; }
.mt-1 { margin-top: 0.25rem; }
.my-4 { margin-top: 1rem; margin-bottom: 1rem; }
.pt-1 { padding-top: 0.25rem; }
.pt-6 { padding-top: 1.5rem; }
.pl-6 { padding-left: 1.5rem; }
.pl-8 { padding-left: 2rem; }
.text-sm { font-size: 0.875rem; }
.text-lg { font-size: 1.125rem; }
.text-xl { font-size: 1.25rem; }
.flex { display: flex; }
.justify-between { justify-content: space-between; }
.flex-1 { flex: 1 1 0%; }
.grid { display: grid; }
.grid-cols-2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.gap-x-8 { column-gap: 2rem; }
.gap-y-1 { row-gap: 0.25rem; }
.gap-0\\.5 { gap: 0.125rem; }
.gap-1 { gap: 0.25rem; }
.gap-1\\.5 { gap: 0.375rem; }
.gap-2 { gap: 0.5rem; }
.gap-8 { gap: 2rem; }
.items-center { align-items: center; }
.items-start { align-items: flex-start; }
.justify-center { justify-content: center; }
.flex-nowrap { flex-wrap: nowrap; }
.flex-wrap { flex-wrap: wrap; }
.min-w-0 { min-width: 0; }
.shrink-0 { flex-shrink: 0; }
.whitespace-nowrap { white-space: nowrap; }
.whitespace-pre { white-space: pre; }
.max-w-none { max-width: none; }
.mx-auto { margin-left: auto; margin-right: auto; }
.ml-3 { margin-left: 0.75rem; }
.mr-1 { margin-right: 0.25rem; }
.mt-2 { margin-top: 0.5rem; }
.mb-3 { margin-bottom: 0.75rem; }
.my-2 { margin-top: 0.5rem; margin-bottom: 0.5rem; }
.m-auto { margin: auto; }
.w-full { width: 100%; }
.h-0 { height: 0; }
.h-full { height: 100%; }
.relative { position: relative; }
.absolute { position: absolute; }
.fixed { position: fixed; }
.left-0 { left: 0; }
.top-0 { top: 0; }
.right-0 { right: 0; }
.bottom-0 { bottom: 0; }
.overflow-hidden { overflow: hidden; }
.invisible { visibility: hidden; }
.pointer-events-none { pointer-events: none; }
.border { border-width: 1px; border-style: solid; border-color: #e5e7eb; }
.border-0 { border-width: 0; }
.border-b { border-bottom-width: 1px; border-bottom-style: solid; }
.border-l-2 { border-left-width: 2px; border-left-style: solid; }
.border-r { border-right-width: 1px; border-right-style: solid; }
.border-black { border-color: #000; }
.rounded { border-radius: 0.25rem; }
.rounded-md { border-radius: 0.375rem; }
.rounded-lg { border-radius: 0.5rem; }
.p-1 { padding: 0.25rem; }
.p-3 { padding: 0.75rem; }
.px-1 { padding-left: 0.25rem; padding-right: 0.25rem; }
.px-2 { padding-left: 0.5rem; padding-right: 0.5rem; }
.px-3 { padding-left: 0.75rem; padding-right: 0.75rem; }
.py-1 { padding-top: 0.25rem; padding-bottom: 0.25rem; }
.py-2 { padding-top: 0.5rem; padding-bottom: 0.5rem; }
.pt-0\\.5 { padding-top: 0.125rem; }
.pb-1 { padding-bottom: 0.25rem; }
.pb-3 { padding-bottom: 0.75rem; }
.pr-2 { padding-right: 0.5rem; }
.font-normal { font-weight: 400; }
.leading-6 { line-height: 1.5rem; }
.text-xs { font-size: 0.75rem; line-height: 1rem; }
.text-base { font-size: 1rem; line-height: 1.5rem; }
.text-left { text-align: left; }
.text-right { text-align: right; }
.shadow-lg { box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1); }
` as const;

const STABLE_LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-gpu',
  '--font-render-hinting=none',
];

async function launchBrowser(): Promise<Browser> {
  if (process.platform !== 'linux') {
    const { chromium } = await import('playwright');
    return chromium.launch({
      headless: true,
      args: STABLE_LAUNCH_ARGS,
      timeout: 30000,
    });
  }

  const [{ default: serverlessChromium }, { chromium }] = await Promise.all([
    import('@sparticuz/chromium'),
    import('playwright-core'),
  ]);
  const executablePath = await serverlessChromium.executablePath();
  return chromium.launch({
    args: [...serverlessChromium.args, ...STABLE_LAUNCH_ARGS],
    executablePath,
    timeout: 30000,
  });
}

async function getBrowser(): Promise<Browser> {
  const g = globalThis as any;

  // Reuse the cached browser only if it is still alive. A cached promise can
  // resolve to a browser that has since been closed/crashed, which makes every
  // subsequent browser.newPage() throw "Target page, context or browser has
  // been closed". Drop it and relaunch when that happens.
  if (g.__pdfBrowserPromise) {
    try {
      const existing = await g.__pdfBrowserPromise;
      if (existing && existing.isConnected()) return existing;
    } catch {
      // cached launch failed; fall through and relaunch
    }
    g.__pdfBrowserPromise = null;
  }

  const promise = launchBrowser()
    .then((browser) => {
      // When the process dies later, invalidate the cache so the next request
      // relaunches instead of reusing a closed browser.
      browser.on('disconnected', () => {
        if (g.__pdfBrowserPromise === promise) g.__pdfBrowserPromise = null;
      });
      return browser;
    })
    .catch((err) => {
      if (g.__pdfBrowserPromise === promise) g.__pdfBrowserPromise = null;
      throw err;
    });

  g.__pdfBrowserPromise = promise;
  return promise;
}

function isBrowserClosedError(err: any): boolean {
  return /has been closed|Target page|browser has been closed|Target closed|Connection closed|Session closed|crash/i.test(
    String(err?.message ?? err)
  );
}

async function newPageWithRetry(): Promise<Awaited<ReturnType<Browser['newPage']>>> {
  const browser = await getBrowser();
  try {
    return await browser.newPage();
  } catch (err: any) {
    if (!isBrowserClosedError(err)) throw err;
    // The cached browser died between the health check and newPage. Force a
    // fresh launch and try exactly once more.
    (globalThis as any).__pdfBrowserPromise = null;
    const fresh = await getBrowser();
    return await fresh.newPage();
  }
}

async function renderHalf(half: HalfPayload | null, paper: Paper, settings: PaperSettings, halfW: number, sheetH: number): Promise<string | null> {
  if (!half || half.content.length === 0) return null;
  const safeW = settings.width > 0 ? settings.width : 560;
  const safeH = settings.height > 0 ? settings.height : 794;
  const safeSettings = { ...settings, width: safeW, height: safeH };
  const { renderToStaticMarkup } = await import('react-dom/server');
  const html = renderToStaticMarkup(
    React.createElement(PaperPage, {
      paper,
      pageContent: half.content,
      isFirstPage: half.isFirstPage,
      settings: safeSettings,
      allQuestions: paper.questions,
      staticRender: true,
    })
  );
  const preScale = Math.min(halfW / safeW, sheetH / safeH);
  const s = Number.isFinite(preScale) && preScale > 0 ? preScale.toFixed(6) : '1.000000';
  // height is intentionally omitted: it is measured in the browser (real content
  // height) and the per-page scale is recomputed so content is never clipped.
  return `
    <div class="page-anchor" style="width:${safeW}px;transform:scale(${s});transform-origin:center;">
      ${html}
    </div>`;
}

async function buildHtml(req: GenerateRequest): Promise<string> {
  const { paper, settings, spreads } = req;
  const safeW = settings.width > 0 ? settings.width : 560;
  const safeH = settings.height > 0 ? settings.height : 794;
  const sheetW = safeW * 2;
  const sheetH = safeH;
  const halfW = safeW;
  const sheets = [];
  for (let idx = 0; idx < spreads.length; idx++) {
    const sp = spreads[idx];
    const left = await renderHalf(sp.left, paper, settings, halfW, sheetH);
    const right = await renderHalf(sp.right, paper, settings, halfW, sheetH);
    const pageBreak =
      idx < spreads.length - 1
        ? 'page-break-after: always; break-after: page; '
        : '';
    sheets.push(`
    <div class="sheet" style="${pageBreak}">
      <div class="half">${left ?? ''}</div>
      <div class="half right">${right ?? ''}</div>
    </div>`);
  }

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <style>${katexCss}</style>
    <style>${solaimanLipiCss}</style>
    <style>${notoSerifBengaliCss}</style>
    <style>${tallyMarksCss}</style>
    <style>${baseCss(sheetW, sheetH, halfW)}</style>
  </head>
  <body>${sheets.join('\n')}</body>
</html>`;
}

async function renderPdf(html: string, settings: PaperSettings): Promise<Uint8Array> {
  const page = await newPageWithRetry();
  try {
    // 'domcontentloaded' avoids waiting forever on any stray network resource;
    // fonts are embedded so there is nothing external we need before printing.
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 30000 });
    // Fonts are embedded as data URIs, but cap the wait so a misbehaving font
    // can never hold the render past the platform's function timeout.
    await Promise.race([
      page.evaluate(() => document.fonts?.ready).catch(() => {}),
      new Promise((r) => setTimeout(r, 5000)),
    ]);
    // Let layout settle after webfonts load, then measure each page's real
    // content height and rescale it to fit its half without clipping.
    await new Promise((r) => setTimeout(r, 300));
    const halfW = settings.width > 0 ? settings.width : 560;
    const sheetH = settings.height > 0 ? settings.height : 794;
    await page.evaluate(
      (dims: { halfW: number; sheetH: number }) => {
        const HALF_W = dims.halfW;
        const SHEET_H = dims.sheetH;
        document.querySelectorAll('.page-anchor').forEach((a) => {
          const w = parseFloat((a as HTMLElement).style.width) || 0;
          const h = (a as HTMLElement).offsetHeight;
          if (w <= 0 || h <= 0) return;
          const s = Math.min(HALF_W / w, SHEET_H / h);
          (a as HTMLElement).style.height = h + 'px';
          (a as HTMLElement).style.transform = 'scale(' + s.toFixed(6) + ')';
        });
      },
      { halfW, sheetH }
    );
    await page.emulateMedia({ media: 'print' });
    const pdf = await page.pdf({
      preferCSSPageSize: true,
      printBackground: true,
      margin: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    return new Uint8Array(pdf);
  } finally {
    await page.close().catch(() => {});
  }
}

// A crashed/closed browser can fail at any step (newPage, setContent, pdf),
// not just when the page is created. Retry the whole render with a freshly
// launched browser so a transient crash never surfaces to the user.
async function renderPdfWithRetry(html: string, settings: PaperSettings): Promise<Uint8Array> {
  const MAX_ATTEMPTS = 3;
  let lastErr: any;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    try {
      return await renderPdf(html, settings);
    } catch (err: any) {
      lastErr = err;
      if (!isBrowserClosedError(err) || attempt === MAX_ATTEMPTS - 1) throw err;
      console.warn(`[api/pdf] browser died (attempt ${attempt + 1}/${MAX_ATTEMPTS}), relaunching:`, err?.message ?? err);
      (globalThis as any).__pdfBrowserPromise = null;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw lastErr;
}

export async function POST(req: NextRequest) {
  let body: GenerateRequest;
  try {
    body = (await req.json()) as GenerateRequest;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  if (!body.paper || !body.settings || !Array.isArray(body.spreads)) {
    return NextResponse.json({ error: 'Missing paper, settings, or spreads' }, { status: 400 });
  }
  if (!body.settings.width || !body.settings.height || body.settings.width <= 0 || body.settings.height <= 0) {
    return NextResponse.json({ error: 'Invalid page dimensions' }, { status: 400 });
  }
  if (body.spreads.length === 0) {
    return NextResponse.json({ error: 'No pages to render (add at least one question)' }, { status: 400 });
  }

  let html: string;
  try {
    html = await buildHtml(body);
  } catch (e: any) {
    console.error('[api/pdf] buildHtml failed:', e);
    return NextResponse.json({ error: 'Failed to build PDF HTML: ' + (e?.message ?? String(e)) }, { status: 500 });
  }

  try {
    const pdf = await renderPdfWithRetry(html, body.settings);
    return new NextResponse(pdf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="question-paper-booklet.pdf"',
      },
    });
  } catch (e: any) {
    console.error('[api/pdf] failed:', e);
    return NextResponse.json(
      { error: 'PDF generation failed: ' + (e?.message ?? String(e)) },
      { status: 500 }
    );
  }
}