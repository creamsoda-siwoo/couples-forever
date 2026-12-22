// Supabase 연결 정보 (publishable 키는 브라우저에 공개되는 키라 코드에 있어도 안전합니다.
// 실제 데이터 보호는 DB의 RLS 와 RPC 권한이 담당합니다.)
export const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL || 'https://ekdisahabshzffvfytft.supabase.co';
export const SUPABASE_KEY = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_sDVBKQvkD_-eJqMtEV1cWw_uai1eNXo';
// 아이디 로그인을 위해 Supabase Auth 이메일로 변환할 때 쓰는 도메인 (메일은 발송되지 않음)
export const LOGIN_DOMAIN = 'couples-forever.app';
