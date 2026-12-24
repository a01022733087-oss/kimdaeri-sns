// Usage: node renderer/watchdog.mjs            (GitHub Actions에서 1시간마다)
//        WATCHDOG_TEST=1 node renderer/watchdog.mjs   (시험 알림 1건만 보내고 끝)
// 자동화 오류 감시. 노트북이 꺼져 있어도 GitHub에서 돈다. 기존 흐름(watch-blog·Make·render·clip-body)은 건드리지 않고 결과만 본다.
// 블로그 RSS의 최근 48시간 공개 글마다, 공개 뒤 1시간이 지났는데
//   ① SNS 게시 기록(docs/buffer-log.json)이 없거나
//   ② 클립 폰 알림 기록(docs/clip/body.json 줄 + 알림 대기열 비어 있음)이 없으면 문제로 본다.
//   ③ watch-blog·render·clip-body 워크플로가 최근 실패했어도 문제로 본다.
// SINCE(2026-12-24 19:00 KST) 이전에 공개된 글은 밀린 글이라 보지 않는다(사용자 결정 12/24: 지금부터 공개되는 글만 SNS에 올림).
// 문제가 있을 때만 ntfy 폰 알림 + GitHub 이슈(메일). 같은 문제는 한 번만 알린다(docs/watchdog-state.json).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const P = (...a) => path.join(ROOT, ...a);
const REPO = process.env.GITHUB_REPOSITORY || 'a01022733087-oss/kimdaeri-sns';
const TOKEN = process.env.GH_TOKEN || '';
const TOPIC = process.env.NTFY_TOPIC || 'kimdaeri-clip-b539095bbd';
const RSS = 'https://rss.blog.naver.com/kim__daeri.xml';
const SINCE = Date.parse('2026-12-24T10:00:00Z');
const GRACE_MS = 60 * 60 * 1000;
const WINDOW_MS = 48 * 60 * 60 * 1000;
const STATE = P('docs', 'watchdog-state.json');
const WORKFLOWS = ['watch-blog.yml', 'render.yml', 'clip-body.yml'];

const readJson = async (f, d) => JSON.parse(await fs.readFile(f, 'utf8').catch(() => JSON.stringify(d)));
const unesc = (s) => String(s).replace(/&middot;/g, '·').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const gh = async (url, opt = {}) => {
  const r = await fetch(`https://api.github.com${url}`, { ...opt, headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', 'User-Agent': 'kimdaeri-watchdog', ...(opt.headers || {}) } });
  if (!r.ok) throw new Error(`GitHub ${url} → ${r.status}`);
  return r.json();
};

async function alert(title, lines) {
  const body = lines.join('\n');
  const n = await fetch('https://ntfy.sh/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic: TOPIC, title, message: body.slice(0, 900), tags: ['warning'], priority: 4, click: `https://github.com/${REPO}/issues` }),
  });
  console.log(`[watchdog] ntfy ${n.status}`);
  if (!TOKEN) return;
  const md = ['@a01022733087-oss 자동화 확인 중 문제가 보였습니다.', '', ...lines.map((l) => `- ${l}`), '', "Claude에게 '자동화 오류 확인해줘'라고 알려 주세요. 해결되면 이 이슈를 닫아 주세요."].join('\n');
  const i = await gh(`/repos/${REPO}/issues`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, body: md, assignees: ['a01022733087-oss'] }) });
  console.log(`[watchdog] issue #${i.number}`);
}

if (process.env.WATCHDOG_TEST === '1') {
  await alert('⚠️ [시험] 자동화 오류 감시', ['[시험 알림입니다. 실제 문제 아님] 1시간마다 블로그 공개 글의 SNS 게시·클립 알림·자동화 실패를 확인하고, 문제 있을 때만 이렇게 알려 드립니다.']);
  process.exit(0);
}

const state = await readJson(STATE, { reported: {} });
state.reported ||= {};
const now = Date.now();
const problems = []; // {key, text}

