// 🔔 通知の種類（2026-12-17 オーナー承認・操作テスト「思い出しだけ欲しい人も、行動の期限の通知まで受ける」）。
//   設定のスイッチを「思い出しの通知」「行動の期限の通知」の 2 つに分けた。どちらを受けるかは、端末ごとの購読の行の
//   frequency（前から有る列・これまで 'off' 以外は使っていなかった）に覚える＝新しい SQL を流さなくても効く。
//   送る側（api/push-cron.js）も同じ関数で読む。
//   'weekly'        … 両方（前からの値・既定）
//   'recall_only'   … 思い出しだけ
//   'deadline_only' … 行動の期限だけ
//   'off'           … どちらも送らない
export const FREQ_BOTH = 'weekly';
export const FREQ_RECALL = 'recall_only';
export const FREQ_DEADLINE = 'deadline_only';
export const FREQ_OFF = 'off';

export function kindsOf(frequency) {
  if (frequency === FREQ_OFF) return { recall: false, deadline: false };
  if (frequency === FREQ_RECALL) return { recall: true, deadline: false };
  if (frequency === FREQ_DEADLINE) return { recall: false, deadline: true };
  return { recall: true, deadline: true };
}

export function frequencyFor({ recall = true, deadline = true } = {}) {
  if (recall && deadline) return FREQ_BOTH;
  if (recall) return FREQ_RECALL;
  if (deadline) return FREQ_DEADLINE;
  return FREQ_OFF;
}

// この端末で選んだ種類（端末の中に覚える・購読の行と同じく端末ごと）。読めなければ両方。
const KEY = 'orime.notifyKinds.v1';
export function readNotifyKinds() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object') return { recall: v.recall !== false, deadline: v.deadline !== false };
  } catch { /* ignore */ }
  return { recall: true, deadline: true };
}
export function writeNotifyKinds(kinds) {
  try { localStorage.setItem(KEY, JSON.stringify({ recall: !!kinds.recall, deadline: !!kinds.deadline })); } catch { /* ignore */ }
}
