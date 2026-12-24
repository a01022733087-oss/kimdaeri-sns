// Usage: node renderer/buffer-post.mjs kit.json
// 렌더링 결과(docs/p/<id>/)를 Buffer 새 API로 채널별 다형식 게시한다.
//   인스타: 캐러셀(card1~N) + 릴스(reel.mp4)  ※ 스토리는 기본 끔
//   스레드: 연결 글(captions.threads), 첫 글에 카드 이미지
//   페이스북: 기본 끔
// 12/20 사용자 결정(게시물 분석): 페이스북은 끈다(다시 켜려면 저장소 변수 BUFFER_FACEBOOK=on).
//   인스타 캐러셀은 같은 날 다시 켬(반응이 나온 유일한 형식, 릴스로 들어온 사람에게 피드 신뢰). 예전처럼 발행 때 바로 게시. 끄려면 BUFFER_CAROUSEL=off
// 인스타 캡션 마지막 줄 '프로필 링크에서 확인하세요'는 눌리지 않아 댓글 유도 문구로 바꾼다.
// 환경변수
//   BUFFER_API_KEY  없으면 아무것도 하지 않고 종료(0)
//   BUFFER_MODE     dry(기본) = 채널 확인과 게시 계획만 출력, 업로드·게시 없음
//                   queue     = 업로드 후 실제 게시 (방식은 BUFFER_SHARE)
//   BUFFER_SHARE    shareNow(기본, 블로그 발행과 함께 바로 게시) / addToQueue(채널 대기열 시간에 게시)
//   BUFFER_ONLY     쉼표 구분 게시 종류만 실행 (ig_carousel,ig_reel,ig_story,threads,facebook)
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isSitePost, addNotice, addThreadsNotice } from './site-notice.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.buffer.com';
const UPLOAD = 'https://uploads.buffer.com/uploads';
const KEY = process.env.BUFFER_API_KEY;
const MODE = (process.env.BUFFER_MODE || 'dry').trim();
const SHARE = (process.env.BUFFER_SHARE || 'shareNow').trim();
const ONLY = (process.env.BUFFER_ONLY || '').split(',').map((s) => s.trim()).filter(Boolean);

if (!KEY) { console.log('[buffer] BUFFER_API_KEY 없음 → 건너뜀'); process.exit(0); }
if (!['dry', 'queue'].includes(MODE)) { console.error(`[buffer] BUFFER_MODE=${MODE} 는 dry 또는 queue만 가능`); process.exit(1); }

let kit = JSON.parse(await fs.readFile(process.argv[2] || 'kit.json', 'utf8'));
if (kit && kit.kit) kit = typeof kit.kit === 'string' ? JSON.parse(kit.kit) : kit.kit;
const id = String(kit.url || '').match(/blog\.naver\.com\/kim__daeri\/(\d+)/)?.[1];
if (!id) { console.error('[buffer] kit.url에서 글번호를 찾지 못함'); process.exit(1); }
const dir = path.join(ROOT, 'docs', 'p', id);
const cap = kit.captions || {};

// ---- 중복 방지: docs/buffer-log.json 에 있는 글번호는 다시 게시하지 않는다 ----
const LOG = path.join(ROOT, 'docs', 'buffer-log.json');
const ledger = JSON.parse(await fs.readFile(LOG, 'utf8').catch(() => '{"posted":{}}'));
ledger.posted ||= {};
if (ledger.posted[id] && process.env.BUFFER_FORCE !== '1') {
  console.log(`[buffer] ${id} 는 이미 게시 기록이 있음(${ledger.posted[id]}) → 건너뜀`);
  process.exit(0);
}

// ---- GraphQL ----
// 열거형 값은 따옴표 없이 써야 해서 { $enum: 'reel' } 표시를 그대로 출력한다.
const E = (v) => ({ $enum: v });
const lit = (v) => {
  if (v && typeof v === 'object' && '$enum' in v) return v.$enum;
  if (Array.isArray(v)) return `[${v.map(lit).join(', ')}]`;
  if (v && typeof v === 'object') return `{ ${Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => `${k}: ${lit(x)}`).join(', ')} }`;
  return JSON.stringify(v);
};
async function gql(query) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await fetch(API, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    if (r.status === 429) { const s = Number(r.headers.get('retry-after')) || 30; console.log(`[buffer] 요청 한도, ${s}초 대기`); await sleep(s * 1000); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.errors) throw new Error(`GraphQL ${r.status}: ${JSON.stringify(j.errors || j).slice(0, 500)}`);
    return j.data;
  }
  throw new Error('GraphQL 요청 한도 초과가 계속됨');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- 채널 ----
