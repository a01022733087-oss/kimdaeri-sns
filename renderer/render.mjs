// Usage: node renderer/render.mjs kit.json
// Validates the content kit against the blog post, renders cards/stories/reel into docs/p/<id>/,
// and records the post in docs/posts.json (used by the link page).
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOPICS = ['세금', '내집마련', '아파트외관', '청약', '재개발재건축', '부산풍경', '대출금리', '신혼부부청년', '교통', '전월세'];

function fail(msg) { console.error('KIT_INVALID: ' + msg); process.exit(1); }

// ---- load kit (Make may send it as an object or as a JSON string) ----
let kit = JSON.parse(await fs.readFile(process.argv[2], 'utf8'));
if (typeof kit === 'string') kit = JSON.parse(kit);
if (kit && kit.kit) kit = typeof kit.kit === 'string' ? JSON.parse(kit.kit) : kit.kit;

// ---- structure checks ----
// 발행 전 미리 만들기(12/14): kit.draft = 원고 이름(영문·숫자·-). 원고는 pre/<draft>/draft.md, 결과는 docs/pre/<draft>/.
const PRE = kit.draft ? String(kit.draft) : '';
if (PRE && !/^[a-z0-9-]{3,60}$/.test(PRE)) fail('draft must be a-z0-9- (3~60)');
const m = String(kit.url || '').match(/blog\.naver\.com\/kim__daeri\/(\d+)/);
if (!m && !PRE) fail('url must be a kim__daeri blog post');
kit.id = m ? m[1] : 'pre-' + PRE;
if (!kit.cover?.headline) fail('cover.headline missing');
if (!Array.isArray(kit.cards) || kit.cards.length < 3 || kit.cards.length > 6) fail('cards must have 3~6 items');
for (const [i, c] of kit.cards.entries()) {
  if (!c.headline) fail(`cards[${i}].headline missing`);
  if (!['rows', 'checks', 'stack', 'boxes', 'bullets'].includes(c.type)) fail(`cards[${i}].type invalid`);
}
if (!TOPICS.includes(kit.topic)) kit.topic = '아파트외관';

