// Usage:
//   node renderer/clip-body.mjs watch    새 공개 글을 찾아, 대기 영상(clip-pending/, 암호화)이 있으면 폰 클립 올리기 화면을 만든다.
//   node renderer/clip-body.mjs notify   watch가 만든 알림 대기열(docs/clip/notify-queue.json)을 ntfy로 보낸다(push 뒤에 실행).
//   node renderer/clip-body.mjs list     docs/clip/body.json으로 순서 목록(docs/clip/body.html)만 다시 만든다.
// 블로그 본문 영상 → 네이버 블로그 [클립] 탭(앱 전용)으로 사용자가 폰에서 올리게 돕는다. 기존 Make·Buffer·render 흐름과 별개다.
// 공개 전 글의 영상·제목은 clip-pending/<키>.mp4.enc / .json.enc 로 암호화해 둔다(키 = GitHub Secret CLIP_KEY).
// 글이 공개된 뒤에만 docs/(공개 페이지)에 풀어 놓는다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SITE_NOTICE, isSitePost } from './site-notice.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'a01022733087-oss/kimdaeri-sns';
const PAGES = 'https://a01022733087-oss.github.io/kimdaeri-sns';
const RSS = 'https://rss.blog.naver.com/kim__daeri.xml';
const TOPIC = process.env.NTFY_TOPIC || 'kimdaeri-clip-b539095bbd';
const KEY = (process.env.CLIP_KEY || '').trim();
const P = (...a) => path.join(ROOT, ...a);
const SEEN = P('docs', 'clip', 'body-seen.json');
const ROWS = P('docs', 'clip', 'body.json');
const QUEUE = P('docs', 'clip', 'notify-queue.json');
const PEND = P('clip-pending');
const RETRY_H = 72; // 영상이 늦게 올라올 수 있어 공개 뒤 72시간까지 다시 찾는다.