// 글별 확인
const xml = await (await fetch(RSS, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
const tag = (s, t) => (s.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`)) || [])[1]?.trim() || '';
const posts = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, s]) => ({
  id: (tag(s, 'guid').match(/kim__daeri\/(\d+)/) || [])[1],
  title: unesc(tag(s, 'title')),
  pub: Date.parse(tag(s, 'pubDate')),
})).filter((p) => p.id && !isNaN(p.pub));
if (!posts.length) problems.push({ key: 'rss-empty', text: '블로그 RSS를 읽지 못했습니다.' });

const buffer = (await readJson(P('docs', 'buffer-log.json'), { posted: {} })).posted || {};
const clipRows = new Set((await readJson(P('docs', 'clip', 'body.json'), [])).map((r) => String(r.id)));
const clipQueue = new Set((await readJson(P('docs', 'clip', 'notify-queue.json'), [])).map((r) => String(r.id)));
// 12/24: 사용자는 GitHub 앱 Inbox로 받는다 → '📱 클립 올릴 차례' 이슈(본문에 /clip/v<글번호>.html)가 생겼는지도 본다.
let clipIssues = null;
if (TOKEN) {
  try { clipIssues = (await gh(`/repos/${REPO}/issues?state=all&per_page=100`)).filter((i) => i.title.startsWith('📱 클립')).map((i) => i.body || '').join('\n'); }
  catch (e) { console.log(`[watchdog] 이슈 목록 실패: ${e.message}`); }
}
for (const p of posts) {
  if (p.pub < SINCE || now - p.pub < GRACE_MS || now - p.pub > WINDOW_MS) continue;
  const short = p.title.split('|')[0].trim().slice(0, 40);
  if (!buffer[p.id]) problems.push({ key: `sns-${p.id}`, text: `SNS 게시 기록 없음: ${short}` });
  if (!clipRows.has(p.id)) problems.push({ key: `clip-${p.id}`, text: `클립 영상·알림 준비 안 됨: ${short}` });
  else if (clipQueue.has(p.id)) problems.push({ key: `clipq-${p.id}`, text: `클립 폰 알림이 아직 안 나감: ${short}` });
  else if (clipIssues !== null && !clipIssues.includes(`/clip/v${p.id}.html`)) problems.push({ key: `clipi-${p.id}`, text: `클립 알림 이슈(GitHub Inbox)가 안 생김: ${short}` });
}

// 워크플로 실패 확인(최근 48시간)
if (TOKEN) {
  for (const wf of WORKFLOWS) {
    try {
      const { workflow_runs: runs } = await gh(`/repos/${REPO}/actions/workflows/${wf}/runs?per_page=20`);
      for (const r of runs) {
        if (r.status !== 'completed' || !['failure', 'timed_out', 'startup_failure'].includes(r.conclusion)) continue;
        if (Date.parse(r.created_at) < Math.max(SINCE, now - WINDOW_MS)) continue;
        problems.push({ key: `run-${r.id}`, text: `${wf.replace('.yml', '')} 실패 (${r.created_at.slice(5, 16).replace('T', ' ')} UTC) ${r.html_url}` });
      }
    } catch (e) { problems.push({ key: `api-${wf}`, text: `${wf} 실행 기록을 못 읽음: ${e.message}` }); }
  }
}

const fresh = problems.filter((p) => !state.reported[p.key]);
console.log(`[watchdog] 확인 글 ${posts.filter((p) => p.pub >= SINCE).length}개, 문제 ${problems.length}건(새 ${fresh.length}건)`);
for (const p of problems) console.log(`  - ${p.text}`);
if (fresh.length) {
  await alert(`⚠️ 자동화 오류 ${fresh.length}건`, fresh.map((p) => p.text));
  for (const p of fresh) state.reported[p.key] = new Date(now).toISOString();
}
// 오래된 기록 정리(7일)
for (const [k, t] of Object.entries(state.reported)) if (now - Date.parse(t) > 7 * 864e5) delete state.reported[k];
await fs.writeFile(STATE, JSON.stringify(state, null, 2) + '\n');
