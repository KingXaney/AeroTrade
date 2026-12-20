// The front page's pictures (public/assets/landing): the app itself on the sample account, as a
// visitor sees it after "Take a look" (docs/specs/2026-12-20-take-a-look.md), without the bar that
// tells them so. Point it at a deployment for pages whose content the nightly jobs write:
//
//   QA_BASE_URL=https://… node scripts/qa/look-shots.mjs [name ...]
//
// It opens pages and presses nothing. The wide picture is a whole 1440×900 screen; the cards' are a
// 16:10 piece of one, starting at `from`, so what they show can be read at a card's width. Taken
// at twice the size and written as WebP.
import {createRequire} from 'node:module';
import {chromium} from 'playwright';
import {BASE, REPO_ROOT} from './lib.mjs';

const sharp = createRequire(`${REPO_ROOT}package.json`)('sharp');
const OUT = `${REPO_ROOT}public/assets/landing/`;
// `ready` is what the picture is of.
const SHOTS = [
    {name: 'portfolio', path: '/portfolio', ready: 'h1'},
    {name: 'strategies', path: '/strategies/momentum-12-1', ready: '#signal-board', from: '#signal-board', width: 582, above: 44},
    {name: 'trade', path: '/trade', ready: 'h1', from: 'h1', width: 1180, frames: 'canvas', scale: 1},
    {name: 'office', path: '/agent-world/office', ready: 'canvas', from: 'canvas', width: 1000, settle: 7000},
    {name: 'poker', path: '/poker', ready: 'h1', from: 'h1', width: 900},
    {name: 'lab', path: '/learn', ready: 'h1', from: 'h1', width: 1130},
    {name: 'topics', path: '/topics', ready: 'h1', from: 'h1', width: 960},
];
const wanted = process.argv.slice(2);

const browser = await chromium.launch({channel: 'chrome'});
const context = await browser.newContext({viewport: {width: 1440, height: 900}, deviceScaleFactor: 2});
const page = await context.newPage();
// An embed is drawn small in a picture taken at twice the size, so its page is taken at once.
const plain = await browser.newContext({viewport: {width: 1440, height: 900}});
const plainPage = await plain.newPage();
await plainPage.goto(`${BASE}/look`, {waitUntil: 'load', timeout: 90_000});
await page.goto(`${BASE}/look`, {waitUntil: 'load', timeout: 90_000});
for (const shot of SHOTS.filter((s) => wanted.length === 0 || wanted.includes(s.name))) {
    await take(shot, shot.scale === 1 ? plainPage : page, shot.scale ?? 2);
}
await browser.close();

async function take(shot, page, scale) {
    await page.goto(`${BASE}${shot.path}`, {waitUntil: 'load', timeout: 120_000});
    await page.locator(shot.ready).first().waitFor({timeout: 30_000});
    await page.addStyleTag({content: '[data-visitor-bar], nextjs-portal, [data-robot-tip], .robot-launcher {display: none !important}'});
    await page.evaluate(() => document.fonts.ready);
    // An embed draws in a document of its own: wait until one of them has painted its canvas.
    if (shot.frames) {
        for (let left = 60; left > 0; left--) {
            const drawn = await Promise.all(page.frames().slice(1).map((frame) => frame.evaluate((sel) => [...document.querySelectorAll(sel)].some((c) => c.width > 400 && c.getContext('2d')?.getImageData(c.width >> 1, 0, 1, c.height).data.some((v) => v > 0)), shot.frames).catch(() => false)));
            if (drawn.includes(true)) break;
            await page.waitForTimeout(500);
        }
    }
    await page.waitForTimeout(shot.settle ?? 2_000);   // charts draw, the 3D scenes settle
    const start = shot.from ? await page.locator(shot.from).first().boundingBox() : null;
    const clip = start && {x: Math.max(0, start.x - 24), y: Math.max(0, start.y - (shot.above ?? 20)), width: shot.width, height: Math.round(shot.width / 1.6)};
    // A piece inside the window is cut from a plain picture of it: Chrome draws an embed at the wrong
    // size in a clipped one. Only a piece further down the page is clipped, and no embed is there.
    const inside = clip && clip.y + clip.height <= 900;
    const png = await page.screenshot(clip && !inside ? {clip, fullPage: true} : {});
    const cut = inside ? {left: Math.round(clip.x * scale), top: Math.round(clip.y * scale), width: clip.width * scale, height: clip.height * scale} : null;
    const info = await (cut ? sharp(png).extract(cut) : sharp(png)).webp({quality: 82}).toFile(`${OUT}${shot.name}.webp`);
    console.log(shot.name, `${info.width}×${info.height}`, `${Math.round(info.size / 1024)} KB`);
}
