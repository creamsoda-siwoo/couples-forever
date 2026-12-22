-- 남자 머리 스타일 6종 추가 (투블럭, 쉼표머리, 댄디컷, 포마드, 곱슬펌, 반삭)
alter table public.cf_characters
  drop constraint cf_characters_hair_style_check,
  add constraint cf_characters_hair_style_check check (hair_style in (
    'short','long','bob','twin','bun','spiky',
    'twoblock','comma','dandy','slick','curly','buzz'));
