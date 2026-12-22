# 💕 Couples Forever — 3D 커플 광장

계절과 시간이 **실시간으로** 바뀌는 커다란 3D 광장(Three.js)에서 만나 커플이 되는 사이트예요.
휴대폰에 맞춰져 있어요 (가상 조이스틱, 두 손가락 줌, 아래에서 올라오는 패널).

## 기능
- **실시간 계절 광장**: 오늘 날짜에 따라 봄(벚꽃)·여름·가을(단풍)·겨울(눈)로, 서울 시간에 따라 낮·노을·밤으로 바뀜
  (미리보기: `?season=spring|summer|autumn|winter&hour=0~23`)
- **캐릭터 만들기**: 성별, 피부, 헤어 6종, 색상, 액세서리 7종, 닉네임과 소개
- **이성과 교류**: 호감 보내기, 커플 신청 → **서로 승인**하면 커플
- **커플 기능**: 디데이(사귄 날 = D+1), 100일 단위 기념일과 주년, 우리만의 기념일, 호감도 6단계 레벨
  - 호감도: 출석 +5 (둘 다 출석하면 +5 보너스), 1:1 대화 +1 (하루 20), 광장에서 함께 1분 +1, 옆에서 포옹 +3
- **게시판**: 자유, 연애 고민, 커플 자랑, 만남 카테고리, 댓글, 좋아요, 검색
- **실시간 채팅**: 광장 전체 채팅(말풍선) + 1:1 채팅

## 구조
| 부분 | 기술 |
|---|---|
| 화면 | Vite + Three.js (`src/`) |
| DB, 로그인 | Supabase 프로젝트 **freedom**, 테이블과 함수 이름은 모두 `cf_`로 시작 |
| 실시간 | Supabase Realtime: Presence/Broadcast(위치, 이모트) + DB 변경(채팅, 알림, 게시판) |
| 배포 | Vercel (정적 사이트, `vercel.json`) |

모든 쓰기 작업은 `SECURITY DEFINER` RPC로만 해요. 테이블에는 RLS가 걸려 있어 직접 쓸 수 없어요.
스키마는 `supabase/migrations/`에 있어요.

## 개발
```bash
npm install
npm run dev      # http://localhost:5173
npm test         # 디데이, 기념일, 레벨 계산 테스트
npm run build    # dist/
```
Supabase 주소와 publishable 키는 `src/config.js`에 기본값으로 들어 있어요.
다른 프로젝트를 쓰려면 `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` 환경 변수를 넣으세요.