// ---- content checks against the published post ----
const allText = JSON.stringify({ hook: kit.hook, cover: kit.cover, cards: kit.cards, cta: kit.cta, story: kit.story, captions: kit.captions });
const banned = [/네이버(에서|에)?\s*['"‘“]?[^'"’”]{0,20}['"’”]?\s*검색/, /검색해\s*(보세요|주세요)/, /투자\s*(추천|권유)/, /100%\s*(수익|보장)/];
for (const b of banned) if (b.test(allText)) fail('banned phrase: ' + b);
// '무조건'은 단정 표현만 막는다. 블로그 FAQ처럼 묻는 문장("무조건 면제될까요?")은 허용.
if (/무조건/.test(allText.replace(/무조건[^.!?\\"]{0,40}\?/g, ''))) fail('banned phrase: 무조건 (질문 문장에서만 허용)');

let body = '';
if (PRE) {
  body = await fs.readFile(path.join(ROOT, 'pre', PRE, 'draft.md'), 'utf8').catch(() => '');
  if (!body) fail('pre/' + PRE + '/draft.md missing (number check needs the draft)');
} else try {
  const r = await fetch(`https://m.blog.naver.com/PostView.naver?blogId=kim__daeri&logNo=${kit.id}`, { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } });
  body = (await r.text()).replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ');
} catch (e) { console.warn('could not fetch post for number check: ' + e.message); }
if (body) {
  const norm = (s) => s.replace(/[\s,]/g, '');
  const bodyN = norm(body);
  // every number (with its unit) used in the kit must appear in the post
  const nums = [...new Set((allText.match(/\d[\d,.]*(억원|억|만원|만|천만원|%|원|㎡|세대|년|월|일|개월|배|명)?/g) || []).map(norm))]
    .filter((n) => n.replace(/\D/g, '').length >= 1 && !/^\d{1,2}$/.test(n) && !/^(19|20)\d{2}$/.test(n) && !n.startsWith(kit.id));
  const missing = nums.filter((n) => !bodyN.includes(n) && !bodyN.includes(n.replace(/(억원|만원)$/, (u) => u[0])));
  if (missing.length) fail('numbers not found in the post: ' + missing.join(', '));
}

// ---- choose template + background (rotate, avoid repeats) ----
const postsFile = path.join(ROOT, 'docs', 'posts.json');
let posts = [];
try { posts = JSON.parse(await fs.readFile(postsFile, 'utf8')); } catch {}
posts = posts.filter((p) => p.id !== kit.id);
const tpl = Number.isInteger(kit.template) ? kit.template : posts.length % 3;
const bgFiles = (await fs.readdir(path.join(ROOT, 'bg'))).filter((f) => f.endsWith('.png'));
const pick = (kind) => {
  let cands = bgFiles.filter((f) => f.startsWith(kit.topic + '_' + kind));
  if (!cands.length) cands = bgFiles.filter((f) => f.includes('_' + kind + '_'));
  const used = posts.filter((p) => p.topic === kit.topic).length;
  const last = posts[0]?.bg;
  let f = cands.sort()[used % cands.length];
  if (cands.length > 1 && f && last && f.replace('story', 'feed') === last) f = cands[(used + 1) % cands.length];
  return f;
};
const bgFeed = pick('feed'), bgStory = pick('story');
const dataUrl = async (f) => f ? 'data:image/png;base64,' + (await fs.readFile(path.join(ROOT, 'bg', f))).toString('base64') : null;

// ---- render ----
const out = PRE ? path.join(ROOT, 'docs', 'pre', PRE) : path.join(ROOT, 'docs', 'p', kit.id);
// 12/24: clip-body가 넣어 둔 본문 영상(body.mp4)은 지우지 않고 살려 둔다.
const keepBody = await fs.readFile(path.join(out, 'body.mp4')).catch(() => null);
await fs.rm(out, { recursive: true, force: true });
await fs.mkdir(out, { recursive: true });
if (keepBody) await fs.writeFile(path.join(out, 'body.mp4'), keepBody);
const tmp = await fs.mkdtemp(path.join(ROOT, '.frames-'));
const browser = await puppeteer.launch({ args: ['--no-sandbox', '--allow-file-access-from-files'] });
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.join(ROOT, 'renderer', 'render.html')).href);
  const info = await page.evaluate((k, t, a, b) => window.setup(k, t, a, b), kit, tpl, await dataUrl(bgFeed), await dataUrl(bgStory));
  for (let i = 0; i < info.slides; i++) await fs.writeFile(path.join(out, `card${i + 1}.png`), Buffer.from(await page.evaluate((i) => window.still('feed', i), i), 'base64'));
  for (let n = 0; n < 3; n++) await fs.writeFile(path.join(out, `story${n + 1}.png`), Buffer.from(await page.evaluate((n) => window.still('story', n), n), 'base64'));
  const { fps, frames, ctaFrom } = await page.evaluate(() => window.videoInfo());
  const renderFrames = async (from) => {
    for (let f = from; f < frames; f += 15) {
      const batch = await page.evaluate((f, n) => { const r = []; for (let k = f; k < f + n; k++) r.push(window.frame(k)); return r; }, f, Math.min(15, frames - f));
      for (let j = 0; j < batch.length; j++) await fs.writeFile(path.join(tmp, `f${String(f + j).padStart(4, '0')}.jpg`), Buffer.from(batch[j], 'base64'));
    }
  };
  const encode = (name) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-i', path.join(tmp, 'f%04d.jpg'),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'medium', '-crf', '20', '-movflags', '+faststart', path.join(out, name)]);
  // 발행 전(블로그 본문용) 영상은 끝 화면을 'blog'로. 발행 후엔 릴스(reel.mp4)와 네이버 클립(clip.mp4) 두 가지를 만든다.
  // 두 영상은 끝 화면만 달라서, 클립은 끝 장면 프레임만 다시 그린다.
  await page.evaluate((v) => window.setVariant(v), PRE ? 'blog' : 'reel');
  await renderFrames(0);
  encode('reel.mp4');
  if (!PRE) {
    await page.evaluate(() => window.setVariant('clip'));
    await renderFrames(ctaFrom);
    encode('clip.mp4');
  }
  console.log(JSON.stringify({ id: kit.id, template: info.tpl, bgFeed, bgStory, slides: info.slides, frames }));
} finally {
  await browser.close();
  await fs.rm(tmp, { recursive: true, force: true });
}

// ---- record ----
await fs.writeFile(path.join(out, 'kit.json'), JSON.stringify(kit, null, 2));
if (PRE) { console.log(`[pre] docs/pre/${PRE}/reel.mp4 준비 완료 (발행 전, 링크 페이지·Buffer 기록 안 함)`); process.exit(0); }
posts.unshift({ id: kit.id, url: kit.url, title: kit.title || kit.cover.headline.replace(/[\[\]\n]/g, ' '), topic: kit.topic,
  date: new Date().toISOString().slice(0, 10), template: tpl, bg: bgFeed, slides: kit.cards.length + 2 });
await fs.writeFile(postsFile, JSON.stringify(posts.slice(0, 200), null, 2));
