// Supabase 클라이언트: 인증 + RPC
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY, LOGIN_DOMAIN } from './config.js';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'cf-auth' },
  realtime: { params: { eventsPerSecond: 20 } },
});

const toEmail = (username) => `${username.trim().toLowerCase()}@${LOGIN_DOMAIN}`;

const AUTH_ERRORS = [
  [/already registered|already exists/i, '이미 사용 중인 아이디예요.'],
  [/invalid login credentials/i, '아이디 또는 비밀번호가 올바르지 않아요.'],
  [/password should be at least/i, '비밀번호는 6자 이상이어야 해요.'],
  [/rate limit|too many/i, '요청이 너무 많아요. 잠시 후 다시 시도해 주세요.'],
  [/invalid.*email|unable to validate email/i, '아이디 형식이 올바르지 않아요.'],
];
function authError(e) {
  const hit = AUTH_ERRORS.find(([re]) => re.test(e?.message || ''));
  return new Error(hit ? hit[1] : (e?.message || '로그인에 실패했어요.'));
}

function checkUsername(username, password) {
  if (typeof username !== 'string' || !/^[a-zA-Z0-9_]{3,20}$/.test(username.trim())) {
    throw new Error('아이디는 영문/숫자/_ 3~20자로 입력해 주세요.');
  }
  if (typeof password !== 'string' || password.length < 6) throw new Error('비밀번호는 6자 이상이어야 해요.');
}

export async function register(username, password) {
  checkUsername(username, password);
  const { data, error } = await supabase.auth.signUp({ email: toEmail(username), password, options: { data: { app: 'couples-forever', username: username.trim() } } });
  if (error) throw authError(error);
  if (!data.session) {
    // 이메일 확인이 켜져 있으면 세션이 없을 수 있음 → 바로 로그인 시도
    return login(username, password);
  }
  return data.session;
}

export async function login(username, password) {
  checkUsername(username, password);
  const { data, error } = await supabase.auth.signInWithPassword({ email: toEmail(username), password });
  if (error) throw authError(error);
  return data.session;
}

export async function logout() {
  await supabase.auth.signOut();
}

export async function currentSession() {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

/** Postgres RPC 호출. 에러 메시지는 DB 에서 한국어로 내려옴 */
export async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    const msg = error.message?.includes('Failed to fetch') ? '네트워크 연결을 확인해 주세요.' : error.message;
    throw new Error(msg || '요청에 실패했어요.');
  }
  return data;
}
