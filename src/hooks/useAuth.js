import { createContext, createElement, useContext, useEffect, useMemo, useState } from 'react';
import { supabase, isSupabaseConfigured, setHoldAnonDataRequests } from '../lib/supabase';
// push.js は App.jsx 等から static import 済み（= 主バンドルに常在）。ここだけ
// dynamic import すると「同一モジュールの static/dynamic 混在」でビルド警告が出て
// コード分割も効かないため、static に統一する。
import { unsubscribeFromPush } from '../lib/push';
import { isNative } from '../lib/iap';
import { unsubscribeNativePush } from '../lib/nativePush';
import { clearFirstDayDeviceData } from '../lib/firstDay';

// 🔐 認証状態はアプリ全体で 1 つだけ持つ（AuthProvider）。
// 以前は useAuth() を呼ぶ約 20 箇所がそれぞれ getSession() と onAuthStateChange を
// 張っていたため、supabase-js 内部のセッション lock を奪い合い、通信不調時に
// 「Lock was not released within 5000ms」「Lock broken by another request with the
// 'steal' option」が大量に出て、トークン更新のリトライも多重化していた。
// 各画面の useAuth() は Context を読むだけにし、戻り値の形は従来と同一に保つ。
const AuthContext = createContext(null);

const AUTH_TIMEOUT_MS = 10000;

// ⚡ 端末に残っているログイン（supabase-js が localStorage に保存したもの）から、利用者を同期で読む（2026-11-29）。
//   getSession() は、ログインの印（1 時間で切れる）が切れていると、Supabase に取り直しに行って返事を待つ。
//   アプリを開くのはたいてい前回から 1 時間より後なので、ホームを端末の控え（本の一覧）で描くのが
//   その 1 往復ぶん遅れていた。保存されたログインがあればその人で先に描き、取り直しは裏で済ませる。
//   ・本物の確かめは今までどおり getSession() と onAuthStateChange（取り直しに失敗して Supabase が保存を
//     消したら、ログアウトとして扱う）。データを読む・書く通信は supabase-js が新しい印を待ってから送る。
//   ・URL にログインの印が付いているとき（メールのリンク・Apple などから戻った）は、今までどおり確かめるまで待つ。
export function storedAuthUser(env = (typeof window !== 'undefined' ? window : null), client = supabase) {
  try {
    if (!env || !client?.auth || !isSupabaseConfigured) return null;
    const loc = env.location || {};
    if (/(?:^|[#&?])(?:access_token|refresh_token|code|error|error_description)=/.test(`${loc.search || ''}${loc.hash || ''}`)) return null;
    const key = client.auth.storageKey;
    if (!key || !env.localStorage) return null;
    const raw = env.localStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const user = saved?.user;
    if (!saved?.refresh_token || !user?.id || user.__isUserNotAvailableProxy) return null;
    return user;
  } catch {
    return null;
  }
}

// 同じ人（id とメールと「登録せずに始めた」かどうかが同じ）なら前のオブジェクトを使い続ける
// （[user] に依存する処理を走り直させない）。
function sameUser(prev, next) {
  return Boolean(prev && next && prev.id === next.id && prev.email === next.email && Boolean(prev.is_anonymous) === Boolean(next.is_anonymous));
}

async function signUpWithEmail(email, password, displayName) {
  if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: displayName ? { display_name: displayName } : undefined,
      emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });
  if (error) throw error;
  return data;
}

async function signInWithEmail(email, password) {
  if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}

async function resendConfirmation(email) {
  if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    },
  });
  if (error) throw error;
}

async function sendPasswordResetEmail(email) {
  if (!isSupabaseConfigured) throw new Error('Supabase is not configured');
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
  });
  if (error) throw error;
}

// 🚪 ログアウトの前に（まだ表に書けるうちに）片付けるもの（2026-10-10 監査）。
// 例: 読書の時間（hooks/useReadingSessions.js）＝途中の集中モードを 1 回分として残し、途中の状態を消す。
// useAuth を読むモジュールから登録する（ここから import すると循環するため）。失敗してもログアウトは止めない。
const beforeSignOut = new Set();
export function registerBeforeSignOut(fn) {
  beforeSignOut.add(fn);
  return () => beforeSignOut.delete(fn);
}
export async function runBeforeSignOut(userId) {
  for (const fn of [...beforeSignOut]) {
    // eslint-disable-next-line no-await-in-loop
    try { await fn(userId); } catch { /* 止めない */ }
  }
}

