// Usage: node renderer/watch-blog.mjs
// 블로그 RSS를 10분마다 확인해서, 새 글이 있으면 Make 웹훅(시나리오 9024566의 첫 모듈)을 부른다.
// Make는 더 이상 RSS를 스스로 확인하지 않는다(12/14 변경: 무료 크레딧 절약). 이 감시기가 유일한 시작 신호다.
// 글마다 1번만 보낸다. 보내기에 실패한 글은 기록하지 않으므로 다음 실행에서 다시 보낸다.
// 환경변수
//   MAKE_WEBHOOK_URL  Make 웹훅 주소(GitHub Secret). 공개 저장소이므로 코드에 쓰지 않는다. 없으면 확인만 하고 끝낸다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RSS = 'https://rss.blog.naver.com/kim__daeri.xml';
const STATE = path.join(ROOT, 'docs', 'rss-seen.json');
const HOOK = (process.env.MAKE_WEBHOOK_URL || '').trim();

const state = JSON.parse(await fs.readFile(STATE, 'utf8').catch(() => '{}'));
state.seen ||= {};
const save = () => fs.writeFile(STATE, JSON.stringify(state, null, 2) + '\n');

const xml = await (await fetch(RSS, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
const tag = (s, t) => {
  const m = s.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`));
  return m ? m[1].trim() : '';
};
const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, s]) => {
  const guid = tag(s, 'guid');
  const id = (guid.match(/kim__daeri\/(\d+)/) || [])[1];
  const pub = new Date(tag(s, 'pubDate'));
  return {
    id,
    post: {
      title: tag(s, 'title'),
      url: tag(s, 'link'),
      description: tag(s, 'description'),
      dateCreated: isNaN(pub) ? '' : pub.toISOString(),
      guid,
    },
  };
}).filter((i) => i.id);
if (!items.length) { console.log('[watch] RSS에서 글을 찾지 못함'); process.exit(0); }

// 기록이 비어 있으면(처음 실행) 지금 있는 글은 이미 처리된 것으로 보고 보내지 않는다.
if (!Object.keys(state.seen).length) {
  const now = new Date().toISOString();
  for (const i of items) state.seen[i.id] = now;
  await save();
  console.log(`[watch] 처음 실행: 기존 글 ${items.length}개를 처리됨으로 기록(보내지 않음)`);
  process.exit(0);
}

const fresh = items.filter((i) => !state.seen[i.id]).reverse(); // 오래된 글부터
if (!fresh.length) { console.log(`[watch] 새 글 없음 (최신 ${items[0].id})`); process.exit(0); }
console.log(`[watch] 새 글 발견: ${fresh.map((i) => i.id).join(', ')}`);

if (!HOOK) { console.log('[watch] MAKE_WEBHOOK_URL 없음 → 보내지 않음(다음 실행에 다시 시도)'); process.exit(0); }

let failed = 0;
for (const i of fresh) {
  try {
    const r = await fetch(HOOK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(i.post),
    });
    const body = await r.text();
    if (!r.ok) throw new Error(`${r.status} ${body.slice(0, 200)}`);
    state.seen[i.id] = new Date().toISOString();
    await save();
    console.log(`[watch] Make 웹훅 전송 완료: ${i.id}`);
  } catch (e) {
    failed++;
    console.error(`[watch] Make 웹훅 전송 실패: ${i.id} → 다음 실행에 다시 시도. ${e.message}`);
  }
}
if (failed) process.exit(1);
