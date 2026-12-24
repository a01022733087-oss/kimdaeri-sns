// 분양 현장 글(블로그 카테고리 '김대리 분양 현장', categoryNo=10)이 SNS로 나갈 때만
// 인스타·스레드 글의 첫 줄 바로 다음 줄에 직원 표시를 붙인다(12/24 사용자 확정 규칙). 다른 카테고리 글은 그대로 둔다.
// 카테고리 확인 순서: ① 블로그 RSS의 카테고리 이름 → ② 글 화면의 카테고리 번호 → ③ 둘 다 못 읽으면 제목·태그의 현장 이름
export const SITE_NOTICE = '※ 분양 상담 직원이 운영합니다.';
const SITE_CATEGORY = '김대리 분양 현장';
const SITE_CATEGORY_NO = 10;
// 새 현장을 맡으면 여기에 이름을 더한다(카테고리를 못 읽었을 때만 쓰는 보조 조건).
// 공개 저장소라 영업 시작 전 현장 이름이 바로 읽히지 않도록 base64로 적는다.
const SITE_KEYWORDS = ['7Zi467CY7I2o67CLIOy0iOufiQ=='].map((b) => Buffer.from(b, 'base64').toString('utf8'));
const THREADS_MAX = 500;

// 블로그 카테고리 이름에는 특수 공백(U+00A0)이 들어 있어 공백을 모두 빼고 비교한다.
const squash = (s) => String(s || '').normalize('NFC').replace(/&nbsp;|&#160;|\s/g, '');
const unwrap = (s) => String(s || '').replace(/^<!\[CDATA\[|\]\]>$/g, '').trim();
const field = (xml, t) => unwrap((xml.match(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`)) || [])[1]);

async function getText(url, ua) {
  const r = await fetch(url, { headers: { 'User-Agent': ua }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

export async function isSitePost(kit, id) {
  let rssText = '';
  try {
    const xml = await getText('https://rss.blog.naver.com/kim__daeri.xml', 'Mozilla/5.0');
    const item = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => m[1]).find((s) => field(s, 'guid').endsWith(`/${id}`));
    if (item) {
      rssText = field(item, 'title') + ' ' + field(item, 'tag');
      const name = field(item, 'category');
      if (name) return { site: squash(name) === squash(SITE_CATEGORY), by: `RSS 카테고리 '${name}'` };
    }
  } catch (e) { console.log(`[notice] RSS 확인 실패: ${e.message}`); }
  try {
    const html = await getText(`https://m.blog.naver.com/PostView.naver?blogId=kim__daeri&logNo=${id}`, 'Mozilla/5.0 (iPhone)');
    const no = html.match(/class="blog_category"[^>]*>\s*<a[^>]*categoryNo=(\d+)/)?.[1];
    if (no) return { site: Number(no) === SITE_CATEGORY_NO, by: `글 화면 카테고리 번호 ${no}` };
  } catch (e) { console.log(`[notice] 글 화면 확인 실패: ${e.message}`); }
  const text = squash([kit.title, [].concat(kit.tags || []).join(' '), JSON.stringify(kit.captions || {}), rssText].join(' '));
  return { site: SITE_KEYWORDS.some((k) => text.includes(squash(k))), by: '카테고리를 못 읽어 제목·태그의 현장 이름으로 판단' };
}

export function addNotice(text) {
  const t = String(text || '').trimStart();
  if (t.includes(SITE_NOTICE)) return t;
  const [first, ...rest] = t.split('\n');
  return [first, SITE_NOTICE, ...rest].join('\n');
}

// 스레드는 첫 글에만 붙인다(이어지는 글은 같은 묶음). 500자를 넘으면 자르지 않고 뒷줄을 다음 글로 넘긴다.
export function addThreadsNotice(list) {
  if (!list.length) return list;
  const lines = addNotice(list[0]).split('\n');
  const over = [];
  while (lines.join('\n').length > THREADS_MAX && lines.length > 2) over.unshift(lines.pop());
  const moved = over.join('\n').trim();
  return [lines.join('\n').trimEnd(), ...(moved ? [moved] : []), ...list.slice(1)];
}