const orgs = (await gql('query { account { organizations { id } } }')).account.organizations;
if (!orgs.length) throw new Error('Buffer 조직이 없음');
const orgId = orgs[0].id;
const channels = (await gql(`query { channels(input: { organizationId: ${lit(orgId)} }) { id name displayName service type isQueuePaused } }`)).channels;
console.log('[buffer] 채널:', channels.map((c) => `${c.service}/${c.type}/${c.displayName || c.name}${c.isQueuePaused ? '(대기열 일시정지)' : ''}`).join(', '));
const ch = (service) => channels.find((c) => c.service === service);
const ig = ch('instagram'), th = ch('threads'), fb = ch('facebook');
// 인스타 개인 계정(profile)은 알림 게시만 허용됨
const igScheduling = ig && ig.type === 'profile' ? 'notification' : 'automatic';

// ---- 파일 ----
const files = await fs.readdir(dir);
const cards = files.filter((f) => /^card\d+\.png$/.test(f)).sort((a, b) => parseInt(a.slice(4)) - parseInt(b.slice(4)));
const stories = files.filter((f) => /^story\d+\.png$/.test(f)).sort();
const reel = files.includes('reel.mp4') ? 'reel.mp4' : null;
if (!cards.length) throw new Error(`${dir} 에 card 이미지가 없음`);

// ---- 게시 계획 ----
const plan = [];
const add = (kind, channel, text, media, extra = {}) => {
  if (ONLY.length && !ONLY.includes(kind)) return;
  if (!channel) { console.log(`[buffer] ${kind}: 연결된 채널 없음 → 건너뜀`); return; }
  plan.push({ kind, channel, text, media, ...extra });
};
const IG_CTA = '댓글에 ‘자료’ 남기시면 원문 링크를 보내드려요';
const notice = await isSitePost(kit, id);
console.log(`[notice] 직원 표시 ${notice.site ? '붙임' : '안 붙임'} (${notice.by})`);
const igBase = (() => {
  const t = String(cap.instagram || kit.title || '').replace(/\s+$/, '');
  if (/프로필 링크에서 확인하세요$/.test(t)) return t.replace(/프로필 링크에서 확인하세요$/, IG_CTA);
  return t.includes(IG_CTA) ? t : t + '\n\n' + IG_CTA;
})();
const igText = notice.site ? addNotice(igBase) : igBase;
const on = (name) => (process.env[name] || '').trim() === 'on';
if ((process.env.BUFFER_CAROUSEL || '').trim() !== 'off') add('ig_carousel', ig, igText, cards.slice(0, 10), { meta: { instagram: { type: E('post'), shouldShareToFeed: true } }, scheduling: igScheduling });
if (reel) add('ig_reel', ig, igText, [reel], { meta: { instagram: { type: E('reel'), shouldShareToFeed: true } }, scheduling: igScheduling });
// 스토리는 12/13 사용자 결정으로 기본 끔 (팔로워가 적어 효과 없음). 저장소 변수 BUFFER_STORY=on 이면 다시 게시
if ((process.env.BUFFER_STORY || '').trim() === 'on') stories.forEach((s, i) => add('ig_story', ig, '', [s], { meta: { instagram: { type: E('story'), shouldShareToFeed: false } }, scheduling: igScheduling, label: `story${i + 1}` }));
const thrBase = (Array.isArray(cap.threads) ? cap.threads : [cap.threads]).filter(Boolean);
const thr = notice.site ? addThreadsNotice(thrBase) : thrBase;
if (thr.length) add('threads', th, thr[0], cards.slice(0, 10), { thread: thr });
if (on('BUFFER_FACEBOOK')) add('facebook', fb, (notice.site && cap.facebook ? addNotice(cap.facebook) : cap.facebook) || igText, cards.slice(0, 10), { meta: { facebook: { type: E('post') } } });