const readJson = async (f, d) => JSON.parse(await fs.readFile(f, 'utf8').catch(() => JSON.stringify(d)));
const writeJson = (f, v) => fs.writeFile(f, JSON.stringify(v, null, 2) + '\n');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s) => String(s).replace(/&middot;/g, '·').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const norm = (s) => unesc(s).replace(/[\s|·,.?!:'"()\[\]~\-–—]/g, '').toLowerCase();

const style = `body{font-family:-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;margin:0;background:#f4f5f7;color:#191f28}
main{max-width:520px;margin:0 auto;padding:16px}h1{font-size:19px;margin:8px 0 4px}p.s{color:#6b7684;font-size:13px;margin:0 0 14px}
.box{background:#fff;border-radius:14px;padding:14px;margin-bottom:12px}.box b{display:block;font-size:13px;color:#6b7684;margin-bottom:6px}
pre{white-space:pre-wrap;font-family:inherit;font-size:15px;margin:0 0 10px;line-height:1.5}
a.btn,button{display:block;width:100%;box-sizing:border-box;text-align:center;border:0;border-radius:10px;padding:13px;font-size:16px;font-weight:700;background:#03c75a;color:#fff;text-decoration:none}
button.g{background:#e8f3ff;color:#1b64da}video{width:100%;border-radius:12px;background:#000;max-height:60vh}
ol{padding-left:20px;margin:0;line-height:1.7;font-size:15px}li a{color:#1b64da}`;
const copyBtn = (label, text) => `<pre>${esc(text)}</pre><button class="g" onclick="cp(this,${esc(JSON.stringify(text))})">${label} 복사</button>`;

export function clipTexts(blogTitle, hook, site = false) {
  const title = (String(hook || '').replace(/\s+/g, ' ').trim() || blogTitle).slice(0, 60);
  // 12/24 사용자: 분양 현장 글(카테고리 '김대리 분양 현장')은 설명 첫 줄에 직원 표시.
  const desc = `${site ? SITE_NOTICE + '\n' : ''}${blogTitle}\n\n자세한 내용은 영상 속 블로그 태그를 눌러 확인하세요.\n\n#부산부동산 #부산아파트 #집값읽어주는김대리`;
  return { title, desc };
}

async function writePage(id, blogTitle, hook, site = false) {
  const url = `https://blog.naver.com/kim__daeri/${id}`;
  const { title, desc } = clipTexts(blogTitle, hook, site);
  const raw = `https://raw.githubusercontent.com/${REPO}/main/docs/p/${id}/body.mp4`;
  const page = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>클립 올리기 · ${esc(blogTitle)}</title><meta name="robots" content="noindex"><style>${style}</style></head><body><main>
<p class="s"><a href="body.html">← 순서 목록</a></p><h1>블로그 클립 올리기 (본문 영상)</h1><p class="s">${esc(blogTitle)}</p>
<div class="box"><b>① 영상 저장</b><video src="../p/${id}/body.mp4" controls playsinline preload="metadata"></video>
<p class="s" style="margin:8px 0">아이폰: 영상 재생 → 공유 → 비디오 저장 · 안드로이드: 아래 버튼</p><a class="btn" href="${raw}" download="kimdaeri-${id}.mp4">영상 내려받기</a></div>
<div class="box"><b>② 블로그 주소 (정보 스티커에 붙여넣기)</b>${copyBtn('주소', url)}</div>
<div class="box"><b>③ 제목</b>${copyBtn('제목', title)}</div>
<div class="box"><b>④ 설명</b>${copyBtn('설명', desc)}</div>
<div class="box"><b>올리는 순서</b><ol><li>네이버 블로그 앱 → 아래 가운데 <b style="display:inline;color:#191f28">+</b> → 클립 만들기</li><li>방금 저장한 영상 선택 → 다음</li><li>정보 스티커 → 블로그 → ② 주소 붙여넣기</li><li>③ 제목, ④ 설명 붙여넣기 → 올리기</li><li><a href="body.html">순서 목록</a>으로 돌아가 '올림' 체크</li></ol></div>
</main><script>function cp(b,t){navigator.clipboard.writeText(t).then(()=>{const o=b.textContent;b.textContent='복사됨 ✓';setTimeout(()=>b.textContent=o,1500)})}</script></body></html>
`;
  await fs.mkdir(P('docs', 'clip'), { recursive: true });
  await fs.writeFile(P('docs', 'clip', `v${id}.html`), page);
  return { title, url };
}

export async function buildList() {
  const rows = await readJson(ROWS, []);
  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>블로그 클립 올리기 순서</title><meta name="robots" content="noindex"><style>${style} li{margin-bottom:12px}label{font-size:13px;color:#6b7684}</style></head><body><main>
<h1>블로그 클립 올리기 순서 (본문 영상 ${rows.length}편)</h1><p class="s">위에서부터(오래된 글부터) 하나씩. 한꺼번에 올리지 말고 몇 분 간격으로 올려 주세요. 올린 건 '올림'을 체크하면 이 폰에 기억됩니다. 새 글이 공개되면 맨 아래에 저절로 추가됩니다.</p>
<div class="box"><ol>${rows.map((r) => `<li><a href="${r.page}">${esc(r.title)}</a><br><label><input type="checkbox" data-id="${r.id}"> 올림</label></li>`).join('')}</ol></div>
</main><script>document.querySelectorAll('input[data-id]').forEach(c=>{const k='clipdone-'+c.dataset.id;c.checked=localStorage.getItem(k)==='1';c.onchange=()=>localStorage.setItem(k,c.checked?'1':'0')})</script></body></html>
`;
  await fs.writeFile(P('docs', 'clip', 'body.html'), html);
}

// 공개된 글 하나를 목록에 넣는다(영상 파일은 이미 docs/p/<id>/body.mp4 에 있어야 함).
export async function addPost(id, blogTitle, hook, { notify = true, site = false } = {}) {
  const { title, url } = await writePage(id, blogTitle, hook, site);
  const rows = (await readJson(ROWS, [])).filter((r) => r.id !== id);
  rows.push({ id, page: `v${id}.html`, title: blogTitle });
  await writeJson(ROWS, rows);
  await buildList();
  if (notify) {
    const q = await readJson(QUEUE, []);
    q.push({ id, blogTitle, title, url });
    await writeJson(QUEUE, q);
  }
}

function decrypt(file, out) {
  const args = ['enc', '-d', '-aes-256-cbc', '-pbkdf2', '-iter', '100000', '-md', 'sha256', '-pass', 'env:CLIP_KEY', '-in', file];
  if (out) { execFileSync('openssl', [...args, '-out', out]); return null; }
  return execFileSync('openssl', args).toString('utf8');
}

async function pendingList() {
  const files = await fs.readdir(PEND).catch(() => []);
  const out = [];
  for (const f of files.filter((x) => x.endsWith('.json.enc'))) {
    try { out.push({ key: f.replace(/\.json\.enc$/, ''), ...JSON.parse(decrypt(path.join(PEND, f))) }); }
    catch (e) { console.log(`[clip-body] ${f} 풀기 실패: ${e.message.slice(0, 80)}`); }
  }
  return out;
}

async function watch() {
  if (!KEY) { console.log('[clip-body] CLIP_KEY 없음 → 건너뜀'); return; }
  const xml = await (await fetch(RSS, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
  const tag = (s, t) => (s.match(new RegExp(`<${t}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${t}>`)) || [])[1]?.trim() || '';
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, s]) => ({
    id: (tag(s, 'guid').match(/kim__daeri\/(\d+)/) || tag(s, 'link').match(/kim__daeri\/(\d+)/) || [])[1],
    title: unesc(tag(s, 'title')),
  })).filter((i) => i.id).reverse(); // 오래된 글부터
  const seen = await readJson(SEEN, {});
  const rows = await readJson(ROWS, []);
  const now = Date.now();
  const todo = items.filter((i) => {
    const s = seen[i.id];
    if (!s) return true;
    return s.status === 'no-video' && now - Date.parse(s.at) < RETRY_H * 3600e3;
  });
  if (!todo.length) { console.log('[clip-body] 새 공개 글 없음'); return; }
  const pend = await pendingList();
  for (const i of todo) {
    if (rows.some((r) => r.id === i.id)) { seen[i.id] = { status: 'done', at: seen[i.id]?.at || new Date().toISOString() }; continue; }
    const m = pend.find((p) => p.logNo === i.id) || pend.find((p) => p.title && norm(p.title) === norm(i.title));
    if (!m) {
      if (!seen[i.id]) { seen[i.id] = { status: 'no-video', at: new Date().toISOString() }; console.log(`[clip-body] ${i.id} 대기 영상 없음(${RETRY_H}시간 동안 다시 찾음): ${i.title}`); }
      continue;
    }
    await fs.mkdir(P('docs', 'p', i.id), { recursive: true });
    decrypt(path.join(PEND, `${m.key}.mp4.enc`), P('docs', 'p', i.id, 'body.mp4'));
    const { site, by } = await isSitePost({ title: i.title, tags: [] }, i.id).catch(() => ({ site: false, by: '확인 실패' }));
    console.log(`[clip-body] ${i.id} 현장 글 여부: ${site} (${by})`);
    await addPost(i.id, i.title, m.hook, { site });
    await fs.rm(path.join(PEND, `${m.key}.mp4.enc`), { force: true });
    await fs.rm(path.join(PEND, `${m.key}.json.enc`), { force: true });
    seen[i.id] = { status: 'done', at: new Date().toISOString() };
    console.log(`[clip-body] ${i.id} 준비 완료: ${i.title}`);
  }
  await writeJson(SEEN, seen);
}

// 12/24: 사용자는 GitHub 앱 Inbox(이슈 알림)로 받아 왔다 → ntfy와 함께 github-actions 봇이 이슈를 만든다(본인 계정 이슈는 알림이 안 감).
const GH = (process.env.GH_TOKEN || '').trim();
const OWNER = 'a01022733087-oss';
async function gh(pathname, opt = {}) {
  const res = await fetch(`https://api.github.com/repos/${REPO}${pathname}`, {
    ...opt,
    headers: { Authorization: `Bearer ${GH}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'kimdaeri-clip' },
  });
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => null) };
}
export async function issue(n) {
  if (!GH) { console.log('[clip-body] GH_TOKEN 없음 → 이슈 건너뜀'); return false; }
  const title = `📱 클립 올릴 차례: ${n.blogTitle}`.slice(0, 240);
  const found = await gh(`/issues?state=all&per_page=50&creator=app%2Fgithub-actions`);
  if (found.ok && found.json?.some((i) => i.title === title)) { console.log(`[clip-body] ${n.id} 이슈 이미 있음`); return true; }
  const body = `@${OWNER} 새 글의 클립 영상이 준비됐어요. 폰에서 아래 링크를 열면 영상 저장, 블로그 주소·제목·설명 복사를 한 화면에서 할 수 있어요.\n\n👉 ${PAGES}/clip/v${n.id}.html\n\n영상 바로 받기: https://raw.githubusercontent.com/${REPO}/main/docs/p/${n.id}/body.mp4\n\n다 올리면 이 이슈를 닫아 주세요.\n`;
  const r = await gh('/issues', { method: 'POST', body: JSON.stringify({ title, body, assignees: [OWNER] }) });
  console.log(`[clip-body] ${n.id} → 이슈 ${r.status} ${r.json?.number ? '#' + r.json.number : ''}`);
  return r.ok;
}

async function listIssue(n) {
  if (!GH) return false;
  const title = n.title || '📱 클립 밀린 목록';
  const found = await gh(`/issues?state=all&per_page=50&creator=app%2Fgithub-actions`);
  if (found.ok && found.json?.some((i) => i.title === title)) { console.log('[clip-body] 묶음 이슈 이미 있음'); return true; }
  const lines = n.list.map((r, k) => `${k + 1}. ${r.title.split('|')[0].trim()} 👉 ${PAGES}/clip/v${r.id}.html`);
  const body = `@${OWNER} 아직 블로그 클립에 안 올린 글 ${n.list.length}편입니다. 오래된 글부터, 몇 분 간격으로 하나씩 올려 주세요. 링크를 열면 영상 저장·주소·제목·설명 복사를 한 화면에서 할 수 있어요.\n\n${lines.join('\n')}\n\n전체 순서 목록: ${PAGES}/clip/body.html\n\n다 올리면 이 이슈를 닫아 주세요.\n`;
  const r = await gh('/issues', { method: 'POST', body: JSON.stringify({ title, body, assignees: [OWNER] }) });
  console.log(`[clip-body] 묶음 이슈 ${r.status} ${r.json?.number ? '#' + r.json.number : ''}`);
  return r.ok;
}

async function notify() {
  const q = await readJson(QUEUE, []);
  if (!q.length) { console.log('[clip-body] 보낼 알림 없음'); return; }
  const left = [];
  for (const n of q) {
    if (n.list) { // 밀린 글 묶음 이슈 1개(ntfy 없음)
      if (!await listIssue(n).catch((e) => { console.log(`[clip-body] 묶음 이슈 오류 ${e.message}`); return false; })) left.push(n);
      continue;
    }
    const res = n.ntfyDone ? { ok: true, status: '이미 보냄' } : await fetch('https://ntfy.sh/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: TOPIC,
        title: '📱 클립 올릴 차례',
        message: `${n.blogTitle}\n누르면 영상 저장·제목·설명 복사 화면이 열려요`,
        click: `${PAGES}/clip/v${n.id}.html`,
        attach: `https://raw.githubusercontent.com/${REPO}/main/docs/p/${n.id}/body.mp4`,
        filename: `kimdaeri-${n.id}.mp4`,
        tags: ['movie_camera'],
      }),
    });
    console.log(`[clip-body] ${n.id} → ntfy ${res.status}`);
    const okIssue = n.issued || await issue(n).catch((e) => { console.log(`[clip-body] 이슈 오류 ${e.message}`); return false; });
    if (!okIssue) left.push({ ...n, ntfyDone: n.ntfyDone || res.ok });
    else if (!res.ok && !n.ntfyDone) left.push({ ...n, issued: true });
  }
  await writeJson(QUEUE, left);
  if (left.length) process.exitCode = 1;
}

const cmd = process.argv[2];
if (cmd === 'watch') await watch();
else if (cmd === 'notify') await notify();
else if (cmd === 'list') await buildList();