async function signOut() {
  if (!isSupabaseConfigured) return;
  let userId = null;
  try { userId = (await supabase.auth.getSession())?.data?.session?.user?.id || null; } catch { userId = null; }
  await runBeforeSignOut(userId);
  // 共有端末対策①: 想起プッシュの購読をこの端末から解除する（サインアウト前・
  // RLS で自分の行を消せるうちに）。解除しないと、次に別のアカウントが使う
  // 端末に前ユーザーのメモ通知（本文抜粋つき）が届き続ける。失敗しても
  // サインアウト自体は止めない。
  // iOS アプリは APNs の購読（platform='ios'）なので、Web 用とは別に解除する（以前は Web 用しか
  // 解除しておらず、同じ iPhone で別アカウントに替えると前の人のメモが届いていた）。
  // 端末の中だけの思い出しの通知（メモの一節が入る）も消す。次にこの端末を使う人はオフから（2026-11-28 提出前の点検）。
  try { const { disableLocalReminder } = await import('../lib/localReminder'); await disableLocalReminder(); } catch { /* ignore */ }
  try {
    if (isNative) {
      await unsubscribeNativePush();
    } else {
      await unsubscribeFromPush();
    }
  } catch { /* ignore */ }
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
  // 共有端末対策②: 弱い PII になりうる自前 localStorage キャッシュ（書影検索の
  // クエリ/結果）をサインアウト時に消す。設定（オンボ完了・メモモード・解析
  // オプトアウト等）は保持。in-memory のメモ/写真キャッシュは AppDataCache 側で
  // onAuthStateChange('SIGNED_OUT') を購読して clearAll される。
  try {
    const ls = window.localStorage;
    ls.removeItem('bookSearchCache'); // 前の版のキー
    ls.removeItem('bookSearchCache:v2'); // lib/bookSearch.js の今のキー（2026-10-22 監査で名前のずれを直した）
    // 本人の id の付いた端末の控え（読書の時間・入れた理由・本の一覧＝起動を速くする控え）も共有端末では残さない。
    for (let i = ls.length - 1; i >= 0; i -= 1) {
      const k = ls.key(i) || '';
      if (/^orime\.(readingSessions|appPurpose|booksCache|memoCount|consultStats)\.v\d+:/.test(k)) ls.removeItem(k);
    }
  } catch { /* ignore */ }
  // 初日の印（はじめての相談・10 件・選んだ道）と、ホームの前回のメモの件数（lib/firstDay.js・2026-10-02）。
  try { clearFirstDayDeviceData(); } catch { /* ignore */ }
}

export function AuthProvider({ children }) {
  // 端末に保存されたログインがあれば、その人で先に描く（storedAuthUser・確かめは下の getSession）。
  //   確かめるまでは、本人の印の無いデータの通信を止めておく（lib/supabase.js の guardedFetch）。
  const [initialUser] = useState(() => {
    const stored = storedAuthUser();
    if (stored) setHoldAnonDataRequests(true);
    return stored;
  });
  const [user, setUser] = useState(initialUser);
  const [loading, setLoading] = useState(!initialUser);
  // 🔴 Supabase が応答しない場合（プロジェクトの一時停止・ネットワーク不調・
  // キー不整合等）の保険。getSession() には元々タイムアウトが無く、応答が
  // 永久に来ないと loading=true のまま固まり、画面がローディングドットで
  // 無限に止まる事故が起きていた（実例: 数週間アクセスが無く Supabase 無料
  // プランのプロジェクトが自動一時停止 → 起動画面が永久ロード）。
  // タイムアウト後も購読は生かしたままにする — 遅れて応答が来れば正しく反映される。
  const [authTimedOut, setAuthTimedOut] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return undefined;
    }

    let active = true;
    const timeoutId = setTimeout(() => {
      if (!active) return;
      setLoading(false);
      setAuthTimedOut(true);
    }, AUTH_TIMEOUT_MS);

    // 届いたログインを入れる。空で届いても、Supabase が保存を消していない（＝つながらなくて取り直せなかっただけ）
    //   ときは、先に描いた人のまま続ける（前は、つながらない場所で 1 時間ぶりに開くとログインの画面になっていた）。
    const applySession = (session) => {
      const next = session?.user ?? null;
      if (!next && initialUser && storedAuthUser()?.id === initialUser.id) return;
      // 本人と確かめられたら通信を戻す。ログアウトと分かったとき（取り直しの印が無効）は戻さない＝待っていた通信が
      //   公開の鍵で出て、空の答えで端末の控えを上書きしないように（ログインしていなければ読めるデータも無い）。
      if (next) setHoldAnonDataRequests(false);
      setUser((prev) => (sameUser(prev, next) ? prev : next));
    };

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      clearTimeout(timeoutId);
      applySession(session);
      setLoading(false);
      setAuthTimedOut(false);
    }).catch(() => {
      if (!active) return;
      clearTimeout(timeoutId);
      setLoading(false);
      setAuthTimedOut(true);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      clearTimeout(timeoutId);
      // タブ/App の復帰（SIGNED_IN）や 1 時間ごとの TOKEN_REFRESHED でも、中身が同じ
      // ユーザーの別オブジェクトが届く。そのまま入れると [user] に依存する処理が全部
      // 走り直し、課金の確認→読み込み表示でアプリ全体が作り直されて書きかけが消える。
      // 同じ人（id とメールが同じ）なら前のオブジェクトを使い続ける。
      // 登録せずに始めた人が Apple・メールにつないだとき（is_anonymous が変わる）は入れ替える（2026-11-19）。
      // ログアウトはいつもそのまま。それ以外の空の知らせ（はじめの INITIAL_SESSION など）は applySession の決まりで。
      if (event === 'SIGNED_OUT') setUser(null);
      else applySession(session);
      setLoading(false);
      setAuthTimedOut(false);
    });

    return () => {
      active = false;
      clearTimeout(timeoutId);
      subscription.unsubscribe();
    };
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    authTimedOut,
    signUpWithEmail,
    signInWithEmail,
    sendPasswordResetEmail,
    resendConfirmation,
    signOut,
  }), [user, loading, authTimedOut]);

  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    // Provider の外で呼ぶのはプログラムの誤り。黙って loading=true を返すと
    // 「永久ローディング」の再来になるので、はっきり落として気づけるようにする。
    throw new Error('useAuth must be used within <AuthProvider>');
  }
  return ctx;
}
