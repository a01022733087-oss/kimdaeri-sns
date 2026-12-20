// Usage: node renderer/clip-notice.mjs kit.json
// 네이버 클립은 Buffer가 지원하지 않고 PC 웹 업로드도 없어서(앱 전용), 폰으로 1분 안에 올릴 수 있게 준비한다.
//   docs/p/<id>/clip.json   클립 제목·설명·블로그 주소
//   docs/clip/<id>.html     폰용 올리기 페이지(영상 저장, 문구 복사, 순서 안내)
//   docs/clip/index.html    올릴 클립 목록
// 숫자·문구는 이미 검수를 통과한 키트(captions.instagram, cover)에서만 가져온다. 새로 지어내지 않는다.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'a01022733087-oss/kimdaeri-sns';

let kit = JSON.parse(await fs.readFile(process.argv[2] || 'kit.json', 'utf8'));
if (kit && kit.kit) kit = typeof kit.kit === 'string' ? JSON.parse(kit.kit) : kit.kit;
const id = String(kit.url || '').match(/blog\.naver\.com\/kim__daeri\/(\d+)/)?.[1];
if (!id) { console.error('[clip] kit.url에서 글번호를 찾지 못함'); process.exit(1); }
const dir = path.join(ROOT, 'docs', 'p', id);
// 클립용 영상(clip.mp4, 끝 화면 '블로그에서 전체 보기')이 있으면 그걸, 없으면 릴스 영상을 쓴다.
const exists = (f) => fs.access(path.join(dir, f)).then(() => true, () => false);
const VIDEO = (await exists('clip.mp4')) ? 'clip.mp4' : (await exists('reel.mp4')) ? 'reel.mp4' : null;
if (!VIDEO) { console.log(`[clip] ${id} 영상 없음 → 건너뜀`); process.exit(0); }

// ---- 문구 ----
const clean = (s) => String(s || '').replace(/[\[\]]/g, '').replace(/\s*\n\s*/g, ' ').trim();
const title = (clean(kit.cover?.headline) || clean(kit.title)).slice(0, 60);
let desc = String(kit.captions?.instagram || '').trim();
if (desc) {
  // 인스타용 "프로필 링크" 안내를 클립용 "블로그 태그" 안내로 바꾸고, 해시태그는 3개까지만 둔다.
  const lines = desc.split('\n').map((l) => (/프로필\s*링크/.test(l) ? '자세한 내용은 영상 속 블로그 태그를 눌러 확인하세요.' : l));
  const tags = (desc.match(/#[^\s#]+/g) || []).slice(0, 3);
  desc = lines.map((l) => l.replace(/#[^\s#]+/g, '').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (tags.length) desc += '\n\n' + tags.join(' ');
} else {
  desc = `${clean(kit.title)}\n\n자세한 내용은 영상 속 블로그 태그를 눌러 확인하세요.`;
}
const clip = { id, url: kit.url, title, desc, blogTitle: clean(kit.title), made: new Date().toISOString() };
await fs.writeFile(path.join(dir, 'clip.json'), JSON.stringify(clip, null, 2) + '\n');

// ---- 페이지 ----
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const raw = `https://raw.githubusercontent.com/${REPO}/main/docs/p/${id}/${VIDEO}`;
const style = `body{font-family:-apple-system,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;margin:0;background:#f4f5f7;color:#191f28}
main{max-width:520px;margin:0 auto;padding:16px}h1{font-size:19px;margin:8px 0 4px}p.s{color:#6b7684;font-size:13px;margin:0 0 14px}
.box{background:#fff;border-radius:14px;padding:14px;margin-bottom:12px}.box b{display:block;font-size:13px;color:#6b7684;margin-bottom:6px}
pre{white-space:pre-wrap;font-family:inherit;font-size:15px;margin:0 0 10px;line-height:1.5}
a.btn,button{display:block;width:100%;box-sizing:border-box;text-align:center;border:0;border-radius:10px;padding:13px;font-size:16px;font-weight:700;background:#03c75a;color:#fff;text-decoration:none}
button.g{background:#e8f3ff;color:#1b64da}video{width:100%;border-radius:12px;background:#000;max-height:60vh}
ol{padding-left:20px;margin:0;line-height:1.7;font-size:15px}li a{color:#1b64da}`;
const copyBtn = (label, text) => `<pre>${esc(text)}</pre><button class="g" onclick="cp(this,${esc(JSON.stringify(text))})">${label} 복사</button>`;
const page = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>클립 올리기 · ${esc(clip.blogTitle)}</title><meta name="robots" content="noindex"><style>${style}</style></head><body><main>
<h1>네이버 클립 올리기</h1><p class="s">${esc(clip.blogTitle)}</p>
<div class="box"><b>① 영상 저장</b><video src="../p/${id}/${VIDEO}" controls playsinline preload="metadata"></video>
<p class="s" style="margin:8px 0">아이폰: 영상 재생 → 공유 → 비디오 저장 · 안드로이드: 아래 버튼</p><a class="btn" href="${raw}" download="kimdaeri-${id}.mp4">영상 내려받기</a></div>
<div class="box"><b>② 블로그 주소 (정보 스티커에 붙여넣기)</b>${copyBtn('주소', clip.url)}</div>
<div class="box"><b>③ 제목</b>${copyBtn('제목', clip.title)}</div>
<div class="box"><b>④ 설명</b>${copyBtn('설명', clip.desc)}</div>
<div class="box"><b>올리는 순서</b><ol><li>네이버 블로그 앱 → 아래 가운데 <b style="display:inline;color:#191f28">+</b> → 클립 만들기</li><li>방금 저장한 영상 선택 → 다음</li><li>정보 스티커 → 블로그 → ② 주소 붙여넣기</li><li>③ 제목, ④ 설명 붙여넣기 → 올리기</li><li>다 올렸으면 <a href="https://github.com/${REPO}/issues?q=is%3Aopen+%ED%81%B4%EB%A6%BD">알림 이슈</a>를 닫아 주세요</li></ol></div>
</main><script>function cp(b,t){navigator.clipboard.writeText(t).then(()=>{const o=b.textContent;b.textContent='복사됨 ✓';setTimeout(()=>b.textContent=o,1500)})}</script></body></html>
`;
const clipDir = path.join(ROOT, 'docs', 'clip');
await fs.mkdir(clipDir, { recursive: true });
await fs.writeFile(path.join(clipDir, `${id}.html`), page);

// ---- 목록 ----
const posts = JSON.parse(await fs.readFile(path.join(ROOT, 'docs', 'posts.json'), 'utf8').catch(() => '[]'));
const rows = [];
for (const p of posts.slice(0, 30)) {
  if (await fs.access(path.join(clipDir, `${p.id}.html`)).then(() => true, () => false)) rows.push(`<li><a href="${p.id}.html">${esc(p.title)}</a> <span class="s">${esc(p.date)}</span></li>`);
}
await fs.writeFile(path.join(clipDir, 'index.html'), `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>클립 올리기 목록</title><meta name="robots" content="noindex"><style>${style} li{margin-bottom:10px}.s{color:#6b7684;font-size:12px}</style></head><body><main><h1>클립 올리기 목록</h1><div class="box"><ol>${rows.join('')}</ol></div></main></body></html>\n`);
console.log(`[clip] ${id} 준비 완료: docs/clip/${id}.html`);
