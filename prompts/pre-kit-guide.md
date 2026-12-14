# 발행 전 영상 만들기 (블로그 본문에 넣을 세로 영상) — 12/14

블로그 임시저장을 맡은 Claude가 따르는 순서. 블로그 발행은 사용자만 한다.

1. 원고 이름을 정한다: 영문 소문자·숫자·- 만 (예: `yangsan-line`).
2. `pre/<원고이름>/draft.md` 에 최종 원고(마크다운)를 넣는다. 숫자 검수는 이 파일 기준이다.
3. `pre/<원고이름>/kit-pre.json` 을 쓴다. 형식은 `pre/yangsan-line/kit-pre.json` 과 같다.
   - `url`은 넣지 않는다(아직 없음). `title`, `topic`(세금·내집마련·아파트외관·청약·재개발재건축·부산풍경·대출금리·신혼부부청년·교통·전월세), `cover`, `cards` 3~6장(type: rows·checks·stack·boxes·bullets), `cta`, `story` 3장, `captions.instagram`.
   - 숫자·날짜·금액은 원고에 있는 그대로만. 검색 유도 문구, '무조건' 단정, 투자 권유 금지.
   - 블로그 본문에 들어가는 영상이므로 `cta.button`은 "아래에서 자세히 볼게요"처럼 쓰고 "프로필 링크" 표현은 쓰지 않는다.
4. draft.md 와 kit-pre.json 을 한 커밋으로 main에 push하면 render-pre 워크플로가 약 2분 뒤 `docs/pre/<원고이름>/reel.mp4` 를 올린다.
   - 실패하면 Actions 로그의 `KIT_INVALID:` 줄을 보고 키트를 고쳐 다시 push.
5. 임시저장 때 PC 블로그 에디터 상단 '동영상' 버튼으로 reel.mp4 를 올린다(제목 필수: 글 제목 그대로, 태그는 글 해시태그 중 3개). 위치는 첫 소제목 바로 위(인사말·도입 문단 다음). '발행'은 누르지 않는다.
6. 발행 후에는 기존 흐름(watch-blog → Make → render → Buffer, 클립 알림)이 그대로 돈다. 클립은 사용자가 폰으로 따로 올린다(블로그 에디터에 클립 동시 게시 옵션 없음, 12/14 확인).
