// Usage: node renderer/watch-blog.mjs
// 블로그 RSS를 확인해서 새 글이 있으면 Make 시나리오(새 글 → SNS)를 바로 실행시킨다.
// Make는 원래 2시간마다 RSS를 확인하는데, 이 감시기 덕분에 발행 후 10~20분 안에 SNS 제작·게시가 시작된다.
// Make의 RSS 모듈이 이미 처리한 글은 다시 처리하지 않으므로, Make의 2시간 주기 실행과 겹쳐도 중복되지 않는다.
// 환경변수
//   MAKE_API_TOKEN  Make API 토큰(권한 scenarios:run). 없으면 확인만 하고 끝낸다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RSS = 'https://rss.blog.naver.com/kim__daeri.xml';
const MAKE_RUN = 'https://eu1.make.com/api/v2/scenarios/9024566/run';
const STATE = path.join(ROOT, 'docs', 'rss-seen.json');
const TOKEN = (process.env.MAKE_API_TOKEN || '').trim();

const state = JSON.parse(await fs.readFile(STATE, 'utf8').catch(() => '{"lastId":"0","triggered":{}}'));
state.triggered ||= {};

const xml = await (await fetch(RSS, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
const ids = [...xml.matchAll(/<item>[\s\S]*?blog\.naver\.com\/kim__daeri\/(\d+)/g)].map((m) => m[1]);
if (!ids.length) { console.log('[watch] RSS에서 글을 찾지 못함'); process.exit(0); }

const fresh = ids.filter((id) => BigInt(id) > BigInt(state.lastId || '0') && !state.triggered[id]);
if (!fresh.length) { console.log(`[watch] 새 글 없음 (최신 ${ids[0]})`); process.exit(0); }
console.log(`[watch] 새 글 발견: ${fresh.join(', ')}`);

if (!TOKEN) { console.log('[watch] MAKE_API_TOKEN 없음 → Make는 원래 주기(2시간)로 처리'); process.exit(0); }

const r = await fetch(MAKE_RUN, {
  method: 'POST',
  headers: { Authorization: `Token ${TOKEN}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({ responsive: false }),
});
const body = await r.text();
if (!r.ok) { console.error(`[watch] Make 실행 요청 실패 ${r.status}: ${body.slice(0, 300)}`); process.exit(1); }
console.log(`[watch] Make 실행 요청 완료: ${body.slice(0, 200)}`);

const now = new Date().toISOString();
for (const id of fresh) state.triggered[id] = now;
state.lastId = fresh.reduce((a, b) => (BigInt(a) > BigInt(b) ? a : b), state.lastId || '0');
await fs.writeFile(STATE, JSON.stringify(state, null, 2) + '\n');