console.log(`[buffer] 모드=${MODE}, 글번호=${id}, 게시 ${plan.length}건`);
for (const p of plan) console.log(`  - ${p.kind}${p.label ? '(' + p.label + ')' : ''} → ${p.channel.service}: 미디어 ${p.media.join(',')} / 글 ${String(p.text).slice(0, 30).replace(/\n/g, ' ')}…`);
if (MODE === 'dry') { console.log('[buffer] dry 모드라 업로드·게시하지 않음'); process.exit(0); }

// ---- 업로드 (같은 파일은 한 번만) ----
const assets = {};
async function upload(name) {
  if (assets[name]) return assets[name];
  const buf = await fs.readFile(path.join(dir, name));
  const b64 = (s) => Buffer.from(s).toString('base64');
  const r = await fetch(UPLOAD, { method: 'POST', body: buf, headers: {
    Authorization: `Bearer ${KEY}`, 'Tus-Resumable': '1.0.0', 'Content-Type': 'application/offset+octet-stream',
    'Upload-Length': String(buf.length), 'Upload-Metadata': `filename ${b64(`${id}_${name}`)},organizationId ${b64(orgId)}` } });
  if (r.status === 429) { await sleep((Number(r.headers.get('retry-after')) || 60) * 1000); return upload(name); }
  if (r.status !== 201 && r.status !== 200 && r.status !== 202) throw new Error(`업로드 실패 ${name}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  let a = await r.json();
  for (let wait = 5000; a.status && a.status !== 'ready'; wait = Math.min(wait * 2, 60000)) {
    if (a.status === 'failed') throw new Error(`미디어 처리 실패 ${name}`);
    await sleep(wait);
    a = (await gql(`query { assets(input: { organizationId: ${lit(orgId)}, ids: [${lit(a.id)}] }) { id status } }`)).assets[0];
  }
  console.log(`[buffer] 업로드 ${name} → ${a.id}`);
  return (assets[name] = { id: a.id, video: name.endsWith('.mp4') });
}
const assetList = async (names) => {
  const out = [];
  for (const n of names) { const a = await upload(n); out.push(a.video ? { video: { id: a.id } } : { image: { id: a.id } }); }
  return out;
};

// ---- 게시 ----
const results = [];
for (const p of plan) {
  const input = { text: p.text, channelId: p.channel.id, schedulingType: E(p.scheduling || 'automatic'), mode: E(SHARE) };
  if (p.thread) {
    const first = await assetList(p.media);
    input.metadata = { threads: { thread: p.thread.map((t, i) => ({ text: t, assets: i === 0 ? first : [] })) } };
  } else {
    input.assets = await assetList(p.media);
    if (p.meta) input.metadata = p.meta;
  }
  const q = (inp) => `mutation { createPost(input: ${lit(inp)}) { ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }`;
  const send = async (inp) => { try { return (await gql(q(inp))).createPost; } catch (e) { return { message: e.message }; } };
  let res = await send(input);
  // 즉시 게시가 거절되면 대기열(addToQueue)로 다시 시도해서 게시 자체는 놓치지 않는다
  if (res?.message && SHARE !== 'addToQueue') {
    console.log(`[buffer] ${SHARE} 거절(${res.message}) → addToQueue로 재시도`);
    res = await send({ ...input, mode: E('addToQueue') });
  }
  const ok = !!res?.post;
  results.push({ kind: p.kind + (p.label ? `(${p.label})` : ''), ok, detail: ok ? `${res.post.id} ${res.post.dueAt || ''}` : res?.message });
  console.log(`[buffer] ${ok ? '완료' : '실패'} ${p.kind}${p.label ? '(' + p.label + ')' : ''}: ${ok ? res.post.id + ' ' + (res.post.dueAt || '') : res?.message}`);
}
await fs.writeFile(path.join(dir, 'buffer.json'), JSON.stringify({ at: new Date().toISOString(), mode: MODE, results }, null, 2));
// 하나라도 대기열에 들어갔으면 기록 (재실행 시 중복 게시 방지)
if (results.some((r) => r.ok)) {
  ledger.posted[id] = `${new Date().toISOString()} ${results.filter((r) => r.ok).map((r) => r.kind).join(',')}`;
  await fs.writeFile(LOG, JSON.stringify(ledger, null, 2) + '\n');
}
if (results.some((r) => !r.ok)) process.exitCode = 1;
