-- 여자 머리 스타일 6종 추가 (포니테일, 웨이브, 히메컷, 땋은머리, 양쪽 똥머리, 픽시컷)
alter table public.cf_characters
  drop constraint cf_characters_hair_style_check,
  add constraint cf_characters_hair_style_check check (hair_style in (
    'short','long','bob','twin','bun','spiky',
    'twoblock','comma','dandy','slick','curly','buzz',
    'ponytail','wave','hime','braid','spacebun','pixie'));
