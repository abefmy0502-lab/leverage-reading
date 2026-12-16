// 画面の部品の読み込み関数（App.jsx の lazySync と、lazyParts の先読みで同じ関数を使う＝読み込みの控えを分け合う・2026-12-16）。
export const loadMyBookBrain = () => import('./MyBookBrain');
export const loadReview = () => import('./Review');
export const loadReadingRecord = () => import('./ReadingRecord');
export const loadBookAdvisor = () => import('./BookAdvisor');
export const loadHomeQuickMemo = () => import('./HomeQuickMemo');
export const loadQuickMemoSheet = () => import('./QuickMemoSheet');
export const loadAddBookModal = () => import('./AddBookModal');
export const loadActionEditModal = () => import('./ActionEditModal');
export const loadCoverFixModal = () => import('./CoverFixModal');
export const loadShareSheet = () => import('./ShareSheet');
export const loadAccountSettings = () => import('./AccountSettings');
export const loadTokenSheet = () => import('./TokenSheet');
export const loadPaywall = () => import('./Paywall');
export const loadHelpModal = () => import('./HelpModal');
