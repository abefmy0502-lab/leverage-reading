-- ============================================================
-- orime: Supabase に流す SQL をすべて、流す順に 1 本にまとめたもの（自動で作る・手で直さない）
-- 作り方: node scripts/sql-bundle.mjs ／ 手順と注意: docs/sql-runbook.md
-- 何度流しても壊れない（前に流したものが混ざっていてもよい）。
-- Supabase → SQL Editor に全部貼って Run。途中で失敗したら、そこまでの変更も入らない。
-- ============================================================

-- ############################################################
-- 01. supabase_books_isbn.sql — 本の ISBN・ASIN
-- ############################################################
-- Adds ISBN / ASIN columns to books so Amazon Associate links can route
-- straight to the product page instead of a title search.
--
-- ISBN comes from the search pipeline (NDL / openBD / Google Books) and is
-- captured on save. ASIN is reserved for future manual entry — Amazon
-- doesn't expose it via a free API, so for now it stays nullable.

alter table public.books
  add column if not exists isbn text,
  add column if not exists asin text;

-- Helpful index for any future "find duplicate by ISBN" check. Filtered
-- so only rows with a non-empty ISBN are indexed.
create index if not exists books_isbn_idx
  on public.books (isbn)
  where isbn is not null and isbn <> '';


-- ############################################################
-- 02. supabase_added_via.sql — 本の追加のしかた＋表紙の置き場
-- ############################################################
-- supabase_added_via.sql
--
-- Two related changes for the search-first add flow:
--   1. books.added_via column — distinguishes 'search' (Google Books / openBD
--      result) from 'manual' so AI features can adjust prompts accordingly.
--   2. book-covers public Storage bucket — holds cover images uploaded by
--      users when they pick the manual entry path. Public bucket so the URL
--      can be saved straight into books.cover and rendered without signing.
--
-- Run this in the Supabase SQL Editor once. Idempotent — safe to re-run.

-- ============================================================
-- 1. added_via column
-- ============================================================
ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS added_via text DEFAULT 'search';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'books_added_via_check'
  ) THEN
    ALTER TABLE public.books
      ADD CONSTRAINT books_added_via_check
      CHECK (added_via IN ('search', 'manual'));
  END IF;
END $$;

-- Backfill any pre-existing rows so they default to 'search'.
UPDATE public.books SET added_via = 'search' WHERE added_via IS NULL;


-- ============================================================
-- 2. book-covers public Storage bucket
-- ============================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('book-covers', 'book-covers', true)
ON CONFLICT (id) DO NOTHING;

-- RLS: authenticated users can upload into their own user-id-prefixed folder.
-- (Public read is implicit because the bucket is public; no SELECT policy needed.)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename  = 'objects'
      AND policyname = 'book_covers_user_insert'
  ) THEN
    CREATE POLICY book_covers_user_insert ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'book-covers'
        AND auth.uid()::text = (storage.foldername(name))[1]
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename  = 'objects'
      AND policyname = 'book_covers_user_delete'
  ) THEN
    CREATE POLICY book_covers_user_delete ON storage.objects
      FOR DELETE TO authenticated
      USING (
        bucket_id = 'book-covers'
        AND auth.uid()::text = (storage.foldername(name))[1]
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename  = 'objects'
      AND policyname = 'book_covers_user_update'
  ) THEN
    CREATE POLICY book_covers_user_update ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'book-covers'
        AND auth.uid()::text = (storage.foldername(name))[1]
      );
  END IF;
END $$;


-- ############################################################
-- 03. supabase_book_covers_bucket.sql — 表紙の置き場の権限
-- ############################################################
-- 📷 book-covers バケット + RLS — 手動アップロードした表紙を public で配信。
-- 既に supabase_added_via.sql で同じ bucket は作成済みのため、この SQL は
-- idempotent (= 重複実行しても安全)。policy のみ更新したい時にも使える。

insert into storage.buckets (id, name, public)
values ('book-covers', 'book-covers', true)
on conflict (id) do nothing;

drop policy if exists "book_covers_insert_own" on storage.objects;
create policy "book_covers_insert_own" on storage.objects
  for insert with check (
    bucket_id = 'book-covers'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "book_covers_update_own" on storage.objects;
create policy "book_covers_update_own" on storage.objects
  for update using (
    bucket_id = 'book-covers'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

drop policy if exists "book_covers_delete_own" on storage.objects;
create policy "book_covers_delete_own" on storage.objects
  for delete using (
    bucket_id = 'book-covers'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

-- 読み取りは public バケットのため select policy は不要。


-- ############################################################
-- 04. supabase_books_cover_isbn.sql — 表紙を取った ISBN
-- ############################################################
-- 表紙取得時に「どの ISBN（エディション）で画像が見つかったか」を記録
-- する任意カラム。書誌情報の主 ISBN (books.isbn) が表紙不在で、別エ
-- ディション ISBN で表紙が取れた時に、トレースとして保存する。
--
-- 任意カラム — クライアント側 (useBooks.js) は cover_isbn が無くても
-- 動くように schema-error fallback を実装している。

alter table public.books
  add column if not exists cover_isbn text;

create index if not exists books_cover_isbn_idx
  on public.books (cover_isbn)
  where cover_isbn is not null and cover_isbn <> '';


-- ############################################################
-- 05. supabase_normalize_urls.sql — 表紙の http を https に
-- ############################################################
-- =============================================================================
-- 🔒 Mixed Content 解消 — 既存データの URL 正規化
-- =============================================================================
-- このファイルは Supabase の SQL Editor で 1 回実行してください。
-- 既存の本データに http:// で保存された表紙画像があれば、すべて https:// に
-- 一括書き換えします。新規保存分はクライアント側で常に https:// 化されるため、
-- このマイグレーションは「過去データを掃除する」用途です。
--
-- 実行前後の確認:
--   SELECT count(*) FROM public.books WHERE cover LIKE 'http://%';
-- =============================================================================

UPDATE public.books
SET cover = REPLACE(cover, 'http://', 'https://')
WHERE cover LIKE 'http://%';

-- 完了確認 (0 件であれば OK):
-- SELECT id, title, cover FROM public.books WHERE cover LIKE 'http://%';


-- ############################################################
-- 06. supabase_books_source_query.sql — AI 選書の相談を本に引き継ぐ
-- ############################################################
-- 🔁 AI 選書 → セットアップシート引き継ぎ用カラム
--
-- AI 選書アドバイザーで入力したユーザーの課題（例: "営業成績を上げたい"）を
-- そのまま「読書前」の投資目的にプレフィルできるよう、本テーブルに紐づけて保存する。
--
-- - source_query: AI 選書で本を提案させた際にユーザーが入力した最後のメッセージ。
--   セットアップシート側 (invest_purpose) が空なら、UI で source_query を初期値として表示する。
-- - クライアントは schema-error fallback で対応しているので、このマイグレーションが
--   未適用の DB でも壊れない (列なしモードで保存される)。新機能を使いたい場合のみ実行。

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS source_query text;

COMMENT ON COLUMN public.books.source_query IS
  'AI 選書アドバイザーで本を提案させた際の元クエリ。セットアップシートの投資目的に引き継ぐ。';


-- ############################################################
-- 07. supabase_books_setup_fields.sql — 課題・仮説・選書理由
-- ############################################################
-- 🤖 AI 選書 → セットアップシート構造化引き継ぎ
--
-- AI 選書アドバイザーとの会話を構造化要約し、本を追加した瞬間に投資目的だけでなく
-- 「現在の課題」「仮説」「AI の選書理由」までセットアップシートにプレフィルできる
-- ようカラムを追加する。
--
-- - current_challenge: 今直面している具体的な課題（編集可）
-- - hypothesis:        この本を読むことで生まれる変化の仮説（編集可）
-- - book_reason:       AI 選書アドバイザーがこの本を選んだ理由（読み取り専用 / 履歴）
--
-- クライアントは schema-error fallback を備えているので、未適用の DB でも保存は
-- 失敗しない（該当列を payload から落として再試行）。新機能を有効にしたい場合のみ実行。

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS current_challenge text,
  ADD COLUMN IF NOT EXISTS hypothesis        text,
  ADD COLUMN IF NOT EXISTS book_reason       text;

COMMENT ON COLUMN public.books.current_challenge IS '今直面している具体的な課題（AI 選書要約からプレフィル / ユーザー編集可）';
COMMENT ON COLUMN public.books.hypothesis        IS 'この本を読むことで生まれる変化の仮説（AI 選書要約からプレフィル / ユーザー編集可）';
COMMENT ON COLUMN public.books.book_reason       IS 'AI 選書アドバイザーがこの本を選んだ理由（読み取り専用、履歴として保持）';


-- ############################################################
-- 08. supabase_books_reading_progress.sql — ページ数（裏で使う）
-- ############################################################
-- 📖 読書進捗（現在ページ / 総ページ）用カラム
--
-- 「読書中」の本に、現在ページ・総ページから控えめな進捗バーを出すための列。
-- 反ゲーミフィケーション方針のため、目標・ノルマ・連続記録などは持たせない。
-- 単純に「今どのあたりを読んでいるか」を視覚化するだけの 2 列。
--
-- - current_page: 現在読んでいるページ（任意。null / 0 で未設定扱い）
-- - total_pages : 本の総ページ数（任意。null / 0 だと進捗バーは非表示）
-- - クライアントは schema-error fallback で対応しているので、このマイグレーションが
--   未適用の DB でも壊れない（この 2 列を落として保存・読込が継続する）。
--   進捗バー機能を使いたい場合のみ実行する。
-- - books の RLS は既存のまま（列追加のみ。ポリシー変更なし）。

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS current_page integer;

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS total_pages integer;

COMMENT ON COLUMN public.books.current_page IS
  '読書中の本の現在ページ（任意。total_pages と合わせて進捗バーを描画）。';
COMMENT ON COLUMN public.books.total_pages IS
  '本の総ページ数（任意。未設定 / 0 なら進捗バーは非表示）。';


-- ############################################################
-- 09. supabase_books_brief.sql — この本で学べること
-- ############################################################
-- 📖 この本で学べること（2026-10-08）
--
-- 読みたい・積読の本の詳細の「この本について」から作る、AI の短いまとめ（概要・学べること・仮説の例）を本に保存する。
-- 材料は出版社・書店が公開している紹介文と目次だけ（src/lib/bookBrief.js・purpose 'book_brief'）。
-- 一度作ったら開くたびに AI を呼ばない（作り直しは押したときだけ）。
--
-- - ai_brief: 決まった 3 つの見出し（## 概要 / ## 学べること / ## 仮説の例）の Markdown。600 字ほど（上限 2,000 字）
--
-- RLS: books の既存のポリシー（自分の行だけ・supabase_security_hardening.sql）がそのまま効く。新しいポリシーは要らない。
-- クライアントは未適用でも壊れない: 書き込みが「列が無い」で失敗したら端末（localStorage）に控えて見せる
-- （src/hooks/useBooks.js の saveBookBrief）。本の保存（saveBook）はこの列を書かないので、ほかの保存は影響を受けない。
-- 冪等（何度流しても同じ）。

ALTER TABLE public.books
  ADD COLUMN IF NOT EXISTS ai_brief text;

COMMENT ON COLUMN public.books.ai_brief IS 'この本で学べること（公開の紹介文と目次から AI が作った概要・学べること・仮説の例。Markdown）';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'books_ai_brief_len'
  ) THEN
    ALTER TABLE public.books
      ADD CONSTRAINT books_ai_brief_len CHECK (ai_brief IS NULL OR char_length(ai_brief) <= 2000);
  END IF;
END $$;


-- ############################################################
-- 10. supabase_books_read_target.sql — 読む時間の目安
-- ############################################################
-- ⏳ 読む時間の目安（2026-10-18）: 本ごとに「この本にかける時間」（分）。
-- books.read_target_min integer（null＝決めていない・30〜6000 分）。画面は読書の時間と目安を並べるだけ（%・残り・達成は出さない）。
-- 書くのはアプリの useBooks.saveReadTarget（この列だけを update）。RLS は books の既存のポリシーのまま。
-- 未適用でも壊れない（列が無いエラーなら端末の localStorage `orime.readTarget.v1:<本の id>` に控える）。冪等。

alter table public.books add column if not exists read_target_min integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'books_read_target_min_check') then
    alter table public.books add constraint books_read_target_min_check check (read_target_min is null or (read_target_min between 30 and 6000));
  end if;
end $$;


-- ############################################################
-- 11. supabase_books_progress_archive.sql — どこまで読んだか・アーカイブ
-- ############################################################
-- 📖 どこまで読んだか（ページ・％）と 🗄 アーカイブ（2026-11-26 オーナー）
--
-- 1. current_page / total_pages（前の supabase_books_reading_progress.sql と同じ列・無ければ足す）に、単位の列 progress_unit を足す。
--    'page'＝ページ（current_page は現在のページ・total_pages は総ページ）／'percent'＝％（電子書籍は画面の大きさでページが
--    変わるので・current_page に 0〜100 を入れ、total_pages は使わない）。null は 'page' と同じ。
-- 2. archived_at（アーカイブにした時刻・null＝アーカイブしていない）。4 つの状態とは別の印で、状態はそのまま残す。
--    アプリはホーム・すべての本の一覧（「アーカイブ」で見る）・積読の提案から外す。メモは消さない。
-- books の RLS は既存のまま（列を足すだけ）。未適用でもアプリは壊れない（端末に控える＝ほかの端末には出ない）。冪等。

alter table public.books add column if not exists current_page integer;
alter table public.books add column if not exists total_pages integer;
alter table public.books add column if not exists progress_unit text;
alter table public.books add column if not exists archived_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'books_progress_unit_chk') then
    alter table public.books add constraint books_progress_unit_chk
      check (progress_unit is null or progress_unit in ('page', 'percent')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'books_current_page_range') then
    alter table public.books add constraint books_current_page_range
      check (current_page is null or (current_page >= 0 and current_page <= 20000)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'books_total_pages_range') then
    alter table public.books add constraint books_total_pages_range
      check (total_pages is null or (total_pages > 0 and total_pages <= 20000)) not valid;
  end if;
end $$;

comment on column public.books.progress_unit is 'どこまで読んだかの単位（page＝ページ／percent＝％・null は page）';
comment on column public.books.archived_at is 'アーカイブにした時刻（null＝していない）。状態は変えずに一覧から外す';


-- ############################################################
-- 12. supabase_book_collections.sql — 本棚のフォルダ
-- ############################################################
-- 🗂 フォルダ分け（コレクション）— 本を自由なグループに整理する任意機能。
-- 構造は book_tags と同型（本に対する複数ラベル）。1 本が複数フォルダに所属可。
-- クライアント（useBooks.js）は book_collections 未作成でも staged schema-error
-- fallback で本の保存・読込が壊れないため、適用は任意・後追いで OK。
-- Supabase SQL Editor にコピペで実行する想定（冪等）。

create table if not exists public.book_collections (
  id            uuid primary key default gen_random_uuid(),
  book_id       uuid not null references public.books(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  collection_name text not null,
  created_at    timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.book_collections ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.book_collections ADD COLUMN IF NOT EXISTS book_id uuid references public.books(id) on delete cascade;
ALTER TABLE public.book_collections ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.book_collections ADD COLUMN IF NOT EXISTS collection_name text;
ALTER TABLE public.book_collections ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

-- 同じ本に同じフォルダ名を二重登録しない。
create unique index if not exists book_collections_unique
  on public.book_collections (book_id, collection_name);
create index if not exists book_collections_book_idx on public.book_collections (book_id);
create index if not exists book_collections_user_idx on public.book_collections (user_id);

alter table public.book_collections enable row level security;

-- 自分の行のみ全操作可（auth.uid() = user_id）。
drop policy if exists "book_collections_select_own" on public.book_collections;
create policy "book_collections_select_own" on public.book_collections
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "book_collections_insert_own" on public.book_collections;
create policy "book_collections_insert_own" on public.book_collections
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "book_collections_update_own" on public.book_collections;
create policy "book_collections_update_own" on public.book_collections
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "book_collections_delete_own" on public.book_collections;
create policy "book_collections_delete_own" on public.book_collections
  for delete to authenticated using (auth.uid() = user_id);


-- ############################################################
-- 13. supabase_chat_messages.sql — 相談の会話
-- ############################################################
-- =============================================================================
-- 🧠 マイ読書脳 — Supabase migration
-- =============================================================================
-- このファイルは Supabase の SQL Editor にコピペして 1 回実行してください。
-- (該当ユーザー側の作業 — Vercel デプロイには影響しません)
--
-- 変更点:
--   1. chat_messages テーブルを新規作成（マイ読書脳の対話履歴を保存）
--   2. book_memos.book_id を nullable に変更（学びログ = 本に紐づかないメモ用）
--   3. book_memos.source_type 列を追加（'book' | 'personal'）
--
-- 既存データはすべて source_type='book' になり、影響ありません。
-- =============================================================================

-- ----- 1. chat_messages テーブル -----------------------------------------
-- "references" は SQL の予約語のため、コラム名は refs にしています。
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role        text        NOT NULL CHECK (role IN ('user', 'assistant')),
  content     text        NOT NULL,
  refs        jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS role text CHECK (role IN ('user', 'assistant'));
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS content text;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS refs jsonb;
ALTER TABLE public.chat_messages ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS chat_messages_user_id_idx
  ON public.chat_messages(user_id, created_at DESC);

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'chat_messages'
      AND policyname = 'chat_messages_select_own'
  ) THEN
    CREATE POLICY "chat_messages_select_own" ON public.chat_messages
      FOR SELECT USING (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'chat_messages'
      AND policyname = 'chat_messages_insert_own'
  ) THEN
    CREATE POLICY "chat_messages_insert_own" ON public.chat_messages
      FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'chat_messages'
      AND policyname = 'chat_messages_delete_own'
  ) THEN
    CREATE POLICY "chat_messages_delete_own" ON public.chat_messages
      FOR DELETE USING (auth.uid() = user_id);
  END IF;
END
$$;

-- ----- 2. book_memos: book_id を nullable に -----------------------------
ALTER TABLE public.book_memos
  ALTER COLUMN book_id DROP NOT NULL;

-- ----- 3. book_memos.source_type を追加 ----------------------------------
ALTER TABLE public.book_memos
  ADD COLUMN IF NOT EXISTS source_type text
  DEFAULT 'book'
  CHECK (source_type IN ('book', 'personal'));

-- 整合性: 'book' なら book_id は必須、'personal' なら book_id は NULL であるべき。
-- 既存データはすべて book_id を持つので 'book' のままで問題ありません。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'book_memos_source_book_id_check'
  ) THEN
    ALTER TABLE public.book_memos
      ADD CONSTRAINT book_memos_source_book_id_check
      CHECK (
        (source_type = 'book' AND book_id IS NOT NULL)
        OR (source_type = 'personal' AND book_id IS NULL)
      );
  END IF;
END
$$;

-- =============================================================================
-- 確認:
--   SELECT * FROM public.chat_messages LIMIT 1;
--   SELECT column_name, is_nullable, data_type FROM information_schema.columns
--     WHERE table_name = 'book_memos' AND column_name IN ('book_id', 'source_type');
-- =============================================================================


-- ############################################################
-- 14. supabase_recall_memory.sql — 思い出しカードの間隔
-- ############################################################
-- 🔄 想起（recall）の間隔反復（spaced repetition）用カラム
--
-- 狙い:
--   orime の看板価値は「読んだ本のメモを"忘れた頃"に呼び戻す」こと。従来の
--   pickRecallMemo は記憶モデルの無いシード付き純ランダムだったため、忘却曲線に
--   沿った再想起（Readwise / Glasp 的な spaced repetition）ができていなかった。
--   本マイグレーションで book_memos に「いつ最後に想起したか」「何回定着したか」を
--   持たせ、SM-2 lite の間隔スケジュール（1,3,7,16,35,70,140 日）で due 判定できるようにする。
--
-- 列の意味:
--   - last_recalled_at: 最後に想起カードで見せた / フィードバックした時刻。
--                       null = まだ一度も想起していないメモ（＝作成からの経過で due 判定）。
--   - recall_count    : 「覚えた」で +1 される定着回数。間隔スケジュールの index に使う
--                       （count が大きいほど次の想起までの間隔が伸びる）。
--
-- 未適用でも壊れない:
--   クライアント（src/lib/recall.js を使う Review.jsx / HomeRecall.jsx）と
--   サーバー（api/push-cron.js）は schema-error fallback で、この 2 列が無い DB では
--   last_recalled_at=undefined / recall_count=undefined を null / 0 として扱う。
--   つまり本ファイル未適用でも「作成経過ベースの想起」は従来どおり動く。間隔反復の
--   再想起スケジュールを有効化したい場合のみ、この SQL を実行する。
--
-- 流儀: supabase_books_reading_progress.sql / supabase_actions_full.sql と同じく
--       ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS で冪等。
--       books / book_memos の RLS は既存のまま（列追加のみ・ポリシー変更なし）。
--
-- ⚠️ このファイルは Supabase の SQL Editor にコピペで 1 回実行する想定。
--    Vercel デプロイでは自動実行されない。

ALTER TABLE public.book_memos
  ADD COLUMN IF NOT EXISTS last_recalled_at timestamptz;

ALTER TABLE public.book_memos
  ADD COLUMN IF NOT EXISTS recall_count integer NOT NULL DEFAULT 0;

-- 想起の due 判定は user_id で絞って last_recalled_at を見るため、複合 index を張る。
CREATE INDEX IF NOT EXISTS book_memos_recall_idx
  ON public.book_memos (user_id, last_recalled_at);

COMMENT ON COLUMN public.book_memos.last_recalled_at IS
  '最後に想起カードで見せた / フィードバックした時刻。null=未想起（作成経過で due 判定）。';
COMMENT ON COLUMN public.book_memos.recall_count IS
  '定着回数（「覚えた」で +1）。SM-2 lite の間隔スケジュール index に使う。';


-- ############################################################
-- 15. supabase_core_indexes.sql — 本・メモの読み込みを速く
-- ############################################################
-- ⚡ コアテーブル（books / book_memos）のインデックス補強。
--
-- この 2 テーブルは元の CREATE TABLE がリポジトリ内に無く（RLS 定義のみが
-- supabase_security_hardening.sql に版管理下として存在）、支持インデックスが
-- 実際にあるかどうかコードからは確認できない。ほぼ全ての画面・AI 機能
-- （本棚一覧 / メモ一覧 / 🔄振り返り / 🧠マイ読書脳・📊テーマレポートの RAG
-- コンテキスト取得 gatherKnowledge 等）がこの 2 テーブルへの
-- `user_id` 絞り込み + created_at/updated_at ソート、または `book_id` 絞り込み
-- に依存しているため、インデックス欠落があれば全リクエストの遅延に直結する。
-- CREATE INDEX IF NOT EXISTS なので、既に存在する場合は no-op（副作用なし）。
-- Supabase SQL Editor にコピペで実行。

create index if not exists book_memos_user_created_idx
  on public.book_memos (user_id, created_at desc);

create index if not exists book_memos_book_id_idx
  on public.book_memos (book_id);

create index if not exists books_user_updated_idx
  on public.books (user_id, updated_at desc);

-- 2026-10-22（インフラの監査）: 起動の books クエリが毎回結合する book_tags / actions の book_id と、
-- RLS の user_id。行が少ないうちは体感できないが、利用者が増えると結合側が全件走査になる。
create index if not exists book_tags_book_id_idx
  on public.book_tags (book_id);

create index if not exists book_tags_user_id_idx
  on public.book_tags (user_id);

create index if not exists actions_book_id_idx
  on public.actions (book_id);


-- ############################################################
-- 16. supabase_advisor_sessions.sql — 過去の AI 選書
-- ############################################################
-- 🕒 AI 選書アドバイザーの会話履歴
--
-- ユーザーと AI の会話を 1 セッション = 1 行で永続化する。最初のメッセージ送信時に
-- 行を作り、以降のターンごとに UPDATE で messages を上書きしていく。本棚に追加した
-- 本の id は added_book_ids にプッシュ。
--
-- - messages          : Claude API 形式 [{ role, content }]
-- - recommended_books : AI 提案カードの配列 (parsed RECOMMENDATIONS_END JSON のまま)
-- - added_book_ids    : 本棚に「読みたい」追加した本の UUID 配列

-- updated_at の自動更新ヘルパー (まだ無ければ作る、あれば置換)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE TABLE IF NOT EXISTS public.advisor_sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  messages          jsonb NOT NULL DEFAULT '[]'::jsonb,
  recommended_books jsonb NOT NULL DEFAULT '[]'::jsonb,
  added_book_ids    uuid[] NOT NULL DEFAULT '{}',
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.advisor_sessions ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.advisor_sessions ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.advisor_sessions ADD COLUMN IF NOT EXISTS messages jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.advisor_sessions ADD COLUMN IF NOT EXISTS recommended_books jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.advisor_sessions ADD COLUMN IF NOT EXISTS added_book_ids uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE public.advisor_sessions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.advisor_sessions ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS advisor_sessions_user_idx
  ON public.advisor_sessions(user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_advisor_sessions_updated_at ON public.advisor_sessions;
CREATE TRIGGER trg_advisor_sessions_updated_at
  BEFORE UPDATE ON public.advisor_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.advisor_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "advisor_sessions_select_own" ON public.advisor_sessions;
CREATE POLICY "advisor_sessions_select_own" ON public.advisor_sessions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "advisor_sessions_insert_own" ON public.advisor_sessions;
CREATE POLICY "advisor_sessions_insert_own" ON public.advisor_sessions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "advisor_sessions_update_own" ON public.advisor_sessions;
CREATE POLICY "advisor_sessions_update_own" ON public.advisor_sessions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "advisor_sessions_delete_own" ON public.advisor_sessions;
CREATE POLICY "advisor_sessions_delete_own" ON public.advisor_sessions
  FOR DELETE USING (auth.uid() = user_id);


-- ############################################################
-- 17. supabase_theme_reports.sql — （廃止した機能の保存先・書き出し用に残す）
-- ############################################################
-- 📊 テーマレポート（Theme Report）の保存先。
--
-- ユーザーが特定テーマ（例: 営業）について生成した統合レポートを保存し、
-- AI タブ →「📊 テーマレポート」→「🕒 履歴」から見返せるようにする。
--
-- 任意マイグレーション: 未適用でも機能は動く（生成・コピーはその場で可能、
-- 履歴の保存/表示だけが無効になる）。クライアントの ai.js
-- saveThemeReport / loadThemeReports / deleteThemeReport は schema-error 時に
-- graceful degradation する（保存は no-op、履歴は availability:false で非表示）。
--
-- Supabase の SQL Editor にコピペで実行する想定。

create table if not exists public.theme_reports (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  theme         text not null,
  content       text not null,
  generated_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.theme_reports ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.theme_reports ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.theme_reports ADD COLUMN IF NOT EXISTS theme text;
ALTER TABLE public.theme_reports ADD COLUMN IF NOT EXISTS content text;
ALTER TABLE public.theme_reports ADD COLUMN IF NOT EXISTS generated_at timestamptz not null default now();
ALTER TABLE public.theme_reports ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();

-- 履歴一覧（新しい順）用のインデックス。
create index if not exists theme_reports_user_idx
  on public.theme_reports(user_id, generated_at desc);

-- Row Level Security: 自分の行だけ読み書きできる。
alter table public.theme_reports enable row level security;

-- 冪等性のため既存ポリシーを drop してから作り直す。
drop policy if exists "theme_reports_select_own" on public.theme_reports;
drop policy if exists "theme_reports_insert_own" on public.theme_reports;
drop policy if exists "theme_reports_update_own" on public.theme_reports;
drop policy if exists "theme_reports_delete_own" on public.theme_reports;

create policy "theme_reports_select_own" on public.theme_reports
  for select using (auth.uid() = user_id);

create policy "theme_reports_insert_own" on public.theme_reports
  for insert with check (auth.uid() = user_id);

create policy "theme_reports_update_own" on public.theme_reports
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "theme_reports_delete_own" on public.theme_reports
  for delete using (auth.uid() = user_id);


-- ############################################################
-- 18. supabase_reading_sessions.sql — 読む（集中モード）の読書の時間
-- ############################################################
-- ⏱ 読書の時間（集中モード・2026-10-09 オーナー「時間を決めて読書する」）
--
-- 集中モード（タイマー／計測）でおわったときに 1 回分を 1 行残す。画面に出すのは
-- 「今日この本を何分読んだか」と「この本で これまで何分」だけ（連続日数・目標・順位は作らない）。
-- 書き手はアプリ（src/lib/readingSessions.js・本人の行だけ・RLS）。
-- 未適用でも壊れない: 表が無いエラーなら端末の localStorage（orime.readingSessions.v1）に控える（ほかの端末には出ない）。
-- 本を消すと、その本の行も消える（ON DELETE CASCADE）。退会・データの初期化はアプリが本人の行を消す。データの書き出しの対象。
-- 冪等（何度流しても同じ）。Supabase の SQL Editor に貼って実行する。

create table if not exists public.reading_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  started_at timestamptz not null,
  ended_at timestamptz not null,
  seconds integer not null,
  mode text not null,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS book_id uuid references public.books(id) on delete cascade;
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS started_at timestamptz;
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS ended_at timestamptz;
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS seconds integer;
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS mode text;
ALTER TABLE public.reading_sessions ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

-- 値の決まり（制約名で冪等に足す）。1 回は 6 時間まで（アプリも 6 時間で止める）。
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reading_sessions_seconds_check') then
    alter table public.reading_sessions add constraint reading_sessions_seconds_check check (seconds >= 0 and seconds <= 21600);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reading_sessions_mode_check') then
    alter table public.reading_sessions add constraint reading_sessions_mode_check check (mode in ('timer', 'count'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reading_sessions_range_check') then
    alter table public.reading_sessions add constraint reading_sessions_range_check check (ended_at >= started_at);
  end if;
end $$;

-- 一覧（本人の新しい順）と、本ごとの合計。
create index if not exists reading_sessions_user_started_idx on public.reading_sessions (user_id, started_at desc);
create index if not exists reading_sessions_book_idx on public.reading_sessions (book_id);

-- RLS: 本人の行だけ。書くときは、その本も本人のものであること。
alter table public.reading_sessions enable row level security;

drop policy if exists "reading_sessions_select_own" on public.reading_sessions;
create policy "reading_sessions_select_own" on public.reading_sessions
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "reading_sessions_insert_own" on public.reading_sessions;
create policy "reading_sessions_insert_own" on public.reading_sessions
  for insert to authenticated with check (
    auth.uid() = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = auth.uid())
  );

drop policy if exists "reading_sessions_update_own" on public.reading_sessions;
-- 書き換えても、ほかの人の本につけ替えられない（insert と同じ確かめ・2026-10-10）。
create policy "reading_sessions_update_own" on public.reading_sessions
  for update to authenticated using (auth.uid() = user_id) with check (
    auth.uid() = user_id
    and exists (select 1 from public.books b where b.id = book_id and b.user_id = auth.uid())
  );

drop policy if exists "reading_sessions_delete_own" on public.reading_sessions;
create policy "reading_sessions_delete_own" on public.reading_sessions
  for delete to authenticated using (auth.uid() = user_id);


-- ############################################################
-- 19. supabase_book_field_cache.sql — 本の分野（本ごとに 1 回決めて全員で使う）
-- ############################################################
-- 🏷 本の分野を、本ごとに 1 回だけ決めて全員で使う（2026-10-11 オーナー「この本以外の精度が上がるように仕組みを根本的に修正してね」）
--
-- 分野（lib/bookFields.js の 20 の一覧）は、利用者ではなく「本」で決まる。サーバーが本の公開の書誌（書名・副題・著者・
-- 出版社・紹介文・目次・楽天ブックスのジャンル）から 1 回だけ決め、ここに残す。次にだれかが同じ本を足したときは、ここから返す。
--   book_field_cache  … 本ごとの分野（book_key＝ISBN13 か、書名＋著者を整えた鍵）。source＝genre（書店のジャンルだけで決まった）
--                       / ai（AI が一覧から選んだ）/ keywords（AI が使えなかったときの言葉の仕分け＝あとでもう一度）。
--                       version は決め方の版（api/_bookFields.js の BOOK_FIELDS_VERSION）。古い版・0（直してほしいの声が多い）は決め直す。
--   book_field_votes  … 利用者が自動の分野を選び直したときの声（本と分野と +1/-1 と、利用者 id のハッシュ voter＝
--                       同じ人の 2 回目を除く目印・利用者 id そのものは残さない）。今の分野を決めた後に、別々の 3 人が
--                       残っている分野に -1 を入れたら、その本の分野を決め直す（version を 0 に）。
--   書くのはログインした人の呼び出しだけ（/api/cover が Bearer を確かめる・2026-10-10 監査）。
--   book_field_ai_daily … 1 日に AI で決める本の数（env BOOK_FIELDS_DAILY_LIMIT・既定 2000）を数える。
-- 書き手・読み手はサーバー（/api/cover?fields=1・service_role）だけ。RLS 有効・ポリシー無し＝アプリから直接は読めない。
-- 利用者のメモ・個人の情報は入らない（本の公開の書誌から決めた分野だけ）。
-- 未適用でも壊れない: サーバーはその場で決めて返すだけ（覚えない・AI は 1 日の上限を数えられないので呼ばない）。
-- 冪等（何度流しても同じ）。Supabase の SQL Editor に貼って実行する。

create table if not exists public.book_field_cache (
  book_key text primary key,
  isbn text,
  fields text[] not null default '{}',
  source text not null default 'keywords',
  genre_ids text[] not null default '{}',
  model text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS book_key text;
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS isbn text;
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS fields text[] not null default '{}';
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS source text not null default 'keywords';
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS genre_ids text[] not null default '{}';
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS model text;
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS version integer not null default 1;
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.book_field_cache ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'book_field_cache_source_check') then
    alter table public.book_field_cache add constraint book_field_cache_source_check check (source in ('genre', 'ai', 'keywords'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'book_field_cache_fields_check') then
    alter table public.book_field_cache add constraint book_field_cache_fields_check check (cardinality(fields) between 1 and 2);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'book_field_cache_key_check') then
    alter table public.book_field_cache add constraint book_field_cache_key_check check (char_length(book_key) between 3 and 120);
  end if;
end $$;

create index if not exists book_field_cache_isbn_idx on public.book_field_cache (isbn);

alter table public.book_field_cache enable row level security;

create table if not exists public.book_field_votes (
  id bigserial primary key,
  book_key text not null,
  field text not null,
  delta smallint not null,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.book_field_votes ADD COLUMN IF NOT EXISTS id bigserial;
ALTER TABLE public.book_field_votes ADD COLUMN IF NOT EXISTS book_key text;
ALTER TABLE public.book_field_votes ADD COLUMN IF NOT EXISTS field text;
ALTER TABLE public.book_field_votes ADD COLUMN IF NOT EXISTS delta smallint;
ALTER TABLE public.book_field_votes ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'book_field_votes_delta_check') then
    alter table public.book_field_votes add constraint book_field_votes_delta_check check (delta in (-1, 1));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'book_field_votes_field_check') then
    alter table public.book_field_votes add constraint book_field_votes_field_check check (char_length(field) between 1 and 30);
  end if;
end $$;

create index if not exists book_field_votes_key_idx on public.book_field_votes (book_key, created_at desc);

-- 🛡 1 人 1 冊・1 つの分野に 1 回（2026-10-10 監査）。voter＝利用者 id のハッシュ（api/_bookFields.js の voterHash・
--   利用者 id そのものは残さない）。前からある行は voter が null（null どうしは重ならないので一意の索引は付けられる・
--   サーバーは voter の無い行を数えない）。
alter table public.book_field_votes add column if not exists voter text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'book_field_votes_voter_check') then
    alter table public.book_field_votes add constraint book_field_votes_voter_check check (voter is null or char_length(voter) between 8 and 64);
  end if;
end $$;

create unique index if not exists book_field_votes_voter_uq on public.book_field_votes (book_key, field, voter);

alter table public.book_field_votes enable row level security;

create table if not exists public.book_field_ai_daily (
  day date primary key,
  calls integer not null default 0
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.book_field_ai_daily ADD COLUMN IF NOT EXISTS day date;
ALTER TABLE public.book_field_ai_daily ADD COLUMN IF NOT EXISTS calls integer not null default 0;

alter table public.book_field_ai_daily enable row level security;

-- 1 日の上限の内側なら +1 して新しい回数を、届いていれば -1 を返す（同時に呼ばれても超えない・1 文の UPDATE）。
create or replace function public.reserve_book_field_ai(p_day date, p_limit integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_calls integer;
begin
  insert into public.book_field_ai_daily as d (day, calls) values (p_day, 1)
  on conflict (day) do update set calls = d.calls + 1 where d.calls < p_limit
  returning calls into v_calls;
  return coalesce(v_calls, -1);
end;
$$;

revoke all on function public.reserve_book_field_ai(date, integer) from public;
grant execute on function public.reserve_book_field_ai(date, integer) to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.reserve_book_field_ai(date, integer) from anon;
revoke all on function public.reserve_book_field_ai(date, integer) from authenticated;


-- ############################################################
-- 20. supabase_mcp_tokens.sql — AI と連携（MCP）の接続キー
-- ############################################################
-- 🔌 AI と連携（MCP）の接続キー（2026-11-07 オーナー「アプリと AI が繋がるようにしたい」）
--
-- 利用者が Claude・ChatGPT・Claude Code などの AI から、自分の本・メモ・行動を呼べるようにする
-- orime の MCP サーバー（api/mcp.js）の鍵。キーそのものは保存せず、SHA-256 のハッシュだけを持つ
-- （キーは作ったその場で 1 回だけ見せる・なくしたら作り直す）。
--
-- 書き手:
--   - アプリ（本人・RLS）: 作る（insert）・名前を変える／取り消す（update）・消す（delete）・一覧（select）
--   - サーバー（service_role）: ハッシュで探して本人を決め、last_used_at を更新する
-- 取り消したキー（revoked_at が入った行）は、サーバーが受け付けない。
-- 退会はアプリが本人の行を消す（auth.users の削除でも ON DELETE CASCADE で消える）。
-- 未適用でも壊れない: 設定の「AI と連携」が「まだ使えません」の案内になるだけ。
-- 冪等（何度流しても同じ）。Supabase の SQL Editor に貼って実行する。

create table if not exists public.mcp_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  token_hash text not null,
  name text not null default '',
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.mcp_tokens ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.mcp_tokens ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.mcp_tokens ADD COLUMN IF NOT EXISTS token_hash text;
ALTER TABLE public.mcp_tokens ADD COLUMN IF NOT EXISTS name text not null default '';
ALTER TABLE public.mcp_tokens ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.mcp_tokens ADD COLUMN IF NOT EXISTS last_used_at timestamptz;
ALTER TABLE public.mcp_tokens ADD COLUMN IF NOT EXISTS revoked_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'mcp_tokens_hash_check') then
    -- SHA-256 の 16 進（64 字・小文字）だけ。
    alter table public.mcp_tokens add constraint mcp_tokens_hash_check check (token_hash ~ '^[0-9a-f]{64}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'mcp_tokens_name_check') then
    alter table public.mcp_tokens add constraint mcp_tokens_name_check check (char_length(name) <= 60);
  end if;
end $$;

-- サーバーがハッシュで探す（1 つのキーは 1 行）。
create unique index if not exists mcp_tokens_hash_uq on public.mcp_tokens (token_hash);
create index if not exists mcp_tokens_user_idx on public.mcp_tokens (user_id, created_at desc);

-- RLS: 本人の行だけ。
alter table public.mcp_tokens enable row level security;

drop policy if exists "mcp_tokens_select_own" on public.mcp_tokens;
create policy "mcp_tokens_select_own" on public.mcp_tokens
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "mcp_tokens_insert_own" on public.mcp_tokens;
create policy "mcp_tokens_insert_own" on public.mcp_tokens
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "mcp_tokens_update_own" on public.mcp_tokens;
create policy "mcp_tokens_update_own" on public.mcp_tokens
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "mcp_tokens_delete_own" on public.mcp_tokens;
create policy "mcp_tokens_delete_own" on public.mcp_tokens
  for delete to authenticated using (auth.uid() = user_id);


-- ############################################################
-- 21. supabase_profiles.sql — プロフィール（ニックネーム・好きな本・おすすめの 1 行・公開のページ・通報）
-- ############################################################
-- 👤 プロフィール（2026-11-21 オーナー「アカウント作成ができるようになりたい・ニックネームと好きな本とその本のおすすめの 1 行」）
--
-- ニックネーム・好きな本（書名・著者・ISBN・表紙）・おすすめの 1 行。本人が「公開する」をオンにしたときだけ、
-- 共有リンクのページ（/u/<id>・api/_profilePage.js）でほかの人が見られる。既定はオフ（公開しない）。
-- <id> は本人が選ばない無作為の 10 字（名前の取り合い・なりすましを防ぐ）。
--
-- 書き手:
--   - アプリ（本人・RLS）: 作る・直す・消す・読む（src/lib/profile.js）
--   - サーバー（service_role）: 公開のページを描く（public_profile）・通報を残す（profile_reports）・
--     運営が隠す（hidden=true＝公開していても出さない）
-- 退会はアプリが本人の行を消す（auth.users の削除でも ON DELETE CASCADE で消える）。
-- 2026-11-21（2 回目・オーナー「本棚を公開するのも・自己紹介も・メモは公開しない」）:
--   自己紹介 bio（160 字）・本棚も公開する shelf_public（既定 false）・公開の本棚から外した本 shelf_hidden（本の id・2000 冊まで）。
--   公開のページは shelf_public のときだけ、本の書名・著者・表紙・状態・評価・分野を出す（メモは出さない）。
-- 未適用でも壊れない: アプリは端末にだけ控え、公開のページは「見つかりません」になる。
-- 冪等（何度流しても同じ）。Supabase の SQL Editor に貼って実行する。

create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  public_id text not null,
  nickname text not null default '',
  fav_title text not null default '',
  fav_author text not null default '',
  fav_isbn text not null default '',
  fav_cover text not null default '',
  fav_line text not null default '',
  is_public boolean not null default false,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS user_id uuid default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS public_id text;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS nickname text not null default '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS fav_title text not null default '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS fav_author text not null default '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS fav_isbn text not null default '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS fav_cover text not null default '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS fav_line text not null default '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_public boolean not null default false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS hidden boolean not null default false;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_public_id_check') then
    alter table public.profiles add constraint profiles_public_id_check check (public_id ~ '^[a-z0-9]{10}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_lengths_check') then
    alter table public.profiles add constraint profiles_lengths_check check (
      char_length(nickname) <= 20 and char_length(fav_title) <= 120 and char_length(fav_author) <= 80
      and char_length(fav_isbn) <= 13 and char_length(fav_cover) <= 500 and char_length(fav_line) <= 80
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_cover_check') then
    -- 表紙は https の画像の URL だけ（空も可）。
    alter table public.profiles add constraint profiles_cover_check check (fav_cover = '' or fav_cover ~ '^https://');
  end if;
end $$;

alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles add column if not exists shelf_public boolean not null default false;
alter table public.profiles add column if not exists shelf_hidden uuid[] not null default '{}';
-- 自分のアイコン（2026-11-21・決まった 10 個の名前だけ・空は選んでいない・src/lib/avatars.js）。
alter table public.profiles add column if not exists avatar text not null default '';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_avatar_check') then
    alter table public.profiles add constraint profiles_avatar_check check (
      avatar in ('', 'book', 'coffee', 'leaf', 'moon', 'sun', 'feather', 'mountain', 'waves', 'cat', 'bird')
    );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_shelf_check') then
    alter table public.profiles add constraint profiles_shelf_check check (
      char_length(bio) <= 160 and cardinality(shelf_hidden) <= 2000
    );
  end if;
end $$;

-- 2026-11-21（3 回目・オーナー「本の画像を押したらその人のこの本のまとめを見られるように」「好きな言葉はメモから選べるように」）:
--   本のまとめも公開する summary_public（既定 false・本棚も公開するのオンが前提）。前に「メモは見えません」と案内して
--   本棚を公開した人のまとめを、本人が選ばないまま出さないための印。好きな言葉（fav_line）は 200 字まで（メモから選ぶため）。
alter table public.profiles add column if not exists summary_public boolean not null default false;
alter table public.profiles drop constraint if exists profiles_lengths_check;
alter table public.profiles add constraint profiles_lengths_check check (
  char_length(nickname) <= 20 and char_length(fav_title) <= 120 and char_length(fav_author) <= 80
  and char_length(fav_isbn) <= 13 and char_length(fav_cover) <= 500 and char_length(fav_line) <= 200
);

-- 2026-11-23（オーナー「本棚ごとではなく、その本だけを共有できるようにしたい」）:
--   1 冊だけ共有した本 shared_books（本の id・500 冊まで）。プロフィールや本棚を公開していなくても、
--   その本のページ（/u/<id>/b/<本の id>）だけをリンクで見せる（書名・著者・表紙・状態・評価・この本のまとめ）。
alter table public.profiles add column if not exists shared_books uuid[] not null default '{}';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_shared_books_check') then
    alter table public.profiles add constraint profiles_shared_books_check check (cardinality(shared_books) <= 500);
  end if;
end $$;

create unique index if not exists profiles_public_id_uq on public.profiles (public_id);

-- RLS: 本人の行だけ。hidden（運営が隠した印）は本人が外せない＝update で変えられない（下のトリガー）。
alter table public.profiles enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = user_id and hidden = false);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  -- 運営に隠されたページは本人が消せない（消して新しい ID で作り直すと公開に戻れた・2026-11-26 監査）。
  -- 退会はサーバーが service_role で消すので、この決まりの外。
  for delete to authenticated using (auth.uid() = user_id and hidden = false);

-- 登録せずに始めた（匿名の）アカウントか。ログインの印（JWT）の is_anonymous ではなく、auth.users の今の値で見る
-- （2026-11-22: 登録せずに始めて、あとで Apple・メールでアカウントを作った人は、古い印が残っている間「匿名」に見え、
--   公開するを保存しても黙ってオフに戻っていた）。auth.users が読めないときだけ印で見る。
create or replace function public._auth_is_anonymous()
returns boolean
language sql
stable
security definer
set search_path = public, auth
as $$
  select coalesce(
    (select u.is_anonymous from auth.users u where u.id = auth.uid()),
    coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
  )
$$;
revoke all on function public._auth_is_anonymous() from public, anon;
grant execute on function public._auth_is_anonymous() to authenticated, service_role;

-- 運営が隠した・通報がたまった public_id か（2026-11-22: 隠された人が行を消して同じ ID で作り直すと、表示が戻っていた）。
-- profile_reports は利用者から読めないので SECURITY DEFINER。plpgsql＝表がまだ無くても作れる（無ければ false）。
create or replace function public._public_id_held(p_public_id text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return exists (select 1 from public.profile_reports where public_id = p_public_id and status = 'hidden')
      or (select count(*) from public.profile_reports where public_id = p_public_id and status = 'open') >= 3;
exception when undefined_table then
  return false;
end;
$$;
revoke all on function public._public_id_held(text) from public, anon;
grant execute on function public._public_id_held(text) to authenticated, service_role;

-- 本人の update では hidden と public_id を変えさせない（service_role は変えられる）・updated_at を今に。
-- 匿名のアカウントは insert・update とも公開をオフに戻す。
create or replace function public.profiles_guard()
returns trigger
language plpgsql
as $$
begin
  -- 利用者（ログインした人）の更新のときだけ守る。service_role と SQL Editor（運営が隠すとき）は auth.uid() が無い。
  -- 通報がたまって隠す関数（supabase_follows.sql の report_profile・SECURITY DEFINER）は、関数の持ち主として動くので通す
  -- （利用者が表を直接変えるときの current_user は authenticated）。
  if auth.uid() is not null and tg_op = 'UPDATE' and current_user in ('authenticated', 'anon') then
    new.hidden := old.hidden;
    new.public_id := old.public_id;
    new.created_at := old.created_at;
  end if;
  -- 作った日時は利用者が決められない（通報を数えるかの「3 日」の条件をすり抜けられた・2026-11-26 監査）。
  if auth.uid() is not null and tg_op = 'INSERT' and current_user in ('authenticated', 'anon') then
    new.created_at := now();
  end if;
  -- 作り直し（INSERT）でも、隠された ID なら隠したまま（2026-11-22）。
  if auth.uid() is not null and tg_op = 'INSERT' and current_user in ('authenticated', 'anon') and public._public_id_held(new.public_id) then
    new.hidden := true;
  end if;
  -- 登録せずに始めた人（匿名のアカウント）は公開できない（何個でも作れて、隠しても作り直せるため・App 審査 1.2）。
  if public._auth_is_anonymous() then
    new.is_public := false;
    new.shelf_public := false;
    new.summary_public := false;
    new.shared_books := '{}';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update on public.profiles
  for each row execute function public.profiles_guard();

-- 通報（公開のページの「通報する」・api/_profilePage.js が service_role で入れる）。
-- 通報した人の情報は残さない（IP も保存しない・理由の文だけ）。
create table if not exists public.profile_reports (
  id bigint generated always as identity primary key,
  public_id text not null,
  reason text not null default '',
  status text not null default 'open',
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.profile_reports ADD COLUMN IF NOT EXISTS id bigint generated always as identity;
ALTER TABLE public.profile_reports ADD COLUMN IF NOT EXISTS public_id text;
ALTER TABLE public.profile_reports ADD COLUMN IF NOT EXISTS reason text not null default '';
ALTER TABLE public.profile_reports ADD COLUMN IF NOT EXISTS status text not null default 'open';
ALTER TABLE public.profile_reports ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profile_reports_check') then
    alter table public.profile_reports add constraint profile_reports_check check (
      public_id ~ '^[a-z0-9]{10}$' and char_length(reason) <= 500 and status in ('open', 'hidden', 'dismissed')
    );
  end if;
end $$;

create index if not exists profile_reports_open_idx on public.profile_reports (status, created_at desc);
alter table public.profile_reports enable row level security;
-- ポリシーなし＝クライアントからは読み書きできない（service_role だけ）。


-- ############################################################
-- 22. supabase_follows.sql — フォロー（申し込み・承認・ブロック・承認した人だけが見られる本棚とまとめ）
-- ############################################################
-- 👥 フォロー（2026-11-21 オーナー「その人をフォロー、フォロワーにすることができるようにして、フォロー認証をされたら常に見ることができるように」）
--
-- 決まり（オーナー裁定）:
--   - 相手を見つけるのは、相手が渡したリンク（/u/<public_id>）か ID だけ。名前で探す機能は作らない。
--   - フォローは申し込み → 相手が「承認」したときだけ成り立つ。承認された人は、相手の本棚と「この本のまとめ」を
--     いつでも見られる（公開するがオフでも・本人が公開の本棚から外した本は出さない）。
--   - ブロックすると、その人とのフォローは両方向とも消え、申し込みも見ることもできなくなる。
--   - 登録せずに始めた人（匿名のアカウント）とニックネームの無い人は、申し込めない（なりすまし・使い捨てを防ぐ）。
-- 読み書きはすべて下の関数（SECURITY DEFINER・ログインした人だけ）。表はクライアントから直接は書けない。
-- 依存: supabase_profiles.sql（profiles・public_id）。books（書名・表紙・状態・評価・leverage_memo＝この本のまとめ）。
-- 退会は auth.users の削除で ON DELETE CASCADE で消える。
-- 未適用でも壊れない（アプリはフォローの画面で「まだ使えません」と出す）。冪等。

create table if not exists public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  primary key (follower_id, followee_id)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.follows ADD COLUMN IF NOT EXISTS follower_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.follows ADD COLUMN IF NOT EXISTS followee_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.follows ADD COLUMN IF NOT EXISTS status text not null default 'pending';
ALTER TABLE public.follows ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.follows ADD COLUMN IF NOT EXISTS accepted_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'follows_check') then
    alter table public.follows add constraint follows_check check (
      status in ('pending', 'accepted') and follower_id <> followee_id
    );
  end if;
end $$;

create index if not exists follows_followee_idx on public.follows (followee_id, status);
alter table public.follows enable row level security;
drop policy if exists "follows_select_own" on public.follows;
create policy "follows_select_own" on public.follows
  for select to authenticated using (auth.uid() = follower_id or auth.uid() = followee_id);
-- 書き込みのポリシーは無い＝関数だけが書く。

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS blocker_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS blocked_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.user_blocks ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
alter table public.user_blocks enable row level security;
drop policy if exists "user_blocks_select_own" on public.user_blocks;
create policy "user_blocks_select_own" on public.user_blocks
  for select to authenticated using (auth.uid() = blocker_id);

-- ─── 小さな助け ───────────────────────────────────────────
-- 呼んだ人（匿名でない・ログインしている）。
create or replace function public._follow_me()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  return auth.uid();
end;
$$;

-- 匿名のアカウントか（auth.users の今の値・supabase_profiles.sql の _auth_is_anonymous・2026-11-22）。
create or replace function public._is_anonymous()
returns boolean
language sql
stable
as $$ select public._auth_is_anonymous() $$;

-- public_id → user_id（運営が隠した人は見つからない）。
create or replace function public._user_by_public_id(p_public_id text)
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select user_id from public.profiles
   where public_id = lower(trim(coalesce(p_public_id, ''))) and hidden = false
   limit 1
$$;

create or replace function public._blocked_between(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.user_blocks
                  where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a))
$$;

-- 人の短い見え方（一覧に出すもの）。
create or replace function public._person(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object('public_id', p.public_id, 'nickname', p.nickname, 'avatar', p.avatar)
    from public.profiles p where p.user_id = p_user
$$;

-- 申し込んだ記録（1 日 50 件の上限を数える・取り消しても残る＝申し込み → 取り消しを繰り返して上限をすり抜けられた・2026-11-26 監査）。
-- RLS 有効・ポリシーなし＝関数（SECURITY DEFINER）だけが読み書きする。2 日より古い行は申し込むたびに本人の分を消す。
create table if not exists public.follow_request_log (
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.follow_request_log ADD COLUMN IF NOT EXISTS user_id uuid references auth.users (id) on delete cascade;
ALTER TABLE public.follow_request_log ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
create index if not exists follow_request_log_user_idx on public.follow_request_log (user_id, created_at desc);
alter table public.follow_request_log enable row level security;

-- ─── 申し込む・答える・やめる ─────────────────────────────
-- 戻り値: 'pending'（申し込んだ）・'accepted'（もう承認されている）・'self'・'not_found'・'no_profile'・'anonymous'
create or replace function public.follow_request(p_public_id text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  target uuid;
  st text;
begin
  if public._is_anonymous() then return 'anonymous'; end if;
  if not exists (select 1 from public.profiles where user_id = me and nickname <> '' and hidden = false) then
    return 'no_profile';
  end if;
  target := public._user_by_public_id(p_public_id);
  if target is null then return 'not_found'; end if;
  if target = me then return 'self'; end if;
  -- ブロックの有無は明かさない（見つからないのと同じ答え）。
  if public._blocked_between(me, target) then return 'not_found'; end if;
  -- 申し込みは 1 人 1 日 50 件まで（いたずらの大量の申し込みを止める）。取り消した申し込みも数える（follow_request_log）。
  delete from public.follow_request_log where user_id = me and created_at < now() - interval '2 days';
  if (select count(*) from public.follow_request_log where user_id = me and created_at > now() - interval '1 day') >= 50
     or (select count(*) from public.follows where follower_id = me and created_at > now() - interval '1 day') >= 50 then
    return 'too_many';
  end if;
  insert into public.follows (follower_id, followee_id) values (me, target)
    on conflict (follower_id, followee_id) do nothing;
  if found then insert into public.follow_request_log (user_id) values (me); end if;
  select status into st from public.follows where follower_id = me and followee_id = target;
  return st;
end;
$$;

-- 自分あての申し込みに答える（承認／断る＝消す）。戻り値 'accepted'・'declined'・'not_found'
create or replace function public.follow_respond(p_public_id text, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  other uuid := public._user_by_public_id(p_public_id);
begin
  if other is null then return 'not_found'; end if;
  if p_accept then
    update public.follows set status = 'accepted', accepted_at = now()
     where follower_id = other and followee_id = me and status = 'pending';
    if found then return 'accepted'; end if;
    return 'not_found';
  end if;
  delete from public.follows where follower_id = other and followee_id = me;
  return 'declined';
end;
$$;

-- やめる: p_as='following'＝自分がフォローをやめる（申し込みの取り消しも）／'follower'＝相手をフォロワーから外す。
create or replace function public.follow_remove(p_public_id text, p_as text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  other uuid := public._user_by_public_id(p_public_id);
begin
  if other is null then return false; end if;
  if p_as = 'follower' then
    delete from public.follows where follower_id = other and followee_id = me;
  else
    delete from public.follows where follower_id = me and followee_id = other;
  end if;
  return found;
end;
$$;

-- ブロック（フォローは両方向とも消す）・ブロックを外す。
create or replace function public.block_user(p_public_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  other uuid := (select user_id from public.profiles where public_id = lower(trim(coalesce(p_public_id, ''))) limit 1);
begin
  if other is null or other = me then return false; end if;
  insert into public.user_blocks (blocker_id, blocked_id) values (me, other) on conflict do nothing;
  delete from public.follows where (follower_id = me and followee_id = other) or (follower_id = other and followee_id = me);
  return true;
end;
$$;

create or replace function public.unblock_user(p_public_id text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  other uuid := (select user_id from public.profiles where public_id = lower(trim(coalesce(p_public_id, ''))) limit 1);
begin
  if other is null then return false; end if;
  delete from public.user_blocks where blocker_id = me and blocked_id = other;
  return found;
end;
$$;

-- ─── 読む ────────────────────────────────────────────────
-- 自分のフォローの一覧（フォロー中・フォロワー・届いた申し込み・送った申し込み・ブロック中）。
-- （2026-11-23 に 'me'＝自分の設定を足した版が下の「相手のフォロー中・フォロワー」の節にある・後勝ち）
create or replace function public.my_follows()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
begin
  return jsonb_build_object(
    'following', coalesce((select jsonb_agg(public._person(f.followee_id) || jsonb_build_object('since', f.accepted_at) order by f.accepted_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.followee_id and p.hidden = false
                            where f.follower_id = me and f.status = 'accepted'), '[]'::jsonb),
    'sent',      coalesce((select jsonb_agg(public._person(f.followee_id) || jsonb_build_object('since', f.created_at) order by f.created_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.followee_id and p.hidden = false
                            where f.follower_id = me and f.status = 'pending'), '[]'::jsonb),
    'followers', coalesce((select jsonb_agg(public._person(f.follower_id) || jsonb_build_object('since', f.accepted_at) order by f.accepted_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.follower_id and p.hidden = false
                            where f.followee_id = me and f.status = 'accepted'), '[]'::jsonb),
    'requests',  coalesce((select jsonb_agg(public._person(f.follower_id) || jsonb_build_object('since', f.created_at) order by f.created_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.follower_id and p.hidden = false
                            where f.followee_id = me and f.status = 'pending'), '[]'::jsonb),
    'blocked',   coalesce((select jsonb_agg(public._person(b.blocked_id) || jsonb_build_object('since', b.created_at) order by b.created_at desc)
                             from public.user_blocks b where b.blocker_id = me), '[]'::jsonb)
  );
end;
$$;

-- 人の様子（リンクを開いたとき・申し込む前）。ニックネームとアイコンはいつも、自己紹介と好きな本は公開しているか承認済みのときだけ。
-- relation: 'self'・'accepted'・'pending'・'none'
create or replace function public.profile_preview(p_public_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  other uuid := public._user_by_public_id(p_public_id);
  rel text;
  p public.profiles%rowtype;
begin
  if other is null or public._blocked_between(me, other) then return null; end if;
  select * into p from public.profiles where user_id = other;
  if other = me then rel := 'self';
  else rel := coalesce((select status from public.follows where follower_id = me and followee_id = other), 'none');
  end if;
  return jsonb_build_object('public_id', p.public_id, 'nickname', p.nickname, 'avatar', p.avatar, 'relation', rel)
    || case when p.is_public or rel in ('accepted', 'self') then
         jsonb_build_object('bio', p.bio, 'fav_title', p.fav_title, 'fav_author', p.fav_author, 'fav_cover', p.fav_cover, 'fav_line', p.fav_line)
       else '{}'::jsonb end
    -- 読書の積み重ね（2026-11-23）: 読了の冊数は本棚を見せている人（公開の本棚・承認済み）だけ、まとめのある本の数は
    --   まとめも見せている人だけ。本人が公開の本棚から外した本は数えない。
    || case when rel in ('accepted', 'self') or (p.is_public and p.shelf_public) then
         jsonb_build_object('done_count', (select count(*) from public.books b
                                            where b.user_id = other and b.status = 'done'
                                              and not (b.id = any (coalesce(p.shelf_hidden, '{}')))))
       else '{}'::jsonb end
    || case when rel in ('accepted', 'self') or (p.is_public and p.shelf_public and p.summary_public) then
         jsonb_build_object('summary_count', (select count(*) from public.books b
                                               where b.user_id = other and coalesce(trim(b.leverage_memo), '') <> ''
                                                 and not (b.id = any (coalesce(p.shelf_hidden, '{}')))))
       else '{}'::jsonb end;
end;
$$;

-- 承認されたフォロー先の本棚（本の書名・著者・表紙・状態・評価・この本のまとめ）。承認されていなければ null。
-- 本人が公開の本棚から外した本（shelf_hidden）は出さない。まとめは 4,000 字まで。
create or replace function public.followee_shelf(p_public_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  other uuid := public._user_by_public_id(p_public_id);
  p public.profiles%rowtype;
begin
  if other is null or public._blocked_between(me, other) then return null; end if;
  if not exists (select 1 from public.follows where follower_id = me and followee_id = other and status = 'accepted') then
    return null;
  end if;
  select * into p from public.profiles where user_id = other;
  return jsonb_build_object(
    'profile', jsonb_build_object('public_id', p.public_id, 'nickname', p.nickname, 'avatar', p.avatar, 'bio', p.bio,
                                  'fav_title', p.fav_title, 'fav_author', p.fav_author, 'fav_cover', p.fav_cover, 'fav_line', p.fav_line),
    'books', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', b.id, 'title', b.title, 'author', coalesce(b.author, ''), 'cover', coalesce(b.cover, ''),
               'isbn', coalesce(b.isbn, ''), 'status', b.status, 'rating', coalesce(b.rating, 0),
               'summary', left(coalesce(b.leverage_memo, ''), 4000)
             ) order by b.updated_at desc)
        from (select * from public.books where user_id = other and not (id = any (coalesce(p.shelf_hidden, '{}')))
               order by updated_at desc limit 1000) b
    ), '[]'::jsonb)
  );
end;
$$;

-- ─── 相手のフォロー中・フォロワー（2026-11-23 オーナー「相手のフォローしている人、フォロワーの中身を見れて
--     その人とも繋がれるようにしたい」） ───────────────────────────────────────
-- 決まり（同日オーナー裁定）:
--   - 見られるのは、その人に承認された人（本棚と同じ）と本人だけ。
--   - profiles.follows_visible（既定 true）を本人がオフにすると、その人の一覧を見せず、ほかの人の一覧にもその人を出さない。
--   - 一覧に出すのは、運営が隠していない・ニックネームのある・一覧を見せている人だけ。見る人とブロックし合っている人は出さない。
--   - 一覧の人それぞれに、見る人から見た関係（self・accepted・pending・none）を添える＝その場でフォローできる。
alter table public.profiles add column if not exists follows_visible boolean not null default true;

-- 1 人ぶんの一覧の行（見る人 me から見た関係つき）。
create or replace function public._conn_person(p_user uuid, p_me uuid, p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with r as (
    select case when p_user = p_me then 'self'
                else coalesce((select status from public.follows where follower_id = p_me and followee_id = p_user), 'none') end as rel
  )
  select public._person(p_user) || jsonb_build_object('since', p_since, 'relation', r.rel)
    -- 一覧の 2 行目の手がかり（2026-11-23）: 読了の冊数は、本棚を見せている人（公開の本棚）か、見る人が承認済みのときだけ。
    || case when r.rel in ('accepted', 'self') or exists (select 1 from public.profiles p where p.user_id = p_user and p.is_public and p.shelf_public)
            then jsonb_build_object('done_count', (select count(*) from public.books b join public.profiles p on p.user_id = b.user_id
                                                     where b.user_id = p_user and b.status = 'done'
                                                       and not (b.id = any (coalesce(p.shelf_hidden, '{}')))))
            else '{}'::jsonb end
    from r
$$;

-- 戻り値: null（見られない）・{ visible: false }（本人が隠している）・{ visible: true, following: [...], followers: [...] }（各 500 人まで）
create or replace function public.followee_connections(p_public_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  other uuid := public._user_by_public_id(p_public_id);
begin
  if other is null or public._blocked_between(me, other) then return null; end if;
  if other <> me and not exists (select 1 from public.follows where follower_id = me and followee_id = other and status = 'accepted') then
    return null;
  end if;
  if not coalesce((select follows_visible from public.profiles where user_id = other), true) then
    return jsonb_build_object('visible', false);
  end if;
  return jsonb_build_object(
    'visible', true,
    'following', coalesce((
      select jsonb_agg(public._conn_person(x.uid, me, x.since) order by x.since desc nulls last)
        from (select f.followee_id as uid, f.accepted_at as since
                from public.follows f join public.profiles p on p.user_id = f.followee_id
               where f.follower_id = other and f.status = 'accepted'
                 and p.hidden = false and p.nickname <> '' and p.follows_visible
                 and not public._blocked_between(me, f.followee_id)
               order by f.accepted_at desc nulls last limit 500) x), '[]'::jsonb),
    'followers', coalesce((
      select jsonb_agg(public._conn_person(x.uid, me, x.since) order by x.since desc nulls last)
        from (select f.follower_id as uid, f.accepted_at as since
                from public.follows f join public.profiles p on p.user_id = f.follower_id
               where f.followee_id = other and f.status = 'accepted'
                 and p.hidden = false and p.nickname <> '' and p.follows_visible
                 and not public._blocked_between(me, f.follower_id)
               order by f.accepted_at desc nulls last limit 500) x), '[]'::jsonb)
  );
end;
$$;

-- 自分の一覧を見せるか（プロフィールの行が無ければ false＝まだ決められない）。
create or replace function public.set_follows_visible(p_visible boolean)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
begin
  update public.profiles set follows_visible = coalesce(p_visible, true) where user_id = me;
  return found;
end;
$$;

-- my_follows に自分の設定も添える（同じ形のまま 'me' を足す）。
create or replace function public.my_follows()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
begin
  return jsonb_build_object(
    'following', coalesce((select jsonb_agg(public._person(f.followee_id) || jsonb_build_object('since', f.accepted_at) order by f.accepted_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.followee_id and p.hidden = false
                            where f.follower_id = me and f.status = 'accepted'), '[]'::jsonb),
    'sent',      coalesce((select jsonb_agg(public._person(f.followee_id) || jsonb_build_object('since', f.created_at) order by f.created_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.followee_id and p.hidden = false
                            where f.follower_id = me and f.status = 'pending'), '[]'::jsonb),
    'followers', coalesce((select jsonb_agg(public._person(f.follower_id) || jsonb_build_object('since', f.accepted_at) order by f.accepted_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.follower_id and p.hidden = false
                            where f.followee_id = me and f.status = 'accepted'), '[]'::jsonb),
    'requests',  coalesce((select jsonb_agg(public._person(f.follower_id) || jsonb_build_object('since', f.created_at) order by f.created_at desc)
                             from public.follows f join public.profiles p on p.user_id = f.follower_id and p.hidden = false
                            where f.followee_id = me and f.status = 'pending'), '[]'::jsonb),
    'blocked',   coalesce((select jsonb_agg(public._person(b.blocked_id) || jsonb_build_object('since', b.created_at) order by b.created_at desc)
                             from public.user_blocks b where b.blocker_id = me), '[]'::jsonb),
    'me', jsonb_build_object('follows_visible', coalesce((select follows_visible from public.profiles where user_id = me), true))
  );
end;
$$;

-- ─── 通報（アプリのフォローの画面から・2026-11-22 App 審査 1.2） ─────────
-- アプリは別のオリジンなので公開のページの窓口（/api/profile-report）の答えを読めない。ここで受けて、届いたかを返す。
-- 通報した人の id は残さない。同じ人が同じ相手を何度通報しても 1 つに数えるための目印（id と相手から作った
-- 1 方向のハッシュ・reporter_key）だけを残す。
-- 自動で隠すのは、登録した（匿名でない）・ニックネームのあるプロフィールを 3 日より前に作った、別々の 3 人から
-- 開いている通報が届いたときだけ（counted・2026-11-22: 作ったばかりのアカウント 3 つで、だれでも隠せないように）。
-- 公開のページの通報（ログインなし）は運営が確かめるだけで、自動では隠さない（1 人でだれでも隠せないように）。
alter table public.profile_reports add column if not exists reporter_key text;
alter table public.profile_reports add column if not exists counted boolean not null default false;
create unique index if not exists profile_reports_reporter_uq
  on public.profile_reports (public_id, reporter_key) where reporter_key is not null and status = 'open';

-- 戻り値: 'ok'（受け付けた・もう受け付けていた）・'not_found'・'self'
create or replace function public.report_profile(p_public_id text, p_reason text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._follow_me();
  pid text := lower(trim(coalesce(p_public_id, '')));
  other uuid := (select user_id from public.profiles where public_id = pid limit 1);
  why text := left(regexp_replace(coalesce(p_reason, ''), '[\x00-\x08\x0b\x0c\x0e-\x1f]', '', 'g'), 500);
  key text;
  n integer;
begin
  if other is null then return 'not_found'; end if;
  if other = me then return 'self'; end if;
  key := encode(sha256(convert_to(me::text || ':' || pid, 'UTF8')), 'hex');
  insert into public.profile_reports (public_id, reason, reporter_key, counted)
    values (pid, trim(why), key, not public._is_anonymous() and exists (
      select 1 from public.profiles where user_id = me and nickname <> '')
      -- 作って 3 日たったアカウントか（プロフィールの日時ではなく auth の日時で見る＝本人が書き換えられない・2026-11-26 監査）
      and exists (select 1 from auth.users u where u.id = me and u.created_at < now() - interval '3 days'))
    on conflict (public_id, reporter_key) where reporter_key is not null and status = 'open' do nothing;
  select count(*) into n from public.profile_reports where public_id = pid and status = 'open' and counted;
  if n >= 3 then update public.profiles set hidden = true where public_id = pid and hidden = false; end if;
  return 'ok';
end;
$$;

-- 実行できるのはログインした人だけ（匿名のアカウントもログインはしているが、申し込みは関数の中で断る）。
do $$
declare f text;
begin
  foreach f in array array[
    'follow_request(text)', 'follow_respond(text, boolean)', 'follow_remove(text, text)', 'block_user(text)',
    'unblock_user(text)', 'my_follows()', 'profile_preview(text)', 'followee_shelf(text)', 'report_profile(text, text)',
    'followee_connections(text)', 'set_follows_visible(boolean)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['_follow_me()', '_user_by_public_id(text)', '_blocked_between(uuid, uuid)', '_person(uuid)', '_conn_person(uuid, uuid, timestamptz)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
  end loop;
end $$;


-- ############################################################
-- 23. supabase_goal_roadmaps.sql — 目標のロードマップと読書計画
-- ############################################################
-- 🧭 目標のロードマップと読書計画（2026-11-15 オーナー「1 年後・3 年後・5 年後の目標を、達成するには？で深掘りしてロードマップに・本棚の本で読書計画カレンダーに」）
--
-- 1 人に 1 行（horizon＝'all'＝1 年後・3 年後・5 年後の目標をつなぐ 1 本・2026-11-16。前の版の 'y1' / 'y3' / 'y5' の行も読める）。data（jsonb）に 深掘りの問いと答え・受け取ったまとめ・
-- ロードマップ（必要なこと・今の課題・区切りごとにやること・読む本の id・本棚に無いテーマ）・読書計画（1 日の分・始めた日）を持つ。
-- 目標の文そのものは Supabase Auth の user_metadata.app_goals（lib/goals.js）。ここの goal_text は作ったときの写し。
--
-- 書き手はアプリ（本人・RLS・lib/goalRoadmap.js の saveRoadmap＝upsert）。
-- 未適用でも壊れない（表が無ければ端末の localStorage `orime.goalRoadmaps.v1:<利用者>` に控える＝ほかの端末には出ない）。
-- 退会・データの初期化はアプリが本人の行を消す（auth.users の削除でも ON DELETE CASCADE で消える）。
-- 冪等（何度流しても同じ）。Supabase の SQL Editor に貼って実行する。

create table if not exists public.goal_roadmaps (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  horizon text not null,
  goal_text text not null default '',
  goal_at timestamptz,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, horizon)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.goal_roadmaps ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.goal_roadmaps ADD COLUMN IF NOT EXISTS horizon text;
ALTER TABLE public.goal_roadmaps ADD COLUMN IF NOT EXISTS goal_text text not null default '';
ALTER TABLE public.goal_roadmaps ADD COLUMN IF NOT EXISTS goal_at timestamptz;
ALTER TABLE public.goal_roadmaps ADD COLUMN IF NOT EXISTS data jsonb not null default '{}'::jsonb;
ALTER TABLE public.goal_roadmaps ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.goal_roadmaps ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();

do $$
begin
  -- 2026-11-16: 3 つの目標をつなぐ 1 本（'all'）を足した。前の版の制約（'y1'/'y3'/'y5' だけ）は作り直す。
  if exists (select 1 from pg_constraint where conname = 'goal_roadmaps_horizon_check'
             and pg_get_constraintdef(oid) not like '%all%') then
    alter table public.goal_roadmaps drop constraint goal_roadmaps_horizon_check;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'goal_roadmaps_horizon_check') then
    alter table public.goal_roadmaps add constraint goal_roadmaps_horizon_check check (horizon in ('y1', 'y3', 'y5', 'all'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'goal_roadmaps_text_check') then
    alter table public.goal_roadmaps add constraint goal_roadmaps_text_check check (char_length(goal_text) <= 200);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'goal_roadmaps_data_check') then
    -- ロードマップ 1 つは数 KB。大きすぎる書き込みを止める。
    alter table public.goal_roadmaps add constraint goal_roadmaps_data_check check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 32768);
  end if;
end $$;

alter table public.goal_roadmaps enable row level security;

drop policy if exists "goal_roadmaps_select_own" on public.goal_roadmaps;
create policy "goal_roadmaps_select_own" on public.goal_roadmaps
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "goal_roadmaps_insert_own" on public.goal_roadmaps;
create policy "goal_roadmaps_insert_own" on public.goal_roadmaps
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "goal_roadmaps_update_own" on public.goal_roadmaps;
create policy "goal_roadmaps_update_own" on public.goal_roadmaps
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "goal_roadmaps_delete_own" on public.goal_roadmaps;
create policy "goal_roadmaps_delete_own" on public.goal_roadmaps
  for delete to authenticated using (auth.uid() = user_id);


-- ############################################################
-- 24. supabase_favorite_authors.sql — お気に入りの著者（新しい本の知らせ）
-- ############################################################
-- ✍️ お気に入りの著者（2026-11-25 オーナー「著者をお気に入り登録できるようにして・新作が出たらおすすめする」）
--
-- 1 人・1 著者に 1 行。name_key は名前を比べるための形（NFKC・空白なし・小文字＝アプリの lib/favoriteAuthors.js の authorKey）。
-- dismissed_isbns＝ホームの「新しい本」の知らせを閉じた本・読みたいに入れた本（もう知らせない・200 冊まで）。
-- 新しい本かどうかは、お気に入りに入れた日（created_at）より後に出る本（予約を含む）で決める＝アプリが楽天の著者の本
--   （/api/cover?author_books=）と比べる。サーバーは利用者の情報を使わない。
--
-- 書き手はアプリ（本人・RLS）。
-- 未適用でも壊れない（表が無ければ端末の localStorage `orime.favAuthors.v1:<利用者>` に控える＝ほかの端末には出ない）。
-- 退会・データの初期化はアプリが本人の行を消す（auth.users の削除でも ON DELETE CASCADE で消える）。
-- 冪等（何度流しても同じ）。Supabase の SQL Editor に貼って実行する。

create table if not exists public.favorite_authors (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name_key text not null,
  name text not null,
  dismissed_isbns text[] not null default '{}',
  created_at timestamptz not null default now(),
  primary key (user_id, name_key)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.favorite_authors ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.favorite_authors ADD COLUMN IF NOT EXISTS name_key text;
ALTER TABLE public.favorite_authors ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE public.favorite_authors ADD COLUMN IF NOT EXISTS dismissed_isbns text[] not null default '{}';
ALTER TABLE public.favorite_authors ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'favorite_authors_name_check') then
    alter table public.favorite_authors add constraint favorite_authors_name_check
      check (char_length(name) between 1 and 80 and char_length(name_key) between 1 and 80);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'favorite_authors_dismissed_check') then
    alter table public.favorite_authors add constraint favorite_authors_dismissed_check
      check (coalesce(array_length(dismissed_isbns, 1), 0) <= 200);
  end if;
end $$;

alter table public.favorite_authors enable row level security;

drop policy if exists "favorite_authors_select_own" on public.favorite_authors;
create policy "favorite_authors_select_own" on public.favorite_authors
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "favorite_authors_insert_own" on public.favorite_authors;
create policy "favorite_authors_insert_own" on public.favorite_authors
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "favorite_authors_update_own" on public.favorite_authors;
create policy "favorite_authors_update_own" on public.favorite_authors
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "favorite_authors_delete_own" on public.favorite_authors;
create policy "favorite_authors_delete_own" on public.favorite_authors
  for delete to authenticated using (auth.uid() = user_id);


-- ############################################################
-- 25. supabase_advisor_books.sql — AI 選書の推薦用の本のデータ
-- ############################################################
-- 📚 AI 選書の推薦用の本のデータ（2026-11-17 オーナー「推薦できる本を徹底的に集めて、概要やおすすめする理由をデータとして整えて」
--    「1 週間に 1 回くらい新しい本のデータを出していきたい」）。
--
-- 何を: 楽天ブックスの売上順（分野ごと・言葉ごと）から集めた実在の本と、出版社の紹介文だけを材料に AI（Gemini Flash-Lite）が
--   書いた「概要・学べること・こんな悩みの人に・おすすめする理由・探す言葉・分野・段階」。
-- 誰が書く: サーバー（api/_advisorBooks.js・毎日の Cron＝api/keepalive.js が少しずつ・全部集めたら 7 日ごとに集め直す）。
-- 誰が読む: AI 選書（アプリ）が search_advisor_books で候補を引く（紹介文そのものは返さない）。運営は MCP の ops_books。
-- RLS: 有効・ポリシーなし＝表を直接は読めない（service_role と下の関数だけ）。
-- 何度流しても壊れない（冪等）。

create table if not exists public.advisor_books (
  isbn          text primary key check (isbn ~ '^97[89][0-9]{10}$'),
  title         text not null check (char_length(title) between 1 and 300),
  subtitle      text not null default '' check (char_length(subtitle) <= 300),
  author        text not null default '' check (char_length(author) <= 300),
  publisher     text not null default '' check (char_length(publisher) <= 100),
  pub_date      text not null default '' check (char_length(pub_date) <= 20),
  cover         text not null default '' check (char_length(cover) <= 500),
  genre_ids     text[] not null default '{}',
  sales_rank    integer,
  review_count  integer not null default 0,
  review_avg    numeric(3, 2),
  -- 出版社の紹介文（AI の材料・アプリには返さない・800 字まで）
  description   text not null default '' check (char_length(description) <= 1200),
  -- AI が書いたもの
  summary       text not null default '' check (char_length(summary) <= 300),
  points        text[] not null default '{}',
  for_whom      text[] not null default '{}',
  reason        text not null default '' check (char_length(reason) <= 200),
  keywords      text[] not null default '{}',
  fields        text[] not null default '{}',
  level         text not null default '' check (level in ('', '入門', '実践', '深掘り', '物語')),
  status        text not null default 'pending' check (status in ('pending', 'ready', 'thin', 'failed', 'hidden')),
  attempts      integer not null default 0,
  model         text not null default '',
  prompt_version integer not null default 0,
  source        text not null default '' check (char_length(source) <= 60),
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  summarized_at timestamptz,
  updated_at    timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS isbn text check (isbn ~ '^97[89][0-9]{10}$');
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS title text check (char_length(title) between 1 and 300);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS subtitle text not null default '' check (char_length(subtitle) <= 300);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS author text not null default '' check (char_length(author) <= 300);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS publisher text not null default '' check (char_length(publisher) <= 100);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS pub_date text not null default '' check (char_length(pub_date) <= 20);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS cover text not null default '' check (char_length(cover) <= 500);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS genre_ids text[] not null default '{}';
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS sales_rank integer;
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS review_count integer not null default 0;
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS review_avg numeric(3, 2);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS description text not null default '' check (char_length(description) <= 1200);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS summary text not null default '' check (char_length(summary) <= 300);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS points text[] not null default '{}';
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS for_whom text[] not null default '{}';
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS reason text not null default '' check (char_length(reason) <= 200);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS keywords text[] not null default '{}';
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS fields text[] not null default '{}';
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS level text not null default '' check (level in ('', '入門', '実践', '深掘り', '物語'));
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS status text not null default 'pending' check (status in ('pending', 'ready', 'thin', 'failed', 'hidden'));
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS attempts integer not null default 0;
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS model text not null default '';
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS prompt_version integer not null default 0;
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS source text not null default '' check (char_length(source) <= 60);
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS first_seen_at timestamptz not null default now();
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS last_seen_at timestamptz not null default now();
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS summarized_at timestamptz;
ALTER TABLE public.advisor_books ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();

create index if not exists advisor_books_status_rank_idx on public.advisor_books (status, sales_rank);
create index if not exists advisor_books_first_seen_idx on public.advisor_books (first_seen_at desc);
create index if not exists advisor_books_keywords_gin on public.advisor_books using gin (keywords);

alter table public.advisor_books enable row level security;

-- 集め方の進み具合（1 行だけ）。
create table if not exists public.advisor_books_state (
  id              integer primary key default 1 check (id = 1),
  plan_version    integer not null default 0,
  cursor          integer not null default 0,
  pass_started_at timestamptz,
  pass_done_at    timestamptz,
  last_run_at     timestamptz,
  last_result     jsonb not null default '{}'::jsonb check (pg_column_size(last_result) < 8192)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.advisor_books_state ADD COLUMN IF NOT EXISTS id integer default 1 check (id = 1);
ALTER TABLE public.advisor_books_state ADD COLUMN IF NOT EXISTS plan_version integer not null default 0;
ALTER TABLE public.advisor_books_state ADD COLUMN IF NOT EXISTS cursor integer not null default 0;
ALTER TABLE public.advisor_books_state ADD COLUMN IF NOT EXISTS pass_started_at timestamptz;
ALTER TABLE public.advisor_books_state ADD COLUMN IF NOT EXISTS pass_done_at timestamptz;
ALTER TABLE public.advisor_books_state ADD COLUMN IF NOT EXISTS last_run_at timestamptz;
ALTER TABLE public.advisor_books_state ADD COLUMN IF NOT EXISTS last_result jsonb not null default '{}'::jsonb check (pg_column_size(last_result) < 8192);
alter table public.advisor_books_state enable row level security;
insert into public.advisor_books_state (id) values (1) on conflict (id) do nothing;

-- 運営が選んで足す本（MCP の ops_books の add・2026-11-17）。書名か ISBN の一覧をここに入れ、毎晩の処理（api/_advisorBooks.js の
--   queueStep）が楽天の書誌で確かめてから advisor_books に足す（curated=true）。見つからない本は notfound。
alter table public.advisor_books add column if not exists curated boolean not null default false;

create table if not exists public.advisor_books_queue (
  id           bigserial primary key,
  isbn         text check (isbn is null or isbn ~ '^97[89][0-9]{10}$'),
  title        text not null default '' check (char_length(title) <= 300),
  author       text not null default '' check (char_length(author) <= 200),
  note         text not null default '' check (char_length(note) <= 60),
  status       text not null default 'queued' check (status in ('queued', 'done', 'notfound', 'failed')),
  attempts     integer not null default 0,
  result_isbn  text,
  created_at   timestamptz not null default now(),
  processed_at timestamptz,
  -- 同じ本を二重に入れない（ISBN、無ければ書名＋著者・MCP は on conflict (dedupe_key) do nothing で入れる）
  dedupe_key   text generated always as (coalesce(isbn, '') || '|' || lower(title) || '|' || lower(author)) stored,
  check (isbn is not null or char_length(title) >= 1)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS id bigserial;
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS isbn text check (isbn is null or isbn ~ '^97[89][0-9]{10}$');
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS title text not null default '' check (char_length(title) <= 300);
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS author text not null default '' check (char_length(author) <= 200);
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS note text not null default '' check (char_length(note) <= 60);
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS status text not null default 'queued' check (status in ('queued', 'done', 'notfound', 'failed'));
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS attempts integer not null default 0;
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS result_isbn text;
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS processed_at timestamptz;
ALTER TABLE public.advisor_books_queue ADD COLUMN IF NOT EXISTS dedupe_key text generated always as (coalesce(isbn, '') || '|' || lower(title) || '|' || lower(author)) stored;
create unique index if not exists advisor_books_queue_key on public.advisor_books_queue (dedupe_key);
create index if not exists advisor_books_queue_status_idx on public.advisor_books_queue (status, id);
alter table public.advisor_books_queue enable row level security;

-- AI 選書の候補を引く関数 search_advisor_books は supabase_advisor_books_ext.sql にある（2026-11-17 に難しさ・推薦者を足して移した。
--   ここで前の形を作ると、新しい形と 2 つ並んで呼び分けられなくなるため）。


-- ############################################################
-- 26. supabase_advisor_books_ext.sql — AI 選書の推薦用の本の難しさと書評のデータ
-- ############################################################
-- 📚➕ AI 選書の推薦を一段上げる：外部の書評データと本の難しさ（2026-11-17 オーナー「外部のデータをうまく使い高レベルな判断が
--    できるようにしたい」「読書初心者に難しい本を進めても微妙だし。そこも調整できるようにしたい」）。
--
-- 何を:
--   1. advisor_book_ext … 書評サイト（いまは bookvinegar）が出している、本ごとの推薦の事実（推薦ポイント・推薦者の名前と肩書き・
--      その書評サイトのテーマ）と要約の文（オーナー裁定で文ごと持つ・推薦の AI の参考にだけ使う・アプリの画面には出さない）。
--      書くのはサーバー（MCP の ops_books の ext・scripts/bookvinegar-sync.mjs が送る）。
--   2. advisor_books に 難しさ difficulty（0＝まだ・1 入門・2 中級・3 上級）・前提知識 prereq・出版社の分類コード c_code（openBD の
--      Cコード）・ページ数 pages。整えるとき（api/_advisorBooks.js の summarizeStep）に AI が紹介文・書評の要約・分類コード・
--      ページ数から決める。
--   3. （2026-11-18 に supabase_advisor_books_signals.sql へ移した）search_advisor_books を作り直す … p_level（この人の読書の慣れ 1〜3・0＝見ない）で難しさの離れた本を下げ、推薦ポイントの
--      多い本を少し上げる。推薦の AI の材料として、難しさ・前提知識・推薦ポイント・推薦者（5 人まで）・書評の要約（500 字まで）も返す。
-- RLS: advisor_book_ext は有効・ポリシーなし（service_role と下の関数だけ）。
-- 先に supabase_advisor_books.sql。何度流しても壊れない（冪等）。

create table if not exists public.advisor_book_ext (
  isbn        text primary key check (isbn ~ '^97[89][0-9]{10}$'),
  source      text not null default 'bookvinegar' check (char_length(source) <= 40),
  url         text not null default '' check (char_length(url) <= 300),
  rec_points  integer check (rec_points is null or rec_points between 0 and 1000),
  endorsers   jsonb not null default '[]'::jsonb check (jsonb_typeof(endorsers) = 'array' and pg_column_size(endorsers) < 8192),
  tags        text[] not null default '{}',
  summary     text not null default '' check (char_length(summary) <= 4000),
  fetched_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS isbn text check (isbn ~ '^97[89][0-9]{10}$');
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS source text not null default 'bookvinegar' check (char_length(source) <= 40);
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS url text not null default '' check (char_length(url) <= 300);
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS rec_points integer check (rec_points is null or rec_points between 0 and 1000);
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS endorsers jsonb not null default '[]'::jsonb check (jsonb_typeof(endorsers) = 'array' and pg_column_size(endorsers) < 8192);
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS tags text[] not null default '{}';
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS summary text not null default '' check (char_length(summary) <= 4000);
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS fetched_at timestamptz not null default now();
ALTER TABLE public.advisor_book_ext ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();
alter table public.advisor_book_ext enable row level security;

alter table public.advisor_books add column if not exists difficulty smallint not null default 0;
alter table public.advisor_books add column if not exists prereq text not null default '';
alter table public.advisor_books add column if not exists c_code text not null default '';
alter table public.advisor_books add column if not exists pages integer;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'advisor_books_difficulty_chk') then
    alter table public.advisor_books add constraint advisor_books_difficulty_chk check (difficulty between 0 and 3);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'advisor_books_prereq_chk') then
    alter table public.advisor_books add constraint advisor_books_prereq_chk check (char_length(prereq) <= 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'advisor_books_c_code_chk') then
    alter table public.advisor_books add constraint advisor_books_c_code_chk check (char_length(c_code) <= 8);
  end if;
end $$;

-- AI 選書の候補を引く関数 search_advisor_books は supabase_advisor_books_signals.sql にある（2026-11-18 に売れ方と賞・年間ベストの印を
--   足して移した。ここにも置くと、後から流した方の形に戻ってしまうため）。


-- ############################################################
-- 27. supabase_advisor_books_signals.sql — AI 選書の推薦用の本の売れ方と賞・年間ベストの印（候補を引く関数もここ）
-- ############################################################
-- 📈🏆 AI 選書の推薦の理由を厚くする：売れ方の時系列と、賞・年間ベストの印（2026-11-18 オーナー「3 の 2 つを進めて」・
--    company/research/reports/ビジネス書 データ源 連携の可能性.md の案 A・B）。
--
-- 何を:
--   1. advisor_book_ranks … 楽天ブックスの売上順の一覧（分野・言葉・出版社）で、その本が何位だったかを日付つきで残す。
--      他人のランキングの写しではなく、毎日の Cron（api/_advisorBooks.js の collectStep）が見た順位の自前の記録。
--      3 年より古い記録は refresh_advisor_book_trends が消す。
--   2. advisor_books に 売れ方 trend（'' ／ 'new'＝出て 1 年以内で、いま分野の売上順 100 位以内 ／
--      'steady'＝出て 3 年以上たっても、いま分野の売上順 100 位以内）・ranked_weeks（直近 1 年に分野の 100 位以内に入った週の数）・
--      first_ranked_on（はじめて記録した日）。refresh_advisor_book_trends が決める（毎日の Cron の最後）。
--   3. advisor_book_marks … 賞・年間ベスト・選出の印（事実だけ: 出典・年・部門や順位・URL）。書くのは運営（MCP の ops_books の mark）。
--      ISBN が分からない本は「書名 / 著者」で入れ、同じ本を待ち行列（advisor_books_queue）が楽天の書誌で確かめたあと
--      link_advisor_book_marks が ISBN を付ける。主催者の選評・紹介の文章は持たない。
--   4. search_advisor_books を作り直す … 印の数（2 つまで）× 2 点を足し、売れ方と印（新しい年の順・同じ年は入れた順に 3 つまで）も返す。
--      （supabase_advisor_books_ext.sql から移した。2 か所に置くと、後から流した方の形に戻ってしまうため）
-- RLS: 表は有効・ポリシーなし（service_role と下の関数だけ）。
-- 先に supabase_advisor_books.sql と supabase_advisor_books_ext.sql。何度流しても壊れない（冪等）。

-- 1. 売上順の記録
create table if not exists public.advisor_book_ranks (
  isbn        text not null check (isbn ~ '^97[89][0-9]{10}$'),
  list        text not null check (char_length(list) between 1 and 60),
  observed_on date not null,
  rank        integer not null check (rank between 1 and 10000),
  primary key (isbn, list, observed_on)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.advisor_book_ranks ADD COLUMN IF NOT EXISTS isbn text check (isbn ~ '^97[89][0-9]{10}$');
ALTER TABLE public.advisor_book_ranks ADD COLUMN IF NOT EXISTS list text check (char_length(list) between 1 and 60);
ALTER TABLE public.advisor_book_ranks ADD COLUMN IF NOT EXISTS observed_on date;
ALTER TABLE public.advisor_book_ranks ADD COLUMN IF NOT EXISTS rank integer check (rank between 1 and 10000);
create index if not exists advisor_book_ranks_observed_idx on public.advisor_book_ranks (observed_on);
alter table public.advisor_book_ranks enable row level security;

-- 2. 売れ方
alter table public.advisor_books add column if not exists trend text not null default '';
alter table public.advisor_books add column if not exists ranked_weeks integer not null default 0;
alter table public.advisor_books add column if not exists first_ranked_on date;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'advisor_books_trend_chk') then
    alter table public.advisor_books add constraint advisor_books_trend_chk check (trend in ('', 'new', 'steady'));
  end if;
end $$;

-- 3. 賞・年間ベストの印
create table if not exists public.advisor_book_marks (
  id          bigserial primary key,
  given_isbn  text check (given_isbn is null or given_isbn ~ '^97[89][0-9]{10}$'),
  title       text not null default '' check (char_length(title) <= 300),
  author      text not null default '' check (char_length(author) <= 200),
  isbn        text check (isbn is null or isbn ~ '^97[89][0-9]{10}$'),
  kind        text not null default 'award' check (kind in ('award', 'annual', 'selection')),
  source      text not null check (char_length(source) between 1 and 60),
  year        smallint not null check (year between 1950 and 2100),
  label       text not null default '' check (char_length(label) <= 40),
  url         text not null default '' check (char_length(url) <= 300),
  created_at  timestamptz not null default now(),
  -- 待ち行列（advisor_books_queue.dedupe_key）と同じ作り方＝同じ本の行どうしで突き合わせられる
  book_key    text generated always as (coalesce(given_isbn, '') || '|' || lower(title) || '|' || lower(author)) stored,
  check (given_isbn is not null or char_length(title) >= 1)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS id bigserial;
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS given_isbn text check (given_isbn is null or given_isbn ~ '^97[89][0-9]{10}$');
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS title text not null default '' check (char_length(title) <= 300);
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS author text not null default '' check (char_length(author) <= 200);
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS isbn text check (isbn is null or isbn ~ '^97[89][0-9]{10}$');
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS kind text not null default 'award' check (kind in ('award', 'annual', 'selection'));
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS source text check (char_length(source) between 1 and 60);
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS year smallint check (year between 1950 and 2100);
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS label text not null default '' check (char_length(label) <= 40);
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS url text not null default '' check (char_length(url) <= 300);
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.advisor_book_marks ADD COLUMN IF NOT EXISTS book_key text generated always as (coalesce(given_isbn, '') || '|' || lower(title) || '|' || lower(author)) stored;
create unique index if not exists advisor_book_marks_key on public.advisor_book_marks (book_key, source, year, label);
create index if not exists advisor_book_marks_isbn_idx on public.advisor_book_marks (isbn);
alter table public.advisor_book_marks enable row level security;

-- 書名で入れた印に、待ち行列が確かめた ISBN を付ける（毎日の Cron と ops_books の process が呼ぶ）。付けた数を返す。
create or replace function public.link_advisor_book_marks()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  update public.advisor_book_marks m
     set isbn = q.result_isbn
    from public.advisor_books_queue q
   where m.isbn is null
     and q.status = 'done'
     and q.result_isbn is not null
     and q.dedupe_key = m.book_key;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.link_advisor_book_marks() from public;
grant execute on function public.link_advisor_book_marks() to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.link_advisor_book_marks() from anon;
revoke all on function public.link_advisor_book_marks() from authenticated;

-- 売れ方を決め直す（毎日の Cron の最後）。変えた本の数を返す。
--   「いま」＝直近 21 日に分野の売上順（list が genre: で始まる一覧）の 100 位以内で見た。
--   new＝出版が直近 1 年・steady＝出版の年が 3 年以上前。どちらでもなければ ''。
create or replace function public.refresh_advisor_book_trends()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  delete from public.advisor_book_ranks where observed_on < today - 1100;
  with r as (
    select isbn,
      count(distinct date_trunc('week', observed_on)) filter (where observed_on >= today - 365) as weeks,
      min(observed_on) as first_on,
      bool_or(observed_on >= today - 21) as recent
    from public.advisor_book_ranks
    where list like 'genre:%' and rank <= 100
    group by isbn
  ),
  calc as (
    select b.isbn,
      coalesce(r.weeks, 0)::integer as weeks,
      r.first_on,
      case
        when coalesce(r.recent, false) and b.pub_date ~ '^[0-9]{4}' and left(b.pub_date, 4)::integer <= extract(year from today)::integer - 3 then 'steady'
        when coalesce(r.recent, false) and b.pub_date ~ '^[0-9]{4}-[0-9]{2}' and left(b.pub_date, 7) >= to_char(today - 365, 'YYYY-MM') then 'new'
        else ''
      end as trend
    from public.advisor_books b
    left join r on r.isbn = b.isbn
  )
  update public.advisor_books b
     set trend = c.trend, ranked_weeks = c.weeks, first_ranked_on = c.first_on
    from calc c
   where c.isbn = b.isbn
     and (b.trend is distinct from c.trend or b.ranked_weeks is distinct from c.weeks or b.first_ranked_on is distinct from c.first_on);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.refresh_advisor_book_trends() from public;
grant execute on function public.refresh_advisor_book_trends() to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.refresh_advisor_book_trends() from anon;
revoke all on function public.refresh_advisor_book_trends() from authenticated;

-- 4. AI 選書の候補を引く（ログインした人・出版社の紹介文は返さない）。
--   言葉ごとに: 探す言葉に含まれる 4 点・書名 3 点・こんな悩みの人に 2 点・概要と学べること 1 点。
--   言葉が 1 つも当たらない本は出さない。当たった本は、推薦ポイント（20 まで）を 4 で割った点と、賞・年間ベストの印の数（2 つまで）× 2 点を足し、
--   p_level（1〜3）があれば難しさの差 × 3 点を引く（難しさがまだの本は引かない）。点の高い順 → 運営が選んだ本 → 売上順。
--   返す列が前の形と違うので、消してから作る。
drop function if exists public.search_advisor_books(text[], text[], integer);
drop function if exists public.search_advisor_books(text[], text[], integer, smallint);
create or replace function public.search_advisor_books(p_terms text[], p_exclude text[] default '{}', p_limit integer default 16, p_level smallint default 0)
returns table (
  isbn text, title text, subtitle text, author text, publisher text, pub_date text, cover text,
  summary text, points text[], for_whom text[], reason text, fields text[], level text, score integer,
  difficulty smallint, prereq text, rec_points integer, endorsers text[], ext_summary text,
  trend text, marks text[]
)
language sql
stable
security definer
set search_path = public
as $$
  with t as (
    select distinct replace(replace(replace(lower(btrim(x)), '\', '\\'), '%', '\%'), '_', '\_') as term
    from unnest(coalesce(p_terms, '{}')) as x
    where char_length(btrim(x)) between 2 and 20
    limit 6
  ),
  scored as (
    select b.*,
      (select coalesce(sum(
          (case when exists (select 1 from unnest(b.keywords) k where lower(k) like '%' || t.term || '%') then 4 else 0 end)
        + (case when lower(b.title || ' ' || b.subtitle) like '%' || t.term || '%' then 3 else 0 end)
        + (case when lower(array_to_string(b.for_whom, ' ')) like '%' || t.term || '%' then 2 else 0 end)
        + (case when lower(b.summary || ' ' || array_to_string(b.points, ' ')) like '%' || t.term || '%' then 1 else 0 end)
      ), 0) from t)::integer as base
    from public.advisor_books b
    where b.status = 'ready'
      and not (b.isbn = any (coalesce(p_exclude, '{}')))
  ),
  joined as (
    select s.*, e.rec_points as e_points, e.endorsers as e_endorsers, e.summary as e_summary,
      (select array_agg(m.lbl order by m.year desc, m.id asc)
         from (select mk.id, mk.year, btrim(mk.source || ' ' || mk.year || ' ' || mk.label) as lbl
                 from public.advisor_book_marks mk where mk.isbn = s.isbn
                 order by mk.year desc, mk.id asc limit 3) m) as m_labels,
      (select count(distinct (mk.source, mk.year)) from public.advisor_book_marks mk where mk.isbn = s.isbn) as m_count
    from scored s
    left join public.advisor_book_ext e on e.isbn = s.isbn
    where s.base > 0
  ),
  adjusted as (
    select j.*,
      (j.base
        + (least(coalesce(j.e_points, 0), 20) / 4)
        + (least(j.m_count, 2) * 2)
        - (case when coalesce(p_level, 0) between 1 and 3 and j.difficulty between 1 and 3
                then abs(j.difficulty - p_level) * 3 else 0 end))::integer as adj
    from joined j
  )
  select a.isbn, a.title, a.subtitle, a.author, a.publisher, a.pub_date, a.cover,
         a.summary, a.points, a.for_whom, a.reason, a.fields, a.level, a.adj as score,
         a.difficulty, a.prereq, a.e_points as rec_points,
         coalesce((select array_agg(x->>'name') from (select x from jsonb_array_elements(coalesce(a.e_endorsers, '[]'::jsonb)) as x limit 5) y), '{}') as endorsers,
         left(coalesce(a.e_summary, ''), 500) as ext_summary,
         a.trend,
         coalesce(a.m_labels, '{}') as marks
  from adjusted a
  order by a.adj desc, a.curated desc, a.sales_rank asc nulls last, a.review_count desc
  limit least(greatest(coalesce(p_limit, 16), 1), 40);
$$;

revoke all on function public.search_advisor_books(text[], text[], integer, smallint) from public;
grant execute on function public.search_advisor_books(text[], text[], integer, smallint) to authenticated, service_role;


-- ############################################################
-- 28. supabase_actions_full.sql — 行動の期限・繰り返し・ふりかえり
-- ############################################################
-- 🎯 行動タブをフル機能のタスク管理に進化させる
--
-- 既存の actions テーブルに「優先度・繰り返し・ソース引用・振り返り・完了日時」を追加。
-- クライアントは schema-error fallback を備えるので、未適用 DB でも保存は失敗しない
-- (該当列を payload から落として再試行)。
--
-- - priority      : 'high' / 'medium' / 'low'。デフォルト 'medium'。チェック制約あり
-- - recurrence    : 'weekly' / 'monthly' / NULL。NULL = 繰り返さない
-- - source_page   : 引用元のページ番号（任意）
-- - source_memo_id: 引用元のメモ ID（任意、book_memos との外部キー）
-- - reflection    : 完了後の「やってみてどうだったか」テキスト
-- - completed_at  : 完了日時。週次/月次の達成率計算に使う
-- - notify_at     : 次回通知予定（将来の PWA Push 対応用、現時点では予約のみ）

ALTER TABLE public.actions
  ADD COLUMN IF NOT EXISTS priority       text DEFAULT 'medium',
  ADD COLUMN IF NOT EXISTS recurrence     text,
  ADD COLUMN IF NOT EXISTS source_memo_id uuid,
  ADD COLUMN IF NOT EXISTS source_page    integer,
  ADD COLUMN IF NOT EXISTS reflection     text,
  ADD COLUMN IF NOT EXISTS completed_at   timestamptz,
  ADD COLUMN IF NOT EXISTS notify_at      timestamptz;

-- CHECK 制約は ALTER TABLE で重複 ADD ができないので NOT VALID で安全に追加。
-- 既存行は priority/recurrence が NULL or 'medium' なので問題なし。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'actions'
      AND constraint_name = 'actions_priority_check'
  ) THEN
    ALTER TABLE public.actions
      ADD CONSTRAINT actions_priority_check
      CHECK (priority IN ('high','medium','low'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'actions'
      AND constraint_name = 'actions_recurrence_check'
  ) THEN
    ALTER TABLE public.actions
      ADD CONSTRAINT actions_recurrence_check
      CHECK (recurrence IN ('weekly','monthly') OR recurrence IS NULL);
  END IF;
END $$;

-- 期限フィルタ・ソート用 index (未完了のみ)
CREATE INDEX IF NOT EXISTS actions_user_deadline_idx
  ON public.actions(user_id, deadline)
  WHERE done = false;

-- 優先度ソート用 index
CREATE INDEX IF NOT EXISTS actions_user_priority_idx
  ON public.actions(user_id, priority);

-- 完了率計算用 index
CREATE INDEX IF NOT EXISTS actions_completed_at_idx
  ON public.actions(user_id, completed_at DESC)
  WHERE done = true;

-- source_memo_id は book_memos に紐づくが、メモが先に消えても行動は残したい
-- ので ON DELETE SET NULL の外部キーを追加 (任意、列があるだけでも動作可)。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'actions'
      AND constraint_name = 'actions_source_memo_fkey'
  ) THEN
    BEGIN
      ALTER TABLE public.actions
        ADD CONSTRAINT actions_source_memo_fkey
        FOREIGN KEY (source_memo_id) REFERENCES public.book_memos(id) ON DELETE SET NULL;
    EXCEPTION WHEN others THEN
      -- book_memos が無い環境などでは黙ってスキップ。
      RAISE NOTICE 'actions_source_memo_fkey: skipped (%) ', SQLERRM;
    END;
  END IF;
END $$;


-- ############################################################
-- 29. supabase_actions_id_default.sql — 行動の id
-- ############################################################
-- 🩹 actions.id に gen_random_uuid() の DEFAULT が設定されていない環境で、
-- INSERT 時に「null value in column "id" of relation "actions" violates
-- not-null constraint」が発生するのを防ぐ。
--
-- 本来 actions テーブル作成時に DEFAULT を入れていたつもりが入っていない
-- 環境があるため、idempotent な ALTER で安全に補填する。
--
-- クライアント側 (useBooks.js) でも crypto.randomUUID() を使って事前に
-- UUID を生成するようにしているので、この SQL は二重防衛。

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'actions'
      AND column_name = 'id'
      AND (column_default IS NULL OR column_default NOT LIKE '%gen_random_uuid%')
  ) THEN
    ALTER TABLE public.actions ALTER COLUMN id SET DEFAULT gen_random_uuid();
    RAISE NOTICE 'actions.id default set to gen_random_uuid()';
  ELSE
    RAISE NOTICE 'actions.id already has gen_random_uuid() default';
  END IF;
END $$;


-- ############################################################
-- 30. supabase_actions_completed_at_backfill.sql — 昔の完了日を埋める
-- ############################################################
-- 行動 (actions) の completed_at バックフィル。
--
-- 背景:
--   supabase_actions_full.sql で `completed_at timestamptz` を追加する以前、
--   完了タスクは `done = true` のみでフラグ管理されていた。後から完了
--   タイムスタンプ列を追加したため、レガシー行は `done = true` /
--   `completed_at = NULL` という不整合が残っている。
--
-- 症状:
--   useAllActions の期間別統計 (今週 / 今月) は
--     `a.done && inRange(a.completedAt, periodStart, periodEnd)`
--   で count するため、completedAt が NULL の完了タスクは「いつ完了
--   したか分からない」扱いになり期間統計に含まれない → ユーザーから
--   見ると「完了済み表示なのに 0%」になる。
--
-- 修正:
--   `done = true AND completed_at IS NULL` のレガシー行に対して
--   updated_at (なければ created_at) を completed_at として埋める。
--
-- 確認:
--   SELECT count(*) FROM public.actions
--    WHERE done = true AND completed_at IS NULL;
--
-- 実行:
UPDATE public.actions
   SET completed_at = COALESCE(updated_at, created_at, now())
 WHERE done = true
   AND completed_at IS NULL;

-- 念のためクリーンアップ後の確認:
--   SELECT count(*) FROM public.actions
--    WHERE done = true AND completed_at IS NULL;
--   → 0 になっていれば成功。


-- ############################################################
-- 31. supabase_actions_scheduled.sql — 繰り返しの次回分
-- ############################################################
-- 行動 (actions) の繰り返しタスク無限生成バグ対策。
--
-- 旧挙動: 完了するたびに次回分を「即座に visible なタスクとして」生成し
--         てしまうので、ユーザーが何週間先まで先取り完了でき、母数が
--         無限に膨張して達成率が下がり続ける。
-- 新挙動: 次回分は scheduled_for (= 表示開始日時) を持って INSERT する。
--         クライアントは scheduled_for が未来の行を非表示にする。これに
--         よって「先取り完了」が物理的にできなくなる。
--
-- (a) actions テーブルに scheduled_for 列を追加
ALTER TABLE public.actions
  ADD COLUMN IF NOT EXISTS scheduled_for timestamptz;

-- 表示開始日が未来の未完了行を高速に弾くための部分インデックス
CREATE INDEX IF NOT EXISTS actions_user_scheduled_idx
  ON public.actions(user_id, scheduled_for)
  WHERE done = false;

COMMENT ON COLUMN public.actions.scheduled_for IS
  'タスクを表示開始する日時。これより前は隠す(繰り返しタスクの先取り防止)';

-- (b) 既存の暴走タスクをクリーンアップ。
-- 旧バージョンで作られた「未来の繰り返しタスク」を一掃する。
-- 削除前に確認したい場合は下の SELECT を先に実行 (DELETE はコメントアウト
-- を外して実行)。
--
-- 確認:
--   SELECT id, text, deadline, recurrence, created_at
--     FROM public.actions
--    WHERE recurrence IS NOT NULL
--      AND done = false
--      AND deadline > current_date
--    ORDER BY deadline;
--
-- 削除（2026-10-10 にコメントアウト: 今のアプリは次回分を「未来の期限＋scheduled_for」で作るので、
-- 流し直すと正しい次回分まで消してしまう。旧バージョンの暴走タスクを消したいときだけ、確認してから手で流す）:
--   DELETE FROM public.actions
--    WHERE recurrence IS NOT NULL
--      AND done = false
--      AND deadline > current_date
--      AND scheduled_for IS NULL
--      AND created_at < (current_date - interval '1 day');


-- ############################################################
-- 32. supabase_push_subscriptions.sql — 通知の登録
-- ############################################################
-- 🔔 Web Push 購読情報 + 通知設定（想起プッシュ通知）。
--
-- RLS: 本人は自分の購読を SELECT/INSERT/UPDATE/DELETE 可（自分でオン/オフできる）。
--      送信は api/push-cron.js が service_role で全件読む（RLS バイパス・追加ポリシー不要）。
-- 流儀: supabase_advisor_sessions.sql / supabase_ai_usage.sql と同じ。冪等（DROP POLICY IF EXISTS）。
--
-- ⚠️ このファイルは Supabase の SQL Editor にコピペで 1 回実行する想定。
--    Vercel デプロイでは自動実行されない（元帥の環境作業）。

-- updated_at の自動更新ヘルパー（既にあれば置換。advisor_sessions と共有）。
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id             uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  endpoint       text        NOT NULL,                  -- プッシュサービスの一意 URL
  p256dh         text        NOT NULL,                  -- subscription.keys.p256dh
  auth           text        NOT NULL,                  -- subscription.keys.auth
  -- 通知設定（思想ガード: 低頻度デフォルト）
  enabled        boolean     NOT NULL DEFAULT true,
  frequency      text        NOT NULL DEFAULT 'weekly', -- 'off' | 'weekly' | 'twice_weekly'
  preferred_hour smallint    NOT NULL DEFAULT 8,        -- 0-23, ユーザーのローカル目安
  tz_offset_min  smallint    NOT NULL DEFAULT 540,      -- 端末の -getTimezoneOffset()（JST=+540）
  last_sent_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, endpoint)                            -- 同一端末の重複登録防止 + upsert キー
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS endpoint text;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS p256dh text;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS auth text;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS frequency text NOT NULL DEFAULT 'weekly';
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS preferred_hour smallint NOT NULL DEFAULT 8;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS tz_offset_min smallint NOT NULL DEFAULT 540;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS last_sent_at timestamptz;
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.push_subscriptions ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
DO $bundle_uq$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_id_endpoint_bundle_uq ON public.push_subscriptions (user_id, endpoint); EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'push_subscriptions_user_id_endpoint_bundle_uq: 重なった行があるので一意の索引を作れませんでした（重なりを整理してから流し直してください）'; END $bundle_uq$;

CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx
  ON public.push_subscriptions (user_id);
CREATE INDEX IF NOT EXISTS push_subscriptions_enabled_idx
  ON public.push_subscriptions (enabled) WHERE enabled = true;

DROP TRIGGER IF EXISTS trg_push_subscriptions_updated_at ON public.push_subscriptions;
CREATE TRIGGER trg_push_subscriptions_updated_at
  BEFORE UPDATE ON public.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- 本人は自分の行を全操作可（クライアントから直接 upsert / オフ設定できる）。
DROP POLICY IF EXISTS "push_subs_select_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_select_own" ON public.push_subscriptions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subs_insert_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_insert_own" ON public.push_subscriptions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subs_update_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_update_own" ON public.push_subscriptions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "push_subs_delete_own" ON public.push_subscriptions;
CREATE POLICY "push_subs_delete_own" ON public.push_subscriptions
  FOR DELETE USING (auth.uid() = user_id);
-- 送信側（api/push-cron）は service_role で全行読むため追加ポリシー不要。


-- ############################################################
-- 33. supabase_push_native.sql — iPhone の通知
-- ############################################################
-- 🔔📱 想起プッシュ通知の「ネイティブ(iOS/APNs)対応」列追加。
--
-- 背景:
--   supabase_push_subscriptions.sql は Web Push(VAPID)前提で、endpoint/p256dh/auth を
--   NOT NULL で持つ。App Store 配信(Capacitor)では Web Push が WKWebView で動かないため、
--   ネイティブは APNs(Apple Push Notification service)で送る。ネイティブ端末は
--   endpoint/p256dh/auth を持たず、代わりに「APNs デバイストークン」を持つ。
--   1 テーブルで web(VAPID) と ios(APNs) を併存させるための最小拡張。
--
-- 追加/変更:
--   - platform text NOT NULL DEFAULT 'web'  … 'web'(VAPID) | 'ios'(APNs)
--   - apns_token text                       … iOS のデバイストークン（platform='ios' 行のみ）
--   - p256dh / auth を NULL 許容に           … ネイティブ行は Web Push 鍵を持たない
--   （ネイティブ行は endpoint='apns:<token>' として UNIQUE(user_id,endpoint) を満たす。
--     クライアント src/lib/nativePush.js が upsert する。）
--
-- 流儀: ADD COLUMN IF NOT EXISTS / DROP NOT NULL は冪等。RLS/ポリシーは
--       supabase_push_subscriptions.sql のまま（本人が自分の行を全操作可）で不変。
--       送信側(api/push-cron.js)は service_role で platform/apns_token も読む。
--
-- ⚠️ Supabase SQL Editor にコピペで 1 回実行する想定。先に
--    supabase_push_subscriptions.sql を適用済みであること。

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS platform text NOT NULL DEFAULT 'web';

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS apns_token text;

-- ネイティブ(APNs)行は Web Push 鍵を持たないので NULL を許容する。
ALTER TABLE public.push_subscriptions ALTER COLUMN p256dh DROP NOT NULL;
ALTER TABLE public.push_subscriptions ALTER COLUMN auth   DROP NOT NULL;

-- 配信 Cron は platform で送信経路(VAPID / APNs)を分けるため index を張る。
CREATE INDEX IF NOT EXISTS push_subscriptions_platform_idx
  ON public.push_subscriptions (platform) WHERE enabled = true;


-- ############################################################
-- 34. supabase_push_deadline.sql — 行動の期限の通知
-- ############################################################
-- 🎯🔔 行動の期限の通知（2026-09-29 オーナー裁定）— 1 日 1 回のガード列。
--
-- 背景:
--   api/push-cron.js は、思い出しの通知（多くても週に 1 回）に加えて、期限の日の朝に
--   「今日が期限の行動」を 1 回だけ知らせる（複数は 1 通にまとめる）。
--   思い出しの通知のガード（last_sent_at・6.5 日）とは別に、期限の通知を「その端末のローカルの
--   今日」もう送ったかを覚える列が要る（同じ列を使うと、期限の通知を送った日から 1 週間
--   思い出しの通知が止まってしまう。逆も同じ）。
--
-- 追加:
--   - push_subscriptions.last_deadline_sent_on date … 期限の通知を最後に送った日（端末のローカル日付・tz_offset_min）。
--     Cron は送る前に `update … set last_deadline_sent_on = 今日 where (null or < 今日)` で今日の分を取り、
--     取れたときだけ送る（Cron の多重発火・再実行でも二重に送らない）。一時的な失敗は元の値に戻す。
--
-- 未適用の DB: api/push-cron.js は列が無いことを検知して、期限の通知だけ送らない
--   （思い出しの通知はそのまま・fail-safe）。
-- RLS: 変更なし（supabase_push_subscriptions.sql のまま。本人が自分の行を全操作可・Cron は service_role）。
-- 先に supabase_push_subscriptions.sql（と iOS なら supabase_push_native.sql）を適用しておくこと。
-- 冪等: 何度実行しても安全。

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS last_deadline_sent_on date;

-- Cron が期限の行動を読むときの絞り込み（未完了・期限あり）は supabase_actions_full.sql の
-- actions_user_deadline_idx (user_id, deadline) WHERE done = false を使う。無い環境向けに同じものを冪等に張る。
CREATE INDEX IF NOT EXISTS actions_user_deadline_idx
  ON public.actions (user_id, deadline)
  WHERE done = false;


-- ############################################################
-- 35. supabase_subscriptions.sql — 契約
-- ############################################################
-- 💳 Stripe サブスクリプション状態テーブル
--
-- 用途:
-- - 全機能有料（フリーミアム無し・無料トライアル無し）の課金モデルにおける
--   entitlement 判定の真実の源。月額 ¥1,000（税込・内税）1 プランのみ。
-- - 1 ユーザー = 1 行（user_id を PRIMARY KEY にする）。Stripe Webhook が
--   service_role キーで upsert / update する。クライアントは SELECT のみ。
--
-- 設計方針:
-- - SELECT は本人のみ（auth.uid() = user_id）。自分の課金状態は読めるが、
--   他人の行は見えない。
-- - INSERT / UPDATE / DELETE のポリシーは「敢えて作らない」。
--   → 一般ユーザー（anon / authenticated ロール）は書き込み不可。
--   → Webhook は service_role キーを使うため RLS をバイパスして書ける。
--     service_role キーはサーバー専用環境変数（SUPABASE_SERVICE_ROLE_KEY）で
--     のみ使用し、絶対にクライアントへ露出しないこと。
-- - status は Stripe の subscription.status をそのまま保持
--   （active / past_due / canceled / unpaid / incomplete など）。
--   entitlement は基本 status = 'active' のみ許可（useSubscription.js 参照）。
--   past_due を猶予として許可したくなった場合はこのテーブルではなく
--   クライアント / サーバーの判定側を拡張する（列の意味は変えない）。

-- updated_at の自動更新ヘルパー（まだ無ければ作る、あれば置換）。
-- 既存の他マイグレーション（supabase_advisor_sessions.sql 等）と共用。
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public, pg_temp;

CREATE TABLE IF NOT EXISTS public.subscriptions (
  user_id                uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  stripe_customer_id     text,
  stripe_subscription_id text,
  status                 text,
  price_id               text,
  current_period_end     timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS stripe_customer_id text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS stripe_subscription_id text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS price_id text;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS current_period_end timestamptz;
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.subscriptions ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Webhook は customer / subscription id から行を引くことがあるので index を張る。
CREATE INDEX IF NOT EXISTS subscriptions_customer_idx
  ON public.subscriptions (stripe_customer_id);
CREATE INDEX IF NOT EXISTS subscriptions_subscription_idx
  ON public.subscriptions (stripe_subscription_id);

DROP TRIGGER IF EXISTS trg_subscriptions_updated_at ON public.subscriptions;
CREATE TRIGGER trg_subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;

-- SELECT: 自分の課金状態のみ閲覧可。
DROP POLICY IF EXISTS "subscriptions_select_own" ON public.subscriptions;
CREATE POLICY "subscriptions_select_own" ON public.subscriptions
  FOR SELECT USING (auth.uid() = user_id);

-- INSERT / UPDATE / DELETE: 一切ポリシーを作らない。
-- → 一般ユーザーは書き込めない（課金状態の改ざん防止）。
-- → 書き込みは Stripe Webhook (api/stripe-webhook.js) が service_role キーで
--   RLS をバイパスして行う。

-- CLAUDE.md「SQL マイグレーション」表への追記候補:
-- | `supabase_subscriptions.sql` | 💳 Stripe 課金 — `subscriptions` テーブル新規（user_id PK / status / current_period_end 等）。SELECT は本人のみ、書き込みは Webhook の service_role 経由。entitlement は status='active' で判定 |


-- ############################################################
-- 36. supabase_subscriptions_provider.sql — App Store の契約
-- ############################################################
-- 💳 subscriptions に決済プロバイダ（Stripe / RevenueCat）を識別する列を追加
--
-- 用途:
-- - App 決済（IAP / RevenueCat）と Web 決済（Stripe）を 1 テーブルで併存させる。
--   どちらの経路で得た entitlement かを記録できるようにする。
-- - entitlement 判定（useSubscription.js の isActive = status==='active'）は無改修。
--   status の語彙は両プロバイダで揃えてある（active / canceled / past_due 等）。
--
-- 設計方針:
-- - すべて idempotent（ADD COLUMN IF NOT EXISTS）。既存の subscriptions テーブル
--   （supabase_subscriptions.sql）に後付けで安全に当てられる。
-- - 既存の `stripe_*` 列は NULL 許容のまま温存する。RevenueCat 経由の行では
--   stripe_customer_id / stripe_subscription_id は NULL のまま、provider='revenuecat'
--   / rc_app_user_id / store に値が入る。Stripe 経由は従来どおり。
--
-- 追加する列:
-- - provider        : 'stripe' | 'revenuecat'（どの決済経路で得た行か）
-- - rc_app_user_id  : RevenueCat の app_user_id（= Supabase user.id を logIn で揃える前提）
-- - store           : 'app_store' | 'play_store' | 'stripe' 等（IAP のストア種別）

ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS provider       text,
  ADD COLUMN IF NOT EXISTS rc_app_user_id text,
  ADD COLUMN IF NOT EXISTS store          text;

-- RevenueCat の Webhook が app_user_id から行を引くことがあるので index を張る。
CREATE INDEX IF NOT EXISTS subscriptions_rc_app_user_idx
  ON public.subscriptions (rc_app_user_id);

-- CLAUDE.md「SQL マイグレーション」表への追記候補:
-- | `supabase_subscriptions_provider.sql` | 💳 App 決済（IAP / RevenueCat）対応 — `subscriptions` に `provider` / `rc_app_user_id` / `store` 列を idempotent 追加。Stripe（Web）と RevenueCat（IAP）を 1 テーブルで併存。`stripe_*` 列は NULL 許容のまま温存。entitlement は status='active' で無改修流用 |


-- ############################################################
-- 37. supabase_subscriptions_provider_backfill.sql — 昔の契約の種類を埋める
-- ############################################################
-- 💳 subscriptions.provider のバックフィル（冪等・1 回実行）
--
-- 背景: api/stripe-webhook.js が provider='stripe' を書き始める前に作られた
-- Stripe 行は provider が NULL のまま。revenuecat-webhook.js の「Stripe active
-- 保護ガード」はコード側で stripe_subscription_id による後方互換判定を持つが、
-- データも正しておくと将来の集計・判定が単純になる。
--
-- 依存: supabase_subscriptions.sql → supabase_subscriptions_provider.sql の後に実行。
update public.subscriptions
   set provider = 'stripe'
 where provider is null
   and stripe_subscription_id is not null;


-- ############################################################
-- 38. supabase_subscriptions_canceled_at.sql — 解約した日
-- ############################################################
-- 💳 解約時刻の記録 — チャーン率（月次解約÷月初active）の正確な算出に必須。
-- これまで status='canceled' への遷移時刻が残らず、「いつ解約したか」を後から
-- 復元できなかった（current_period_end は満了予定であって解約操作の時刻ではない）。
-- 書くのは api/stripe-webhook.js / api/revenuecat-webhook.js（service_role）のみ。
-- 未適用でも両 webhook は schema-error fallback で canceled_at 抜きで保存する。冪等。

alter table public.subscriptions
  add column if not exists canceled_at timestamptz;

comment on column public.subscriptions.canceled_at is
  'status が canceled に遷移した時刻（webhook が记録）。チャーン率の月次集計用';


-- ############################################################
-- 39. supabase_stripe_events.sql — Web の決済の二重処理を防ぐ
-- ############################################################
-- 💳 Stripe Webhook の冪等化（M1 是正）。
-- Stripe は at-least-once 配信＝同じイベントが複数回／順序前後で届く。冪等性が
-- 無いと、古い invoice.payment_failed が後から再配信されて課金 active を past_due
-- に倒す等の事故が起きうる。処理済み event.id を記録し、二度目以降はスキップする。
--
-- 書き込みは Webhook（service_role）のみ。RLS 有効＋ポリシー無し＝クライアント
-- からは一切不可。未適用でも api/stripe-webhook.js は fail-open で従来どおり処理
-- するので壊れない。Supabase SQL Editor にコピペで実行（冪等）。

create table if not exists public.stripe_events (
  event_id   text primary key,
  type       text,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.stripe_events ADD COLUMN IF NOT EXISTS event_id text;
ALTER TABLE public.stripe_events ADD COLUMN IF NOT EXISTS type text;
ALTER TABLE public.stripe_events ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

alter table public.stripe_events enable row level security;
-- ポリシー無し＝ authenticated/anon は不可。service_role のみ（RLS バイパス）が書く。

-- 任意: 90 日より古い記録は不要（容量管理）。定期実行する場合のサンプル。
-- delete from public.stripe_events where created_at < now() - interval '90 days';


-- ############################################################
-- 40. supabase_revenuecat_events.sql — App Store の決済の二重処理を防ぐ
-- ############################################################
-- 💳 RevenueCat Webhook の冪等化（stripe_events と同一パターン）。
-- RevenueCat も at-least-once 配信＝同じイベントが複数回届きうる。TRANSFER
-- イベントは処理自体が「旧アカウントを canceled に書き換えてから、その行を
-- 読んで新アカウントへ引き継ぐ」構造のため、再送されると 1 回目の書き込み結果
-- を 2 回目が読んでしまい、引き継ぎ判定が狂う（有効な購読者が誤って canceled
-- になりうる）。処理済み event.id を記録し、二度目以降はスキップする。
--
-- 書き込みは Webhook（service_role）のみ。RLS 有効＋ポリシー無し＝クライアント
-- からは一切不可。未適用でも api/revenuecat-webhook.js は fail-open で従来どおり
-- 処理するので壊れない（ただし TRANSFER の再送耐性は未適用の間は無い）。
-- Supabase SQL Editor にコピペで実行（冪等）。

create table if not exists public.revenuecat_events (
  event_id   text primary key,
  type       text,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.revenuecat_events ADD COLUMN IF NOT EXISTS event_id text;
ALTER TABLE public.revenuecat_events ADD COLUMN IF NOT EXISTS type text;
ALTER TABLE public.revenuecat_events ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

alter table public.revenuecat_events enable row level security;
-- ポリシー無し＝ authenticated/anon は不可。service_role のみ（RLS バイパス）が書く。

-- 任意: 90 日より古い記録は不要（容量管理）。定期実行する場合のサンプル。
-- delete from public.revenuecat_events where created_at < now() - interval '90 days';


-- ############################################################
-- 41. supabase_subscription_events.sql — 契約の履歴（7 日間無料 → 有料）
-- ############################################################
-- 💳📜 契約の履歴（subscription_events）— 追記だけの記録（2026-10-02・ローンチの 4 つの数字）。
--
-- なぜ要るか:
--   subscriptions は 1 人 1 行。7 日間無料 → 有料に進むと、同じ行の period_type が
--   'trial' → 'normal' に上書きされ、「無料期間を始めた人」「有料に進んだ人」が
--   あとから分からない（7 日間無料 → 有料の割合が数えられない）。
--   revenuecat_events / stripe_events は二重処理を防ぐための表で、イベント ID と
--   種類しか持たない（誰の・どの期間かが無い）ので、別に追記だけの表を作る。
--
-- 書き手: api/revenuecat-webhook.js / api/stripe-webhook.js（service_role・api/_subscriptionEvents.js）。
--   契約のイベントを受けるたびに 1 行足す。同じイベントの再送は (provider, source_event_id) で 1 行。
--   表が無い（この SQL が未適用）ときは、Webhook は警告を出すだけで今までどおり動く。
-- 読み手: admin_launch_kpis()（supabase_admin_launch_kpis.sql）。
--
-- 中身は契約の種類と日時だけ（メール・金額・レシートは入れない）。
-- RLS 有効＋ポリシー無し＝クライアントからは読めない・書けない（service_role と
-- SECURITY DEFINER の集計関数だけ）。
-- 冪等（IF NOT EXISTS・既存の行があれば初回の写しは足さない）。Supabase の SQL Editor にコピペで実行。
--
-- ⚠️ 過去の分は戻らない: この SQL を流す前に終わった「無料期間 → 有料」は記録に無い。
--    下の「初回の写し」で、いま無料期間中の人だけは「無料期間を始めた」として残す。

create table if not exists public.subscription_events (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users(id) on delete cascade,
  provider            text not null check (provider in ('revenuecat', 'stripe', 'backfill')),
  source_event_id     text,                 -- RevenueCat の event.id / Stripe の event.id（写しは null）
  event_type          text,                 -- INITIAL_PURCHASE / RENEWAL / customer.subscription.updated / snapshot など
  status              text,                 -- その時点で subscriptions に書いた status（active / canceled / past_due / trialing）
  period_type         text check (period_type is null or period_type in ('trial', 'intro', 'normal')),
  product_id          text,
  store               text,
  environment         text,                 -- 'production' / 'sandbox'
  is_trial_conversion boolean,              -- RevenueCat の RENEWAL が無料期間からの切り替わりに付ける印
  event_at            timestamptz not null default now(),  -- 出来事の時刻（RevenueCat event_timestamp_ms / Stripe event.created）
  created_at          timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS provider text check (provider in ('revenuecat', 'stripe', 'backfill'));
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS source_event_id text;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS event_type text;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS period_type text check (period_type is null or period_type in ('trial', 'intro', 'normal'));
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS product_id text;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS store text;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS environment text;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS is_trial_conversion boolean;
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS event_at timestamptz not null default now();
ALTER TABLE public.subscription_events ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

create unique index if not exists subscription_events_source_uidx
  on public.subscription_events (provider, source_event_id)
  where source_event_id is not null;
create index if not exists subscription_events_user_idx
  on public.subscription_events (user_id, event_at);
create index if not exists subscription_events_period_idx
  on public.subscription_events (period_type, event_at);

alter table public.subscription_events enable row level security;
-- ポリシー無し＝ authenticated / anon は不可。service_role（RLS バイパス）だけが書く。

-- ── 初回の写し（この SQL を流した時点の subscriptions を 1 人 1 行で残す） ──────────
-- いま無料期間中の人（period_type が trial。'intro' は有料の初回価格＝創業メンバー価格で無料期間ではない）は、行を作った時刻（≒無料期間を始めた時刻）を
-- event_at にして「無料期間を始めた」記録になる。これからの RENEWAL で有料に進んだかが分かる。
-- 有料（normal / null）の人は「前に無料期間があったか」が分からないので、7 日間無料 → 有料の分母には入らない。
-- period_type / store 列が無い DB（未適用の SQL がある）でも動くように、列の有無を見て組み立てる。
do $$
declare
  has_period boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'period_type');
  has_store boolean := exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'store');
begin
  if to_regclass('public.subscriptions') is null then
    return;
  end if;
  execute format($q$
    insert into public.subscription_events
      (user_id, provider, source_event_id, event_type, status, period_type, product_id, store, environment, event_at)
    select s.user_id, 'backfill', null, 'snapshot', s.status,
           %s,
           s.price_id,
           %s,
           'production',
           coalesce(s.created_at, now())
    from public.subscriptions s
    where not exists (
      select 1 from public.subscription_events e
      where e.user_id = s.user_id and e.provider = 'backfill'
    )
  $q$,
    case when has_period
      then $p$case when lower(s.period_type) in ('trial', 'intro', 'normal') then lower(s.period_type) else null end$p$
      else 'null' end,
    case when has_store then 's.store' else 'null' end
  );
end $$;

-- 確認:
--   select provider, period_type, status, count(*) from public.subscription_events group by 1, 2, 3 order by 1, 2, 3;


-- ############################################################
-- 42. supabase_ai_usage.sql — AI の利用回数
-- ############################################################
-- 🤖 AI 利用量メータリング（KGI 原価ガード）
--
-- 用途:
-- - Claude API のコストを「月次の累積上限」で守るためのカウンタテーブル。
--   現状 api/claude.js はメモリ内 10 回/分のレート制限しか無く、月次の累積
--   上限が無いため、1 ユーザーがマイ読書脳等を連打すると Claude API コストが
--   青天井になる。経理算定の AI 原価ガードレールは ≤45 円/人・月（黒字化の
--   前提）、ハード床は 234 円/人・月。
-- - このテーブルは「暴走（連打）を止めるランナウェイガード」の真実の源。
--   通常利用を妨げない寛容な月次上限（api/claude.js の AI_MONTHLY_CALL_LIMIT）の
--   判定に使う。ローンチ後に実データで上限を調整する前提。
--
-- 設計方針:
-- - 1 ユーザー × 1 月 = 1 行（PK は (user_id, period_month)）。period_month は
--   'YYYY-MM'（UTC 基準の当月文字列）。月をまたぐと別行になり、自動でリセット
--   される（過去の行は監査用に残す）。
-- - SELECT は本人のみ（auth.uid() = user_id）。自分の利用量は読めるが他人の
--   行は見えない。
-- - INSERT / UPDATE / DELETE のポリシーは「敢えて作らない」。
--   → 一般ユーザー（anon / authenticated ロール）は書き込み不可。
--     カウンタをクライアントから改ざんできない（サーバー権威）。
--   → 書き込みは api/claude.js が service_role キーで RLS をバイパスして行う。
--     service_role キーはサーバー専用環境変数（SUPABASE_SERVICE_ROLE_KEY）で
--     のみ使用し、絶対にクライアントへ露出しないこと。
-- - 堅牢性最優先: api/claude.js 側は fail-open（usage 取得/加算がエラー or
--   このテーブル未適用なら、ブロックせず通す）。このテーブルが無くても AI は
--   止まらない（schema-fallback）。
--
-- idempotent: 何度実行しても安全。

CREATE TABLE IF NOT EXISTS public.ai_usage (
  user_id      uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period_month text        NOT NULL,                 -- 'YYYY-MM'（UTC 当月）
  calls        integer     NOT NULL DEFAULT 0,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, period_month)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS period_month text;
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS calls integer NOT NULL DEFAULT 0;
ALTER TABLE public.ai_usage ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 当月分の絞り込みを速くする（period_month 単位の集計・掃除に使う）。
CREATE INDEX IF NOT EXISTS ai_usage_period_idx
  ON public.ai_usage (period_month);

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

-- SELECT: 自分の利用量のみ閲覧可。
DROP POLICY IF EXISTS "ai_usage_select_own" ON public.ai_usage;
CREATE POLICY "ai_usage_select_own" ON public.ai_usage
  FOR SELECT USING (auth.uid() = user_id);

-- INSERT / UPDATE / DELETE: 一切ポリシーを作らない。
-- → 一般ユーザーは書き込めない（利用量カウンタの改ざん防止）。
-- → 書き込みは api/claude.js が service_role キーで RLS をバイパスして行う。

-- 原子的なインクリメント用 RPC（service_role が呼ぶ）。
-- upsert を 1 文で原子的に行い、同時実行でもカウントが取りこぼされない。
-- SECURITY DEFINER で RLS をバイパスするが、関数の実行権限は service_role のみ
-- に絞る（下の REVOKE / GRANT）。クライアント（anon / authenticated）からは
-- 呼べないので、SELECT ポリシーと合わせて「読めるが書けない」を担保する。
CREATE OR REPLACE FUNCTION public.increment_ai_usage(
  p_user_id uuid,
  p_period_month text
)
RETURNS integer
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.ai_usage (user_id, period_month, calls, updated_at)
  VALUES (p_user_id, p_period_month, 1, now())
  ON CONFLICT (user_id, period_month)
  DO UPDATE SET calls = public.ai_usage.calls + 1,
                updated_at = now()
  RETURNING calls;
$$;

-- 実行権限を絞る: 一般ロールからは呼べないようにする。
REVOKE ALL ON FUNCTION public.increment_ai_usage(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.increment_ai_usage(uuid, text) FROM anon;
REVOKE ALL ON FUNCTION public.increment_ai_usage(uuid, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.increment_ai_usage(uuid, text) TO service_role;

-- CLAUDE.md「SQL マイグレーション」表への追記候補:
-- | `supabase_ai_usage.sql` | 🤖 AI 利用量メータリング（KGI 原価ガード）— `ai_usage(user_id, period_month 'YYYY-MM', calls)` 新規 + 原子的 increment RPC。SELECT は本人のみ、書き込みは api/claude.js の service_role 経由（増分は `increment_ai_usage` RPC）。月次の累積上限（`AI_MONTHLY_CALL_LIMIT`、既定 120）超過で 429。fail-open / schema-fallback（未適用でも AI は止まらない） |


-- ############################################################
-- 43. supabase_ai_usage_atomic.sql — AI の上限を同時に超えない
-- ############################################################
-- 🧮 AI 月次利用上限の「原子的な予約（check-and-increment）」RPC。
--
-- 背景（M 是正）:
--   api/claude.js は従来 checkMonthlyUsage(読み) → 上限判定 → 後で
--   incrementMonthlyUsage(加算) の 2 段構えだった。並行リクエストが同じ
--   pre-increment 値を読んで全て通過し、実効上限を超過しうる TOCTOU があった
--   （per-minute レート制限が overrun を抑えるため実害は小さいが、原価ガードとしては緩い）。
--
-- 本 RPC は「上限未満のときだけ +1 して新カウントを返す」を単一 UPDATE で原子的に行う。
--   - 上限に達していれば加算せず -1 を返す（= 拒否。カウントは水増ししない）。
--   - 初回（行なし）は INSERT で calls=1 を作り 1 を返す。
--   同一 (user, month) 行は行ロックで直列化されるため、並行でも超過しない。
--
-- 流儀: supabase_ai_usage.sql（ai_usage テーブル + increment_ai_usage）に乗る。
--   先に supabase_ai_usage.sql を適用済みであること。SECURITY DEFINER・service_role のみ
--   （api/claude.js がサーバーから呼ぶ）。未適用なら claude.js は fail-open で
--   従来の check+increment に委譲するため、無くても AI は止まらない。冪等。
--
-- ⚠️ Supabase SQL Editor にコピペで 1 回実行する想定。

create or replace function public.reserve_ai_usage(
  p_user_id uuid,
  p_period_month text,
  p_limit int
)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_calls int;
begin
  -- 上限未満のときだけ +1。conflict の DO UPDATE に WHERE を付けることで、
  -- 既に上限到達の行は更新されず（RETURNING が行を返さない）→ v_calls = null。
  insert into public.ai_usage (user_id, period_month, calls)
    values (p_user_id, p_period_month, 1)
  on conflict (user_id, period_month) do update
    set calls = public.ai_usage.calls + 1
    where public.ai_usage.calls < p_limit
  returning calls into v_calls;

  if v_calls is null then
    return -1; -- 上限到達（加算せず拒否）
  end if;
  return v_calls;
end;
$$;

revoke all on function public.reserve_ai_usage(uuid, text, int) from public, anon, authenticated;


-- ############################################################
-- 44. supabase_ai_usage_release.sql — 答えられなかった回を返す
-- ############################################################
-- 🧾 AI 月次利用量の払い戻し RPC + reserve の GRANT 補修（冪等）
--
-- 背景 2 点:
--   1) supabase_ai_usage_atomic.sql の reserve_ai_usage は upstream (Anthropic)
--      呼び出し【前】に calls を +1 する。upstream が 4xx/5xx で失敗した場合
--      （課金されないコールが多い）に払い戻しが無く、障害時間帯の再試行だけで
--      月次上限 (既定 120) が消費される非対称があった。release_ai_usage で
--      原子的に -1 して対称にする（api/claude.js が失敗経路で呼ぶ）。
--   2) 同ファイルは reserve_ai_usage を REVOKE ALL FROM public しているが、
--      増分側 increment_ai_usage と違い service_role への GRANT が無い。
--      Postgres では REVOKE FROM public で service_role が PUBLIC 経由で
--      継承していた EXECUTE も剥がれるため、環境によっては reserve が
--      permission denied → fail-open に落ち、せっかくの原子的ガードが
--      静かに無効化される。ここで明示 GRANT して補修する。
--
-- 適用順: supabase_ai_usage.sql → supabase_ai_usage_atomic.sql → 本ファイル。
-- 未適用でも api/claude.js は fail-open（従来挙動のまま）で壊れない。

-- ① reserve_ai_usage の GRANT 補修（既に付与済みでも冪等）
grant execute on function public.reserve_ai_usage(uuid, text, int) to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.reserve_ai_usage(uuid, text, int) from anon;
revoke all on function public.reserve_ai_usage(uuid, text, int) from authenticated;

-- ② 払い戻し RPC: 該当行の calls を 0 未満にならない範囲で -1 する。
--    行が無い場合は何もしない（reserve 前に失敗した経路から呼ばれても安全）。
create or replace function public.release_ai_usage(
  p_user_id uuid,
  p_period_month text
) returns void
language sql
security definer
set search_path = public
as $$
  update public.ai_usage
     set calls = greatest(calls - 1, 0)
   where user_id = p_user_id
     and period_month = p_period_month;
$$;

revoke all on function public.release_ai_usage(uuid, text) from public;
revoke all on function public.release_ai_usage(uuid, text) from anon;
revoke all on function public.release_ai_usage(uuid, text) from authenticated;
grant execute on function public.release_ai_usage(uuid, text) to service_role;


-- ############################################################
-- 45. supabase_ai_rate_limit.sql — AI の連打を止める
-- ############################################################
-- 🚦 AI 中継の「インスタンス横断」レート制限（H3 是正）。
-- 旧実装は api/claude.js の in-memory Map で、Vercel の各 lambda インスタンス
-- ごとにカウントが独立＝実効上限が「10/分 × インスタンス数」に膨らみ、
-- コールドスタートでリセットもされた。共有の DB カウンタに置き換えて、
-- ユーザー単位の固定ウィンドウ上限を全インスタンスで一貫させる。
--
-- 書き込みは service_role の SECURITY DEFINER RPC 経由のみ（RLS バイパス）。
-- 未適用でも api 側は in-memory にフォールバックするので壊れない（fail-open）。
-- Supabase SQL Editor にコピペで実行（冪等）。

create table if not exists public.ai_rate_limits (
  user_id      uuid not null,
  window_start timestamptz not null,
  calls        integer not null default 0,
  primary key (user_id, window_start)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ai_rate_limits ADD COLUMN IF NOT EXISTS user_id uuid;
ALTER TABLE public.ai_rate_limits ADD COLUMN IF NOT EXISTS window_start timestamptz;
ALTER TABLE public.ai_rate_limits ADD COLUMN IF NOT EXISTS calls integer not null default 0;

alter table public.ai_rate_limits enable row level security;
-- クライアントからの直接アクセスは一切不可（RPC/service_role のみ）。ポリシー無し
-- ＝ authenticated/anon は SELECT も INSERT もできない（RLS 既定で全拒否）。

-- 固定ウィンドウのアトミック increment。返り値 = 「今回のコールが上限内か」。
-- 上限超過後も increment し続けるが、ウィンドウが変われば別行で自動リセット。
-- 古い行はその場でユーザー単位に掃除（PK で安価）。
create or replace function public.check_ai_rate_limit(
  p_user uuid,
  p_max integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  w_start timestamptz;
  c integer;
begin
  if p_user is null or p_max is null or p_window_seconds is null or p_window_seconds <= 0 then
    return true; -- 引数不正は通す（fail-open）
  end if;
  w_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.ai_rate_limits (user_id, window_start, calls)
    values (p_user, w_start, 1)
    on conflict (user_id, window_start)
    do update set calls = public.ai_rate_limits.calls + 1
    returning calls into c;
  -- 古いウィンドウ行を掃除（このユーザー分のみ・10 分より前）。
  delete from public.ai_rate_limits
    where user_id = p_user and window_start < now() - interval '10 minutes';
  return c <= p_max;
end;
$$;

revoke all on function public.check_ai_rate_limit(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.check_ai_rate_limit(uuid, integer, integer) to service_role;


-- ############################################################
-- 46. supabase_ai_cost.sql — AI の原価をトークンで数える
-- ############################################################
-- 💴 AI の原価を「円」で数えて、1 人・1 か月の上限を守る（2026-09-27）
--
-- 目的: 有料会員 1 人から、App Store の手数料と消費税を引いたあとに毎月 ¥1,000 が
--       手元に残るようにする。月額 ¥1,480 → 税抜 ¥1,345 → Apple の手数料
--       （日本・小規模事業者プログラム 10%＋App 内課金の決済 5%＝15%）を引いて約 ¥1,144。
--       ここから ¥900 を残すと、AI に使えるのは 1 人・月 約 ¥243 まで（2026-09-27 に ¥1,000 → ¥900）。
--       api/claude.js が実際に使ったトークン数から円の原価を出し、この行に積む。
--
-- 仕組み:
--   - ai_usage に cost_mjpy（その月に使った AI の原価。単位は 1/1000 円）を足す。
--   - reserve_ai_cost: AI を呼ぶ前に「この 1 回の最大の原価」を予約する。予約後の合計が
--     上限を超えるなら予約せず -1 を返す（＝呼ばない）。1 文の UPDATE なので、同時に
--     何本来ても上限を超えない。
--   - adjust_ai_cost: 呼んだあとに「実際の原価 − 予約した額」を足し戻す（ほとんどは減る）。
--     失敗して AI が答えなかったときは、予約した額をまるごと戻す。
--
-- 先に supabase_ai_usage.sql を適用しておくこと（ai_usage 表が要る）。
-- 未適用の DB では api/claude.js は回数の上限（AI_MONTHLY_CALL_LIMIT）だけで守る。
-- 冪等: 何度実行しても安全。

alter table public.ai_usage
  add column if not exists cost_mjpy bigint not null default 0;

create or replace function public.reserve_ai_cost(
  p_user_id uuid,
  p_period_month text,
  p_amount bigint,
  p_budget bigint
)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total bigint;
begin
  insert into public.ai_usage (user_id, period_month, calls, cost_mjpy, updated_at)
  values (p_user_id, p_period_month, 0, 0, now())
  on conflict (user_id, period_month) do nothing;

  update public.ai_usage
     set cost_mjpy = cost_mjpy + greatest(p_amount, 0),
         updated_at = now()
   where user_id = p_user_id
     and period_month = p_period_month
     and cost_mjpy + greatest(p_amount, 0) <= p_budget
  returning cost_mjpy into v_total;

  if v_total is null then
    return -1; -- 上限を超えるので予約しない
  end if;
  return v_total;
end;
$$;

create or replace function public.adjust_ai_cost(
  p_user_id uuid,
  p_period_month text,
  p_delta bigint
)
returns bigint
language sql
security definer
set search_path = public
as $$
  update public.ai_usage
     set cost_mjpy = greatest(cost_mjpy + p_delta, 0),
         updated_at = now()
   where user_id = p_user_id
     and period_month = p_period_month
  returning cost_mjpy;
$$;

revoke all on function public.reserve_ai_cost(uuid, text, bigint, bigint) from public;
revoke all on function public.reserve_ai_cost(uuid, text, bigint, bigint) from anon;
revoke all on function public.reserve_ai_cost(uuid, text, bigint, bigint) from authenticated;
grant execute on function public.reserve_ai_cost(uuid, text, bigint, bigint) to service_role;

revoke all on function public.adjust_ai_cost(uuid, text, bigint) from public;
revoke all on function public.adjust_ai_cost(uuid, text, bigint) from anon;
revoke all on function public.adjust_ai_cost(uuid, text, bigint) from authenticated;
grant execute on function public.adjust_ai_cost(uuid, text, bigint) to service_role;

-- 確認用（管理者が SQL Editor で）: 今月、上限に近い人
-- select user_id, calls, round(cost_mjpy / 1000.0, 1) as cost_jpy
--   from ai_usage where period_month = to_char(now() at time zone 'utc', 'YYYY-MM')
--   order by cost_mjpy desc limit 20;


-- ############################################################
-- 47. supabase_ai_token_credits.sql — トークンの買い足し
-- ############################################################
-- 🪙➕ 追加トークン（買い足し）— 2026-09-27 オーナー裁定
--
-- 目的: プランの人（有料・7 日間無料）が、その月のトークンを使い切ったときに、App Store の
--       消耗型（consumable）の App 内課金でトークンを買い足せるようにする。
--       商品: orime_tokens_300（300 トークン・¥300）/ orime_tokens_1000（1,000 トークン・¥800）。
--
-- 決まり:
--   - 使う順は「その月（無料期間はその期間）のトークン → 追加分」。追加分は買った順（古いものから・FIFO）。
--   - 2026-10-11 オーナー裁定: 追加分に期限は無い（App Store 審査ガイドライン 3.1.1「App 内課金で買った
--     クレジットは期限切れにしてはいけない」）。expires_at は null（列は前の版との互換のために残す）。
--     前の版（購入から 180 日）で入った行も、この SQL を流すと期限が null になる（過ぎていた分も使える）。
--     資金決済法の扱いは docs/iap-setup-runbook.md の「追加トークンと資金決済法」。
--   - 追加分はプランをやめても相談に使える（無料プランは相談だけ）。
--
-- 仕組み:
--   - ai_token_lots: 買ったまとまり（ロット）ごとに 1 行。transaction_id UNIQUE で二重に足さない。
--     本人は SELECT だけできる（残りと期限の表示）。書くのは service_role（webhook・api/claude.js）だけ。
--   - ai_usage.lot_tokens: その期間（行）で、もう追加分から払ったトークン。
--   - credit_token_lot: webhook（api/revenuecat-webhook.js）が購入を記録する（同じ取引は 0 を返す）。
--   - consume_token_lots: 残りのあるロットから買った順（古いもの）に差し引き、差し引けた量を返す（負にしない）。
--   - settle_token_overflow: 精算のあとに api/claude.js が呼ぶ。その期間に使ったトークン（切り上げ）が
--     その月の分を超えた分のうち、まだ払っていない分を追加分から差し引く（行をロックして 1 回ずつ）。
--     足りない分（「最後の 1 回」のはみ出し）は、あとで買った分から取らない（払ったことにして進める）。
--
-- 先に supabase_ai_usage.sql と supabase_ai_cost.sql を適用しておくこと（ai_usage・cost_mjpy が要る）。
-- 未適用の DB では、api/claude.js は追加分が無いものとして今までどおり動く（fail-safe）。
-- 冪等: 何度実行しても安全。

create table if not exists public.ai_token_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tokens_total integer not null check (tokens_total > 0),
  tokens_left integer not null check (tokens_left >= 0),
  source text not null default 'iap' check (source in ('iap')),
  transaction_id text not null unique,
  product_id text not null,
  environment text not null default 'production' check (environment in ('production', 'sandbox')),
  purchased_at timestamptz not null default now(),
  expires_at timestamptz, -- 2026-10-11 から使わない（いつも null＝期限なし）
  created_at timestamptz not null default now(),
  constraint ai_token_lots_left_le_total check (tokens_left <= tokens_total)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS tokens_total integer check (tokens_total > 0);
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS tokens_left integer check (tokens_left >= 0);
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS source text not null default 'iap' check (source in ('iap'));
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS transaction_id text;
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS product_id text;
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS environment text not null default 'production' check (environment in ('production', 'sandbox'));
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS purchased_at timestamptz not null default now();
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE public.ai_token_lots ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

-- 🗓 2026-10-11: 期限をなくす（前の版を流した DB を直す・何度流しても同じ）。
alter table public.ai_token_lots alter column expires_at drop not null;
alter table public.ai_token_lots drop constraint if exists ai_token_lots_expiry_le_180d;
update public.ai_token_lots set expires_at = null where expires_at is not null;

drop index if exists public.ai_token_lots_user_active_idx;
create index if not exists ai_token_lots_user_open_idx
  on public.ai_token_lots (user_id, purchased_at)
  where tokens_left > 0;

alter table public.ai_token_lots enable row level security;

drop policy if exists "ai_token_lots_select_own" on public.ai_token_lots;
create policy "ai_token_lots_select_own" on public.ai_token_lots
  for select to authenticated
  using (auth.uid() = user_id);
-- INSERT / UPDATE / DELETE のポリシーは作らない（service_role だけが書く）。

alter table public.ai_usage
  add column if not exists lot_tokens integer not null default 0;

-- 購入を記録する（webhook）。戻り値: 足したトークン（同じ取引なら 0）。
create or replace function public.credit_token_lot(
  p_user_id uuid,
  p_transaction_id text,
  p_product_id text,
  p_tokens integer,
  p_purchased_at timestamptz,
  p_environment text default 'production'
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_at timestamptz := coalesce(p_purchased_at, now());
  v_id uuid;
begin
  if p_tokens is null or p_tokens <= 0 or p_transaction_id is null or p_transaction_id = '' then
    return 0;
  end if;
  -- 期限なし（expires_at は null・2026-10-11）
  insert into public.ai_token_lots (user_id, tokens_total, tokens_left, source, transaction_id, product_id, environment, purchased_at, expires_at)
  values (p_user_id, p_tokens, p_tokens, 'iap', p_transaction_id, p_product_id,
          case when p_environment = 'sandbox' then 'sandbox' else 'production' end,
          v_at, null)
  on conflict (transaction_id) do nothing
  returning id into v_id;
  if v_id is null then
    return 0; -- 同じ取引はもう足してある
  end if;
  return p_tokens;
end;
$$;

-- 残りのあるロットから、買った順（古いもの）に差し引く（期限なし・2026-10-11）。戻り値: 差し引けた量（0 以上・p_tokens 以下）。
create or replace function public.consume_token_lots(
  p_user_id uuid,
  p_tokens integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_need integer := greatest(coalesce(p_tokens, 0), 0);
  v_taken integer := 0;
  v_take integer;
  r record;
begin
  if v_need = 0 then
    return 0;
  end if;
  for r in
    select id, tokens_left
      from public.ai_token_lots
     where user_id = p_user_id
       and tokens_left > 0
     order by purchased_at, id
     for update
  loop
    exit when v_need <= 0;
    v_take := least(r.tokens_left, v_need);
    update public.ai_token_lots set tokens_left = tokens_left - v_take where id = r.id;
    v_need := v_need - v_take;
    v_taken := v_taken + v_take;
  end loop;
  return v_taken;
end;
$$;

-- 精算のあと（api/claude.js）。その期間に使ったトークン（切り上げ）がその月の分を超えた分のうち、
-- まだ払っていない分を追加分から差し引く。戻り値: 今回差し引けた量。
create or replace function public.settle_token_overflow(
  p_user_id uuid,
  p_period_month text,
  p_allowance_tokens integer,
  p_token_mjpy integer
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cost bigint;
  v_charged integer;
  v_used integer;
  v_need integer;
  v_taken integer;
begin
  if p_token_mjpy is null or p_token_mjpy <= 0 then
    return 0;
  end if;
  select cost_mjpy, lot_tokens into v_cost, v_charged
    from public.ai_usage
   where user_id = p_user_id and period_month = p_period_month
   for update;
  if not found then
    return 0;
  end if;
  v_used := ceil(v_cost::numeric / p_token_mjpy)::integer;
  v_need := greatest(v_used - greatest(coalesce(p_allowance_tokens, 0), 0), 0) - coalesce(v_charged, 0);
  if v_need <= 0 then
    return 0;
  end if;
  v_taken := public.consume_token_lots(p_user_id, v_need);
  -- 足りなかった分（最後の 1 回のはみ出し）も「払った」ことにする＝あとで買った分から取らない。
  update public.ai_usage
     set lot_tokens = coalesce(lot_tokens, 0) + v_need,
         updated_at = now()
   where user_id = p_user_id and period_month = p_period_month;
  return v_taken;
end;
$$;

revoke all on function public.credit_token_lot(uuid, text, text, integer, timestamptz, text) from public, anon, authenticated;
grant execute on function public.credit_token_lot(uuid, text, text, integer, timestamptz, text) to service_role;
revoke all on function public.consume_token_lots(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_token_lots(uuid, integer) to service_role;
revoke all on function public.settle_token_overflow(uuid, text, integer, integer) from public, anon, authenticated;
grant execute on function public.settle_token_overflow(uuid, text, integer, integer) to service_role;

-- 確認用（任意）:
--   select product_id, environment, count(*), sum(tokens_total), sum(tokens_left)
--     from public.ai_token_lots group by 1, 2;


-- ############################################################
-- 48. supabase_ai_usage_purpose.sql — トークンの使い道（用途ごとの内訳）
-- ############################################################
-- 🪙📊 トークンの使い道（用途ごとの内訳・2026-10-11 オーナー「現在のトークン利用料の可視化をしたい」）
--
-- 目的: 設定・相談から開く「トークンの使い方」のシートで、今月（7 日間無料はその期間）に
--       どの機能（相談・AI 選書・読書計画シート・この本で学べること・写真から書き起こし …）に
--       何トークン使ったかを見せる。
--
-- 仕組み:
--   - ai_usage に purpose_mjpy jsonb（用途 → その期間の原価。単位は 1/1000 円＝cost_mjpy と同じ）を足す。
--     トークンではなく原価で積む（1 回ごとに切り上げたトークンを足すと、合計が「使ったトークン」より大きくなる）。
--     画面はこの割合で「使ったトークン」（cost_mjpy から）を分ける＝足すと使ったトークンと同じ（src/lib/tokenUsage.js）。
--   - add_ai_purpose_cost: api/claude.js が精算（adjust_ai_cost）のあとに、その 1 回の実際の原価を用途に足す。
--     1 文の UPDATE なので、同時に何本来ても足し漏れない（行のロックのあとに最新の値から足す）。
--     用途の名前は英小文字と _ だけ（それ以外は 'other'）。用途は 24 種類まで（超えたら 'other' に足す）。
--   - 本人は自分の行を読める（ai_usage の既存の SELECT のポリシーのまま）。書くのは service_role だけ。
--
-- 先に supabase_ai_usage.sql・supabase_ai_cost.sql を適用しておくこと。
-- 未適用の DB では、api/claude.js は内訳を足さず（警告だけ・AI は止めない）、画面は内訳の段を出さない。
-- 冪等: 何度実行しても安全。

alter table public.ai_usage
  add column if not exists purpose_mjpy jsonb not null default '{}'::jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ai_usage_purpose_mjpy_object') then
    alter table public.ai_usage
      add constraint ai_usage_purpose_mjpy_object
      check (jsonb_typeof(purpose_mjpy) = 'object' and pg_column_size(purpose_mjpy) < 4096);
  end if;
end;
$$;

create or replace function public.add_ai_purpose_cost(
  p_user_id uuid,
  p_period_month text,
  p_purpose text,
  p_mjpy bigint
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key text := coalesce(p_purpose, '');
  v_cur jsonb;
begin
  if p_user_id is null or p_period_month is null or p_mjpy is null or p_mjpy <= 0 then
    return;
  end if;
  if v_key !~ '^[a-z_]{1,32}$' then
    v_key := 'other';
  end if;
  -- 用途の数の上限（24）。数えるのはロックの前（同時に新しい用途が 2 つ来て 25 になっても害はない）。
  select coalesce(purpose_mjpy, '{}'::jsonb) into v_cur
    from public.ai_usage
   where user_id = p_user_id and period_month = p_period_month;
  if v_cur is null then
    return; -- 行が無い（原価を予約していない）ときは足さない
  end if;
  if not (v_cur ? v_key) and (select count(*) from jsonb_object_keys(v_cur)) >= 24 then
    v_key := 'other';
  end if;

  -- 足すのは 1 文の UPDATE（行のロックのあとの最新の値に足す＝同時でも足し漏れない）。
  update public.ai_usage
     set purpose_mjpy = jsonb_set(
           coalesce(purpose_mjpy, '{}'::jsonb),
           array[v_key],
           to_jsonb(coalesce((purpose_mjpy ->> v_key)::bigint, 0) + p_mjpy),
           true
         ),
         updated_at = now()
   where user_id = p_user_id
     and period_month = p_period_month;
end;
$$;

revoke all on function public.add_ai_purpose_cost(uuid, text, text, bigint) from public;
grant execute on function public.add_ai_purpose_cost(uuid, text, text, bigint) to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.add_ai_purpose_cost(uuid, text, text, bigint) from anon;
revoke all on function public.add_ai_purpose_cost(uuid, text, text, bigint) from authenticated;


-- ############################################################
-- 49. supabase_ai_cache_warm.sql — 相談の指示文のキャッシュを温め直す
-- ############################################################
-- 🔥 相談の指示文のキャッシュを温め直す時刻（2026-10-21・docs/ai-routing.md §7・冪等）
--
-- 相談の指示文（約 6,800 トークン・全員で同じ文）は AI 側に 1 時間キャッシュされ、使うたびに 1 時間延びる。
-- 1 時間だれも相談しないと消え、次の相談の最初の答えが 1 回 約 ¥1.6 → 約 ¥3.9 になる。
-- 中継（api/_consultWarm.js）は、温まっているあいだだけ（最後に使ってから 40〜57 分）、アプリが開かれたのを
-- きっかけに 1 回 約 ¥0.12 の短い呼び出しで延ばす。冷えたキャッシュを先に書くことはしない（相談が来ないと無駄になるため）。
--
-- この表は「最後に温まった時刻」を全インスタンスで共有するだけ。利用者の情報は入れない。
-- RLS 有効・ポリシー無し＝service_role（中継）だけが読み書きする。
-- 未適用なら温め直しはしない（今までどおり・壊れない）。

create table if not exists public.ai_cache_warm (
  key text primary key check (char_length(key) <= 32),
  warmed_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ai_cache_warm ADD COLUMN IF NOT EXISTS key text check (char_length(key) <= 32);
ALTER TABLE public.ai_cache_warm ADD COLUMN IF NOT EXISTS warmed_at timestamptz not null default now();

alter table public.ai_cache_warm enable row level security;

-- 本物の相談でキャッシュが使われた・書かれたとき（中継が呼ぶ）。
create or replace function public.touch_ai_cache_warm(p_key text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.ai_cache_warm (key, warmed_at) values (p_key, now())
  on conflict (key) do update set warmed_at = now();
$$;

-- 温め直してよいか（最後に温まってから p_min_age 秒以上・p_max_age 秒未満）を 1 文で確かめて取る。
-- 取れたら true（時刻を今にする＝ほかのインスタンスは重ねて呼ばない）。冷えている（行が無い・古すぎる）なら false。
create or replace function public.claim_ai_cache_refresh(p_key text, p_min_age integer, p_max_age integer)
returns boolean
language sql
security definer
set search_path = public
as $$
  with c as (
    update public.ai_cache_warm
       set warmed_at = now()
     where key = p_key
       and warmed_at <= now() - make_interval(secs => p_min_age)
       and warmed_at > now() - make_interval(secs => p_max_age)
    returning 1
  )
  select exists (select 1 from c);
$$;

revoke all on function public.touch_ai_cache_warm(text) from public, anon, authenticated;
revoke all on function public.claim_ai_cache_refresh(text, integer, integer) from public, anon, authenticated;
grant execute on function public.touch_ai_cache_warm(text) to service_role;
grant execute on function public.claim_ai_cache_refresh(text, integer, integer) to service_role;


-- ############################################################
-- 50. supabase_ai_free_pool.sql — 無料プランの AI の全体の予算（赤字にしない）
-- ############################################################
-- 🧯 無料プランの AI の「全体の予算」（2026-11-25 オーナー「無料会員の割合がめっちゃ増えたら無料 AI 枠で赤字になる可能性もあるので、いい形で調整したい」）
--
-- 1 人ずつの上限（毎月 30 トークン・はじめの 2 か月 130・写真から書き起こし 10 回）は今までどおり。それに加えて、
-- 無料プランの全員の AI の原価を、日本時間の月ごとに 1 か所で数え、予算を超える 1 回は呼ばない（＝赤字にならない）。
-- 予算はサーバーが決める（api/_freePool.js: 基本 ¥10,000 ＋ 有料会員 1 人あたり ¥300・env で変えられる）。
-- 尽きたら、その月の残りは無料の AI を止める（相談はアプリが AI を使わずに自分のメモから答える）。翌月 1 日に戻る。
--
--   ai_free_pool(period_month PK 'YYYY-MM', cost_mjpy 1/1000 円, calls, updated_at)
--   reserve_ai_free_pool(p_period_month, p_amount, p_budget) → 予約後の合計（mjpy）／超えるなら -1（予約しない）
--   adjust_ai_free_pool(p_period_month, p_delta)            → 実際の原価との差を戻す（0 未満にしない）
-- どちらも 1 文の UPDATE で、同時に何本来ても予算を超えない。service_role だけが実行できる。
-- RLS 有効・ポリシーなし＝利用者からは読めない（運営ダッシュボードはサーバー経由で読む）。
-- 未適用なら、中継は今までどおり 1 人ずつの上限だけで守る（fail-open・警告のログだけ）。冪等。

create table if not exists public.ai_free_pool (
  period_month text primary key,
  cost_mjpy bigint not null default 0,
  calls integer not null default 0,
  updated_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ai_free_pool ADD COLUMN IF NOT EXISTS period_month text;
ALTER TABLE public.ai_free_pool ADD COLUMN IF NOT EXISTS cost_mjpy bigint not null default 0;
ALTER TABLE public.ai_free_pool ADD COLUMN IF NOT EXISTS calls integer not null default 0;
ALTER TABLE public.ai_free_pool ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();
alter table public.ai_free_pool enable row level security;

-- 👤 登録せずに始めた人（匿名）の分の枠も同じ表で数える（'guest-YYYY-MM'・全体の予算の 30% まで・api/_freePool.js・2026-11-26 監査）。
--   最初の版の CHECK は 'YYYY-MM' だけだったので、名前つきの CHECK に作り直す（冪等）。
alter table public.ai_free_pool drop constraint if exists ai_free_pool_period_month_check;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ai_free_pool_period_key_check') then
    alter table public.ai_free_pool add constraint ai_free_pool_period_key_check
      check (period_month ~ '^(guest-)?[0-9]{4}-[0-9]{2}$');
  end if;
end $$;

create or replace function public.reserve_ai_free_pool(p_period_month text, p_amount bigint, p_budget bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total bigint;
begin
  insert into public.ai_free_pool (period_month) values (p_period_month)
  on conflict (period_month) do nothing;
  update public.ai_free_pool
     set cost_mjpy = cost_mjpy + greatest(p_amount, 0),
         calls = calls + 1,
         updated_at = now()
   where period_month = p_period_month
     and cost_mjpy + greatest(p_amount, 0) <= p_budget
  returning cost_mjpy into v_total;
  return coalesce(v_total, -1);
end;
$$;

create or replace function public.adjust_ai_free_pool(p_period_month text, p_delta bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ai_free_pool
     set cost_mjpy = greatest(cost_mjpy + p_delta, 0),
         updated_at = now()
   where period_month = p_period_month;
end;
$$;

revoke all on function public.reserve_ai_free_pool(text, bigint, bigint) from public;
revoke all on function public.adjust_ai_free_pool(text, bigint) from public;
grant execute on function public.reserve_ai_free_pool(text, bigint, bigint) to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.reserve_ai_free_pool(text, bigint, bigint) from anon;
revoke all on function public.reserve_ai_free_pool(text, bigint, bigint) from authenticated;
grant execute on function public.adjust_ai_free_pool(text, bigint) to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.adjust_ai_free_pool(text, bigint) from anon;
revoke all on function public.adjust_ai_free_pool(text, bigint) from authenticated;


-- ############################################################
-- 51. supabase_analytics_events.sql — 利用状況の記録
-- ############################################################
-- 📊 利用状況の記録（製品改善のためのファーストパーティ計測）
--
-- ローンチ後の「磨きの優先順位」を実データで決めるための最小限の計測基盤。
-- 外部トラッカーは一切使わず、自前 Supabase にだけ書く（CSP 変更不要）。
--
-- 設計の肝（プライバシー最優先）:
--   - 送るのは「イベント名（enum 想定）＋ 小さな数値/真偽/短い enum 文字列」だけ。
--   - メモ本文・書名・著者・メール・検索語・自由入力などの PII は構造的に入らない
--     （クライアント側 src/lib/analytics.js の props サニタイズで弾く）。
--   - 設定でいつでもオフにできる（クライアントの opt-out で no-op）。
--
-- RLS:
--   - INSERT  : 本人のみ（自分の user_id 行だけ書ける）
--   - SELECT  : 本人のみ（自分の行だけ読める）
--   - UPDATE/DELETE : ポリシー無し（誰も更新・削除できない＝改ざん防止の監査ログ）
--   - 管理者は service_role（RLS バイパス）で集計クエリを実行する。
--
-- supabase_advisor_sessions.sql と同じ流儀。冪等（DROP POLICY IF EXISTS）。

CREATE TABLE IF NOT EXISTS public.analytics_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event       text NOT NULL,
  props       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS event text;
ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS props jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.analytics_events ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

-- 集計は「イベント名 × 期間」と「ユーザー × 期間」が主。2 本の複合 index で両方をカバー。
CREATE INDEX IF NOT EXISTS analytics_events_event_idx
  ON public.analytics_events(event, created_at DESC);

CREATE INDEX IF NOT EXISTS analytics_events_user_idx
  ON public.analytics_events(user_id, created_at DESC);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

-- INSERT は本人のみ（自分の user_id でしか書けない）。
DROP POLICY IF EXISTS "analytics_events_insert_own" ON public.analytics_events;
CREATE POLICY "analytics_events_insert_own" ON public.analytics_events
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- SELECT は本人のみ（自分の行だけ。エクスポート等で本人が確認できるように）。
DROP POLICY IF EXISTS "analytics_events_select_own" ON public.analytics_events;
CREATE POLICY "analytics_events_select_own" ON public.analytics_events
  FOR SELECT USING (auth.uid() = user_id);

-- UPDATE / DELETE のポリシーは敢えて定義しない。
--   → 一般ユーザーからは更新・削除できない（追記専用の監査ログ）。
--   → 管理者は service_role（RLS バイパス）で集計・保守を行う。
DROP POLICY IF EXISTS "analytics_events_update_own" ON public.analytics_events;
DROP POLICY IF EXISTS "analytics_events_delete_own" ON public.analytics_events;


-- ############################################################
-- 52. supabase_feedback.sql — フィードバック
-- ############################################################
-- 📩 ユーザーフィードバック・要望テーブル。
--
-- 設計方針:
-- - user_id は ON DELETE SET NULL — 退会後もフィードバック自体は残し、
--   匿名フィードバックとして読めるようにする。
-- - RLS により利用者は自分の投稿しか SELECT できない。管理者は SQL Editor
--   (service_role 相当) で全件読む想定。
-- - status / admin_note は管理者がトリアージ用に直接書き換える列。
--   ユーザーには触らせない (UPDATE ポリシーを敢えて作らない)。

create table if not exists public.feedback (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid references auth.users(id) on delete set null,
  category    text not null check (category in ('bug', 'feature', 'ui', 'question', 'thanks', 'other')),
  content     text not null,
  name        text,
  email       text,
  user_agent  text,
  created_at  timestamptz not null default now(),
  status      text default 'open' check (status in ('open', 'in_progress', 'resolved', 'wont_fix')),
  admin_note  text
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete set null;
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS category text check (category in ('bug', 'feature', 'ui', 'question', 'thanks', 'other'));
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS content text;
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS name text;
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS user_agent text;
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS status text default 'open' check (status in ('open', 'in_progress', 'resolved', 'wont_fix'));
ALTER TABLE public.feedback ADD COLUMN IF NOT EXISTS admin_note text;

create index if not exists feedback_user_id_idx on public.feedback (user_id);
create index if not exists feedback_created_idx on public.feedback (created_at desc);
create index if not exists feedback_status_idx  on public.feedback (status);

alter table public.feedback enable row level security;

-- INSERT: ログイン中なら user_id は本人と一致、未ログインなら user_id null。
drop policy if exists "feedback_insert_anyone" on public.feedback;
create policy "feedback_insert_anyone" on public.feedback
  for insert
  with check (auth.uid() = user_id or user_id is null);

-- SELECT: 自分の投稿のみ閲覧可。管理者は service_role 経由で全件アクセス。
drop policy if exists "feedback_select_own" on public.feedback;
create policy "feedback_select_own" on public.feedback
  for select
  using (auth.uid() = user_id);

-- UPDATE / DELETE: 一切ポリシーを作らない。
-- → 一般ユーザーは投稿後に編集・削除できない (運営側が確認した後の改ざん防止)。
-- → 管理者は SQL Editor / service_role で個別対応する。


-- ############################################################
-- 53. supabase_feedback_hardening.sql — フィードバックの守り
-- ############################################################
-- 🛡️ feedback テーブルの堅牢化（anon スパム封じ + 長さ CHECK）
--
-- 監査で判明した 2 点を冪等な単一 SQL で固める:
--   1. 既存の INSERT ポリシー（supabase_feedback.sql の "feedback_insert_anyone"）
--      に TO authenticated が無く、`user_id is null` 分岐が anon ロールにも
--      評価されていた → 公開 anon キーだけで無認証・無制限のスパム投入が可能。
--      ログインユーザー限定（TO authenticated）で作り直す。
--      ※ クライアント（src/hooks/useFeedback.js）は `user_id: user?.id || null`
--        を送る＝「ログイン中だが user_id null」の匿名パスがコード上存在するため、
--        WITH CHECK は `auth.uid() = user_id OR user_id IS NULL` を維持する
--        （匿名性は保ちつつ、未認証ロールからの書き込みだけを封じる）。
--   2. content / name / email / user_agent に長さ CHECK が無く、巨大行を
--      投入され得た → クライアント側の clamp 値（useFeedback.js の
--      FEEDBACK_LIMITS: content 2000 / name 60 / email 254 / user_agent 500）
--      と矛盾しない余裕を見た上限で CHECK を付ける。
--
-- ⚠️ このファイルは Supabase の SQL Editor にコピペで 1 回実行する想定。
--    supabase_feedback.sql は本番適用済みの可能性があるため編集せず、
--    この上書き用ファイルで是正する（このリポジトリの流儀）。
--
-- 冪等性:
--   - ポリシーは DROP POLICY IF EXISTS → CREATE で常に最新定義へ置換。
--   - CHECK 制約は ADD CONSTRAINT IF NOT EXISTS が使えないため、
--     制約名の存在確認つき DO ブロックで多重追加を防ぐ。
--
-- ⚠ 注意: 既にスパム等で上限超過の行が存在すると CHECK の追加自体が失敗する。
--   事前確認:
--     SELECT id, char_length(content) AS len FROM public.feedback
--     WHERE char_length(content) > 4000
--        OR char_length(coalesce(name, ''))       > 200
--        OR char_length(coalesce(email, ''))      > 320
--        OR char_length(coalesce(user_agent, '')) > 1000;
--   超過行があれば（スパムなら）削除してから実行:
--     -- DELETE FROM public.feedback WHERE id IN ('<該当ID>', ...);


-- =====================================================================
-- 1. INSERT ポリシーを authenticated 限定で作り直す
-- =====================================================================
DROP POLICY IF EXISTS "feedback_insert_anyone" ON public.feedback;
DROP POLICY IF EXISTS "feedback_insert_authenticated" ON public.feedback;
CREATE POLICY "feedback_insert_authenticated" ON public.feedback
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id OR user_id IS NULL);


-- =====================================================================
-- 2. テキスト列の長さ CHECK（巨大行の投入防止）
-- =====================================================================
-- 上限はクライアント（src/hooks/useFeedback.js FEEDBACK_LIMITS）の 2 倍程度:
--   content 2000 → 4000 / name 60 → 200 / email 254 → 320 / user_agent 500 → 1000
-- 古いクライアントや clamp 前の余白も考慮しつつ、DDoS 級の巨大行は構造的に弾く。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'feedback_content_len_chk'
      AND conrelid = 'public.feedback'::regclass
  ) THEN
    ALTER TABLE public.feedback
      ADD CONSTRAINT feedback_content_len_chk
      CHECK (char_length(content) <= 4000);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'feedback_name_len_chk'
      AND conrelid = 'public.feedback'::regclass
  ) THEN
    ALTER TABLE public.feedback
      ADD CONSTRAINT feedback_name_len_chk
      CHECK (name IS NULL OR char_length(name) <= 200);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'feedback_email_len_chk'
      AND conrelid = 'public.feedback'::regclass
  ) THEN
    ALTER TABLE public.feedback
      ADD CONSTRAINT feedback_email_len_chk
      CHECK (email IS NULL OR char_length(email) <= 320);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'feedback_user_agent_len_chk'
      AND conrelid = 'public.feedback'::regclass
  ) THEN
    ALTER TABLE public.feedback
      ADD CONSTRAINT feedback_user_agent_len_chk
      CHECK (user_agent IS NULL OR char_length(user_agent) <= 1000);
  END IF;
END $$;

-- admin_note は管理者が service_role（SQL Editor）で書く運用列のため、
-- あえて CHECK を付けない（クライアントからは UPDATE ポリシー無しで書けない）。


-- ############################################################
-- 54. supabase_account_deletion.sql — 退会の申し込み
-- ############################################################
-- =============================================================================
-- 🛡️ アカウント削除リクエスト — Supabase migration
-- =============================================================================
-- このファイルは Supabase の SQL Editor で 1 回実行してください。
--
-- 仕様:
--   * クライアントから auth.users を直接削除するには service_role key が必要
--     なため、ユーザーが「削除」をタップしたら以下を実行する設計:
--       1. クライアント側で本人の books / book_memos / book_tags / actions /
--          chat_messages / Storage 上の写真をすべて削除
--       2. account_deletion_requests に「削除済み」レコードを INSERT
--       3. 管理者が定期的にこのテーブルを確認し、auth.users を service_role で
--          削除する (もしくは Edge Function で自動化)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  user_email    text,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  notes         text
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS user_email text;
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS requested_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.account_deletion_requests ADD COLUMN IF NOT EXISTS notes text;

CREATE INDEX IF NOT EXISTS account_deletion_requests_user_id_idx
  ON public.account_deletion_requests(user_id);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;

-- 利用者は自分のレコードを INSERT のみ可能。SELECT/UPDATE/DELETE は service_role のみ。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'account_deletion_requests'
      AND policyname = 'deletion_request_insert_own'
  ) THEN
    CREATE POLICY "deletion_request_insert_own"
      ON public.account_deletion_requests
      FOR INSERT WITH CHECK (auth.uid() = user_id);
  END IF;
END
$$;

-- =============================================================================
-- 管理者の作業 (Supabase Dashboard で定期的に実施):
--   SELECT * FROM public.account_deletion_requests ORDER BY requested_at;
--   -- 該当 user_id を確認したら:
--   -- (Supabase Dashboard → Authentication → Users で削除)
--   -- もしくは service_role で:
--   -- SELECT auth.users.email FROM auth.users WHERE id = '<user_id>';
-- =============================================================================


-- ############################################################
-- 55. supabase_account_deletion_hardening.sql — 退会の申し込みの守り
-- ############################################################
-- 🛡️ account_deletion_requests の堅牢化（メール偽装封じ + 二重リクエスト防止）
--
-- 監査で判明した 2 点を冪等な単一 SQL で固める:
--   1. INSERT で user_email がクライアント任意入力のまま保存されていた。
--      他人のメールを入れて INSERT できるため、管理者が「メール基準」で
--      auth.users を削除する運用だと無関係ユーザーが削除され得る
--      （社会工学ベクトル）。→ WITH CHECK で user_email を本人の JWT の
--      email クレームと一致（または NULL）に強制し、TO authenticated 付きで
--      作り直す。クライアント（src/components/AccountSettings.jsx）は
--      `user_email: user.email || null`（= auth セッションのメール）を送る
--      ため、正規の送信はこのチェックを常に通る。
--   2. UNIQUE(user_id) が無く、同一ユーザーが二重リクエストを積めた。
--      → 部分でない UNIQUE INDEX を冪等に追加。
--
-- ⚠️ このファイルは Supabase の SQL Editor にコピペで 1 回実行する想定。
--    supabase_account_deletion.sql は本番適用済みの可能性があるため編集せず、
--    この上書き用ファイルで是正する（このリポジトリの流儀）。
--
-- 🚨 管理者の削除運用は必ず user_id 基準に統一すること。
--    user_email は「表示・連絡用の参考情報」に格下げする。メールを手掛かりに
--    照合する場合も、削除実行前に必ず
--      SELECT id, email FROM auth.users WHERE id = '<リクエスト行の user_id>';
--    で user_id と突き合わせ、auth.users 側のメールと一致することを確認してから
--    削除する（リクエスト行の user_email 単独を根拠に削除しない）。
--
-- ⚠ 注意: 既に同一 user_id の重複行がある DB に流すと UNIQUE INDEX の作成
--   自体が失敗する。先に手動で重複を整理してから実行すること。
--
-- 重複確認:
--   SELECT user_id, count(*) AS dup_count, array_agg(id) AS request_ids
--   FROM public.account_deletion_requests
--   GROUP BY user_id
--   HAVING count(*) > 1;
--
-- 重複削除サンプル（最古のリクエストだけ残す）:
--   DELETE FROM public.account_deletion_requests a
--   USING public.account_deletion_requests b
--   WHERE a.user_id = b.user_id
--     AND a.requested_at > b.requested_at;


-- =====================================================================
-- 1. INSERT ポリシーを作り直す（本人 user_id + 本人メール強制）
-- =====================================================================
-- 旧ポリシー（supabase_account_deletion.sql）は TO 指定なし +
-- user_email 無検証だった。authenticated 限定 + JWT email 一致で置換。
DROP POLICY IF EXISTS "deletion_request_insert_own" ON public.account_deletion_requests;
CREATE POLICY "deletion_request_insert_own"
  ON public.account_deletion_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND (user_email IS NULL OR user_email = (auth.jwt() ->> 'email'))
  );


-- =====================================================================
-- 2. UNIQUE(user_id) — 二重リクエスト防止
-- =====================================================================
CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_requests_user_id_unique
  ON public.account_deletion_requests(user_id);


-- =====================================================================
-- 3. notes / user_email の長さ CHECK（巨大行の投入防止・二重防衛）
-- =====================================================================
-- notes はクライアントが削除時の警告概要を書き込む列（AccountSettings.jsx）。
-- 正常系では数百文字以下。CHECK 制約は IF NOT EXISTS が使えないため、
-- 制約名の存在確認つき DO ブロックで冪等化。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'account_deletion_requests_notes_len_chk'
      AND conrelid = 'public.account_deletion_requests'::regclass
  ) THEN
    ALTER TABLE public.account_deletion_requests
      ADD CONSTRAINT account_deletion_requests_notes_len_chk
      CHECK (notes IS NULL OR char_length(notes) <= 4000);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'account_deletion_requests_email_len_chk'
      AND conrelid = 'public.account_deletion_requests'::regclass
  ) THEN
    ALTER TABLE public.account_deletion_requests
      ADD CONSTRAINT account_deletion_requests_email_len_chk
      CHECK (user_email IS NULL OR char_length(user_email) <= 320);
  END IF;
END $$;


-- ############################################################
-- 56. supabase_lp_events.sql — 紹介ページの記録
-- ############################################################
-- 📊 LP（紹介ページ）の閲覧状況の記録 — ダウンロードにつながる導線を数字で決めるため。
--
-- 書き手: api/lp-event.js（service_role・未ログインの訪問者から受け取り、検証してから insert）。
-- 読み手: 管理者が SQL Editor（service_role）で集計する（集計例は docs/lp-measurement.md）。
-- クライアントからの直接アクセスは不可（RLS 有効・ポリシー無し）。
--
-- 個人を特定しない: IP・入力文・Cookie は持たない。session_id は閲覧タブごとの無作為な文字列。
-- props は小さな区分値だけ（サイズ上限 1KB）。プライバシーポリシー第 9 条③に記載。
-- 冪等（何度流しても安全）。

create table if not exists public.lp_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  session_id text not null check (char_length(session_id) between 8 and 40),
  event text not null, -- 一覧は下の lp_events_event_check（api/lp-event.js の EVENTS と同じ）
  variant text, -- 一覧は下の lp_events_variant_check（api の LP_VARIANTS と同じ）
  props jsonb not null default '{}'::jsonb check (pg_column_size(props) < 1024),
  device text check (device in ('mobile', 'desktop')),
  ref_host text check (char_length(ref_host) <= 100),
  utm_source text check (char_length(utm_source) <= 64),
  utm_medium text check (char_length(utm_medium) <= 64),
  utm_campaign text check (char_length(utm_campaign) <= 64)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS id bigint generated always as identity;
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS session_id text check (char_length(session_id) between 8 and 40);
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS event text;
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS variant text;
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS props jsonb not null default '{}'::jsonb check (pg_column_size(props) < 1024);
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS device text check (device in ('mobile', 'desktop'));
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS ref_host text check (char_length(ref_host) <= 100);
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS utm_source text check (char_length(utm_source) <= 64);
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS utm_medium text check (char_length(utm_medium) <= 64);
ALTER TABLE public.lp_events ADD COLUMN IF NOT EXISTS utm_campaign text check (char_length(utm_campaign) <= 64);

create index if not exists lp_events_created_idx on public.lp_events (created_at desc);
create index if not exists lp_events_event_idx on public.lp_events (event, created_at desc);
create index if not exists lp_events_session_idx on public.lp_events (session_id);

alter table public.lp_events enable row level security;

-- （2026-10-11）ヒーローの表示方式に 'illust'（いろいろな本と対話するイラスト）を足した。流し直すと CHECK を作り直す。
alter table public.lp_events drop constraint if exists lp_events_variant_check;
alter table public.lp_events add constraint lp_events_variant_check check (variant in ('3d', 'photo', 'illust', 'talk')); -- 2026-11-11 'talk' を足した（流し直すこと）

-- ポリシーは作らない（= anon / authenticated からは読めず書けない。service_role のみ）。

-- （2026-10-05）記録するイベントの一覧を api/lp-event.js の EVENTS とそろえる。
--   最初の版の CHECK には flow_* / section_view / offer_badge が無く、2026-10-02 からのこれらの記録は
--   insert が CHECK で弾かれて残っていなかった（api は失敗を訪問者に見せないため気づけなかった）。
--   このファイルを流し直すと、CHECK を今の一覧に作り直す（既にある行はどれも新しい一覧に入る）。
alter table public.lp_events drop constraint if exists lp_events_event_check;
alter table public.lp_events add constraint lp_events_event_check check (event in (
  'lp_view', 'cta_click', 'scroll_depth', 'faq_open', 'hero_3d',
  'flow_view', 'flow_step', 'flow_replay', 'section_view', 'offer_badge',
  'waitlist_submit', 'login_click', 'footer_link', 'hero_secondary',
  'demo_pick', 'demo_ask', 'demo_add'
));

-- 古い記録の掃除（任意・手動）: 400 日より前を消す
-- delete from public.lp_events where created_at < now() - interval '400 days';


-- ############################################################
-- 57. supabase_lp_waitlist.sql — 公開のお知らせの登録
-- ############################################################
-- ✉️ 公開のお知らせの登録（LP・2026-10-05）— App Store の URL が無い間、LP の入口は「公開の日にメールで知らせる」。
--
-- 書き手: api/lp-waitlist.js（service_role・未ログインの訪問者から受け取り、メールの形と長さを確かめてから upsert）。
-- 読み手: 管理者が SQL Editor（service_role）で読み、公開の日に 1 通だけ送る（送ったら notified_at を入れる）。
-- クライアントからの直接アクセスは不可（RLS 有効・ポリシー無し＝anon / authenticated は読めず書けない）。
--
-- 使い道は「公開のお知らせ」だけ（LP の欄の下とプライバシーポリシーに書く）。宣伝のメールには使わない。
-- 頼まれたら消す・公開から 3 か月以内に全部消す（プライバシーポリシーと同じ約束）。
-- ⚠️ 送るメール（特定電子メール法）: 本文に送信者の名前（orime・運営 阿部文哉）と連絡先（問い合わせのメールアドレス）、
--   「このアドレスは LP で公開のお知らせを希望された方に送っています」と配信停止の方法（返信で登録を消す等）を必ず書く。
--   送るのは公開の日の 1 通だけ（確認の一覧は docs/lp-measurement.md §④）。
-- 同じメールは 1 行（UNIQUE・api は on conflict do nothing＝2 回目は何もしない）。IP は持たない。
-- 冪等（何度流しても安全）。

create table if not exists public.lp_waitlist (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  email text not null check (char_length(email) between 6 and 254 and email = lower(email) and position('@' in email) > 1),
  variant text, -- 一覧は下の lp_waitlist_variant_check（api の LP_VARIANTS と同じ）
  utm_source text check (char_length(utm_source) <= 64),
  utm_medium text check (char_length(utm_medium) <= 64),
  utm_campaign text check (char_length(utm_campaign) <= 64),
  notified_at timestamptz -- 公開のお知らせを送った日時（送ったら管理者が入れる。null＝まだ）
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS id bigint generated always as identity;
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS email text check (char_length(email) between 6 and 254 and email = lower(email) and position('@' in email) > 1);
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS variant text;
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS utm_source text check (char_length(utm_source) <= 64);
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS utm_medium text check (char_length(utm_medium) <= 64);
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS utm_campaign text check (char_length(utm_campaign) <= 64);
ALTER TABLE public.lp_waitlist ADD COLUMN IF NOT EXISTS notified_at timestamptz;

create unique index if not exists lp_waitlist_email_key on public.lp_waitlist (email);
create index if not exists lp_waitlist_created_idx on public.lp_waitlist (created_at desc);

alter table public.lp_waitlist enable row level security;

-- （2026-10-11）ヒーローの表示方式に 'illust'（いろいろな本と対話するイラスト）を足した。流し直すと CHECK を作り直す。
alter table public.lp_waitlist drop constraint if exists lp_waitlist_variant_check;
alter table public.lp_waitlist add constraint lp_waitlist_variant_check check (variant in ('3d', 'photo', 'illust', 'talk')); -- 2026-11-11 'talk' を足した（流し直すこと）

-- ポリシーは作らない（= anon / authenticated からは読めず書けない。service_role のみ）。

-- 集計例:
--   select count(*), count(*) filter (where notified_at is null) as not_yet from public.lp_waitlist;
--   select coalesce(utm_source, '(direct)') as source, variant, count(*) from public.lp_waitlist group by 1, 2 order by 3 desc;
-- 公開の日に送ったあと（送った人に印を付ける）:
--   update public.lp_waitlist set notified_at = now() where notified_at is null;
-- 頼まれたら、その人の行を消す:
--   delete from public.lp_waitlist where email = lower('…');
-- 公開から 3 か月以内に、全部消す（約束・忘れないようにカレンダーへ）:
--   delete from public.lp_waitlist;

-- ─────────────────────────────────────────────────────────────────────
-- 🚦 同じ IP からの連打を DB で数える（2026-10-11 リリース前点検 中3）
-- ─────────────────────────────────────────────────────────────────────
-- api/lp-waitlist.js の 1 分 5 回はインスタンスの中だけ（Vercel は何台にも分かれるので素通りしうる）。
-- ここでは 1 つの IP から 1 日（日本時間）5 回まで。IP そのものは持たず、サーバーの秘密の鍵と日付で
-- 作ったハッシュ（HMAC-SHA256・api/_clientIp.js の ipHash）だけを入れる＝日が変わると別の値になり、つなげて追えない。
-- 2 日より古い行は呼ばれたときに消す。RLS 有効・ポリシー無し（service_role のみ・RPC も service_role だけ）。
-- 未適用ならインスタンスの中の制限だけで動く（登録は止めない）。冪等。
create table if not exists public.lp_waitlist_rate (
  ip_hash text not null check (char_length(ip_hash) between 16 and 128),
  day date not null,
  n integer not null default 0,
  primary key (ip_hash, day)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.lp_waitlist_rate ADD COLUMN IF NOT EXISTS ip_hash text check (char_length(ip_hash) between 16 and 128);
ALTER TABLE public.lp_waitlist_rate ADD COLUMN IF NOT EXISTS day date;
ALTER TABLE public.lp_waitlist_rate ADD COLUMN IF NOT EXISTS n integer not null default 0;
alter table public.lp_waitlist_rate enable row level security;

-- 上限未満なら 1 足して true、上限に届いていれば足さずに false（1 文の UPSERT で同時でも超えない）。
create or replace function public.take_lp_waitlist_slot(p_ip_hash text, p_day date, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n integer;
begin
  if p_ip_hash is null or char_length(p_ip_hash) < 16 or p_limit is null or p_limit < 1 then
    return false;
  end if;
  delete from public.lp_waitlist_rate where day < p_day - 1;
  insert into public.lp_waitlist_rate as r (ip_hash, day, n)
  values (p_ip_hash, p_day, 1)
  on conflict (ip_hash, day) do update set n = r.n + 1 where r.n < p_limit
  returning n into v_n;
  return v_n is not null;
end;
$$;

revoke all on function public.take_lp_waitlist_slot(text, date, integer) from public;
grant execute on function public.take_lp_waitlist_slot(text, date, integer) to service_role;
-- Supabase は public スキーマの新しい関数に anon・authenticated の実行権を名前で付けるので、明示して外す（2026-11-26 点検）。
revoke all on function public.take_lp_waitlist_slot(text, date, integer) from anon;
revoke all on function public.take_lp_waitlist_slot(text, date, integer) from authenticated;


-- ############################################################
-- 58. supabase_security_hardening.sql — 本・メモ・行動・写真の権限
-- ############################################################
-- 🛡️ セキュリティ堅牢化マイグレーション（RLS 再保証 + Storage バケット防御）
--
-- 監査で判明した 4 点を、冪等な単一 SQL で固める:
--   1. コアテーブル（books / book_memos / actions / book_tags）の RLS 定義が
--      リポジトリ外にあり、版管理されていなかった → ここで再保証する。
--   2. private 写真バケット（book-memo-photos）の定義がリポジトリに無かった
--      → public=false で作成し、user-folder ベースの所有権ポリシーを張る。
--   3. book-covers バケットの書き込みポリシーに TO authenticated が無く、
--      anon でも user-folder 名を詐称すれば書ける余地があった → 作り直す。
--   4. analytics_events の props（jsonb）にサイズ上限が無く、巨大 PII を
--      流し込まれ得た → CHECK で上限を付ける。
--   5. 画像の置き場（book-covers / book-memo-photos）に大きさと種類の上限が
--      無かった → 表紙 2MB・メモの写真 10MB・JPEG/PNG/WebP だけに（2026-10-11）。
--
-- ⚠️ このファイルは Supabase の SQL Editor にコピペで 1 回実行する想定。
--    Vercel デプロイでは自動実行されない。
--
-- 冪等性: 本番が既に正しく設定済みでも安全に再適用できる。
--   - テーブル/バケット作成は IF NOT EXISTS / ON CONFLICT DO NOTHING。
--   - ポリシーは DROP POLICY IF EXISTS → CREATE で常に最新定義へ置換。
--   - ENABLE ROW LEVEL SECURITY は既に有効でも no-op。
--   - CHECK 制約は制約名の存在確認で多重追加を防ぐ（Postgres は CHECK 制約に
--     ADD CONSTRAINT IF NOT EXISTS が使えないため DO ブロックで冪等化）。


-- =====================================================================
-- 1. コアテーブル RLS 再保証
-- =====================================================================
-- books / book_memos / actions はいずれも user_id 列を持つ
-- （src/hooks/useBooks.js / src/hooks/useBookMemos.js で確認）。
-- 所有権は一貫して auth.uid() = user_id。

-- ---- books ----
ALTER TABLE public.books ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "books_select_own" ON public.books;
CREATE POLICY "books_select_own" ON public.books
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "books_insert_own" ON public.books;
CREATE POLICY "books_insert_own" ON public.books
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "books_update_own" ON public.books;
CREATE POLICY "books_update_own" ON public.books
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "books_delete_own" ON public.books;
CREATE POLICY "books_delete_own" ON public.books
  FOR DELETE USING (auth.uid() = user_id);

-- ---- book_memos ----
ALTER TABLE public.book_memos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "book_memos_select_own" ON public.book_memos;
CREATE POLICY "book_memos_select_own" ON public.book_memos
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "book_memos_insert_own" ON public.book_memos;
CREATE POLICY "book_memos_insert_own" ON public.book_memos
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "book_memos_update_own" ON public.book_memos;
CREATE POLICY "book_memos_update_own" ON public.book_memos
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "book_memos_delete_own" ON public.book_memos;
CREATE POLICY "book_memos_delete_own" ON public.book_memos
  FOR DELETE USING (auth.uid() = user_id);

-- ---- actions ----
ALTER TABLE public.actions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "actions_select_own" ON public.actions;
CREATE POLICY "actions_select_own" ON public.actions
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "actions_insert_own" ON public.actions;
CREATE POLICY "actions_insert_own" ON public.actions
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "actions_update_own" ON public.actions;
CREATE POLICY "actions_update_own" ON public.actions
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "actions_delete_own" ON public.actions;
CREATE POLICY "actions_delete_own" ON public.actions
  FOR DELETE USING (auth.uid() = user_id);

-- ---- book_tags ----
-- 前提: book_tags は user_id 列を持つ（src/hooks/useBooks.js の INSERT が
--   { book_id, user_id, tag_name } を書き込み、AccountSettings.jsx の退会処理が
--   .delete().eq('user_id', user.id) で消していることから確認）。
--   万一この前提（user_id 列）が当該 DB と異なる場合は、下の所有権式を
--   book_id 経由（EXISTS (select 1 from public.books b
--   where b.id = book_tags.book_id and b.user_id = auth.uid())）へ
--   差し替えること。推測で列を壊さないため、ここでは確認済みの user_id を採用。
ALTER TABLE public.book_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "book_tags_select_own" ON public.book_tags;
CREATE POLICY "book_tags_select_own" ON public.book_tags
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "book_tags_insert_own" ON public.book_tags;
CREATE POLICY "book_tags_insert_own" ON public.book_tags
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "book_tags_update_own" ON public.book_tags;
CREATE POLICY "book_tags_update_own" ON public.book_tags
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "book_tags_delete_own" ON public.book_tags;
CREATE POLICY "book_tags_delete_own" ON public.book_tags
  FOR DELETE USING (auth.uid() = user_id);


-- =====================================================================
-- 2. private 写真バケット（book-memo-photos）+ user-folder 所有権
-- =====================================================================
-- パス構造は userId/<book_id>/<file>（src/hooks/useBookMemos.js uploadPhoto）。
-- → (storage.foldername(name))[1] が所有者の auth.uid()。
-- public=false で署名 URL 経由のみアクセス可（直接 getPublicUrl は不可）。
INSERT INTO storage.buckets (id, name, public)
VALUES ('book-memo-photos', 'book-memo-photos', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "book_memo_photos_select_own" ON storage.objects;
CREATE POLICY "book_memo_photos_select_own" ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'book-memo-photos'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "book_memo_photos_insert_own" ON storage.objects;
CREATE POLICY "book_memo_photos_insert_own" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'book-memo-photos'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "book_memo_photos_update_own" ON storage.objects;
CREATE POLICY "book_memo_photos_update_own" ON storage.objects
  FOR UPDATE TO authenticated USING (
    bucket_id = 'book-memo-photos'
    AND auth.uid()::text = (storage.foldername(name))[1]
  ) WITH CHECK (
    bucket_id = 'book-memo-photos'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "book_memo_photos_delete_own" ON storage.objects;
CREATE POLICY "book_memo_photos_delete_own" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'book-memo-photos'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );


-- =====================================================================
-- 3. book-covers の anon 書き込み封じ（TO authenticated で作り直し）
-- =====================================================================
-- 既存ポリシー（supabase_book_covers_bucket.sql / supabase_added_via.sql）は
-- TO authenticated を欠いており、anon ロールにも書き込みが評価され得た。
-- public read は維持しつつ、書き込みは authenticated + user-folder 所有権に限定。
INSERT INTO storage.buckets (id, name, public)
VALUES ('book-covers', 'book-covers', true)
ON CONFLICT (id) DO NOTHING;

-- 旧 supabase_added_via.sql が作った別名ポリシー（book_covers_user_*）も明示的に
-- 撤去し、book-covers の書き込みポリシー面をこの SQL に一本化する。これらは元々
-- TO authenticated 付きで実害は無いが、残すと「作り直した」前提が崩れ二重定義に
-- なるため除去（下で *_own を authenticated + user-folder 所有権で再作成）。
DROP POLICY IF EXISTS book_covers_user_insert ON storage.objects;
DROP POLICY IF EXISTS book_covers_user_update ON storage.objects;
DROP POLICY IF EXISTS book_covers_user_delete ON storage.objects;

DROP POLICY IF EXISTS "book_covers_insert_own" ON storage.objects;
CREATE POLICY "book_covers_insert_own" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'book-covers'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "book_covers_update_own" ON storage.objects;
CREATE POLICY "book_covers_update_own" ON storage.objects
  FOR UPDATE TO authenticated USING (
    bucket_id = 'book-covers'
    AND auth.uid()::text = (storage.foldername(name))[1]
  ) WITH CHECK (
    bucket_id = 'book-covers'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

DROP POLICY IF EXISTS "book_covers_delete_own" ON storage.objects;
CREATE POLICY "book_covers_delete_own" ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'book-covers'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );
-- 読み取りは public バケットのため SELECT ポリシーは不要（既定で public read）。


-- =====================================================================
-- 4. analytics_events.props のサイズ上限（PII 流し込み防止の二重防衛）
-- =====================================================================
-- クライアント（src/lib/analytics.js）でサニタイズ済みだが、DB 側でも
-- pg_column_size(props) < 2048 バイトを強制し、巨大ペイロード（=PII 疑い）を
-- 構造的に弾く。CHECK 制約は IF NOT EXISTS が使えないため、制約名の存在確認で
-- 冪等化する。テーブル未適用（supabase_analytics_events.sql 未実行）の環境では
-- スキップする。
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'analytics_events'
  ) AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'analytics_events_props_size_chk'
      AND conrelid = 'public.analytics_events'::regclass
  ) THEN
    ALTER TABLE public.analytics_events
      ADD CONSTRAINT analytics_events_props_size_chk
      CHECK (pg_column_size(props) < 2048);
  END IF;
END $$;


-- =====================================================================
-- 5. 画像の置き場の大きさと種類の上限（2026-10-11 リリース前点検 高1）
-- =====================================================================
-- これまでバケットに上限が無く、API を直接叩けば大きな／画像でないファイルも
-- 置けた。アプリはアップロード前に JPEG/PNG/WebP・10MB 以下を確かめ
-- （src/lib/limits.js の validateImageFile）、圧縮してから送る
-- （表紙＝0.5MB・長辺 800 / メモの写真＝0.3MB・長辺 1200）ので、上限は余裕を持たせる:
--   book-covers       … 2MB（圧縮に失敗して元の画像のときは useBookCover が先に断る）
--   book-memo-photos  … 10MB（validateImageFile と同じ）
-- UPDATE は何度流しても同じ値になる（冪等）。バケットが無ければ 0 行で何もしない。
UPDATE storage.buckets
   SET file_size_limit = 2 * 1024 * 1024,
       allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
 WHERE id = 'book-covers';

UPDATE storage.buckets
   SET file_size_limit = 10 * 1024 * 1024,
       allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp']
 WHERE id = 'book-memo-photos';


-- ############################################################
-- 59. supabase_admin_metrics.sql — 運営ダッシュボード（管理者の登録つき）
-- ############################################################
-- 🛰️ 運営ダッシュボード（KGI/KPI 管制塔）— 管理者だけが見る集計 RPC 群。
--
-- 設計:
--   - 集計対象テーブル（analytics_events / subscriptions / ai_usage / feedback /
--     books / book_memos / actions / auth.users）は RLS で「本人の行」しか読めない。
--     管理者が全体を集計するには RLS をバイパスする必要があるため、SECURITY
--     DEFINER 関数（= 所有者 postgres 権限で実行）で集計し、関数の冒頭で
--     is_app_admin() ゲートをかける（管理者以外は例外）。
--   - 生の行（特に feedback の本文/メール = PII）は管理者にのみ返す。一般
--     ユーザーは関数を呼んでも is_app_admin() が false で弾かれる。
--   - 冪等（IF NOT EXISTS / CREATE OR REPLACE）。本番に再適用しても安全。
--
-- ⚠️ 適用後、最後の「管理者シード」を必ず 1 回実行すること（自分を app_admins
--    に登録しないと、自分でもダッシュボードが見えない）。

-- ── 管理者テーブル ─────────────────────────────────────────────────────────
create table if not exists public.app_admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.app_admins ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.app_admins ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
-- RLS 有効＋ポリシー無し＝クライアントからは直接読めない（is_app_admin 経由のみ）。
alter table public.app_admins enable row level security;

-- ── ゲート関数 ─────────────────────────────────────────────────────────────
-- 呼び出し元（auth.uid()）が管理者かどうか。クライアントからも呼べる（自分が
-- 管理者かの判定にのみ使う。他人の情報は返さない）。
create or replace function public.is_app_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists(select 1 from public.app_admins where user_id = auth.uid());
$$;
grant execute on function public.is_app_admin() to authenticated;

-- 各集計関数の冒頭で使う共通ガード。
create or replace function public._require_admin()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_app_admin() then
    raise exception 'not authorized';
  end if;
end;
$$;

-- ── ① 概況スナップショット ─────────────────────────────────────────────────
create or replace function public.admin_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object(
    'users_total',   (select count(*) from auth.users),
    'new_users_7d',  (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'new_users_30d', (select count(*) from auth.users where created_at > now() - interval '30 days'),
    'dau', (select count(distinct user_id) from public.analytics_events where created_at > now() - interval '1 day'),
    'wau', (select count(distinct user_id) from public.analytics_events where created_at > now() - interval '7 days'),
    'mau', (select count(distinct user_id) from public.analytics_events where created_at > now() - interval '30 days'),
    'books_total',   (select count(*) from public.books),
    'memos_total',   (select count(*) from public.book_memos),
    'actions_total', (select count(*) from public.actions),
    'actions_done',  (select count(*) from public.actions where done = true),
    'subs_active',   (select count(*) from public.subscriptions where status = 'active'),
    'feedback_open', (select count(*) from public.feedback where status = 'open')
  ) into result;
  return result;
end;
$$;
grant execute on function public.admin_overview() to authenticated;

-- ── ② アクティブ人数 / 新規本の日次推移 ────────────────────────────────────
create or replace function public.admin_active_series(p_days int default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb; n int;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_days, 30), 180));
  with days as (
    select generate_series(current_date - (n - 1), current_date, interval '1 day')::date as d
  ),
  act as (
    select created_at::date as d, count(distinct user_id) as c
    from public.analytics_events
    where created_at >= current_date - (n - 1)
    group by 1
  ),
  bk as (
    select created_at::date as d, count(*) as c
    from public.analytics_events
    where event = 'book_added' and created_at >= current_date - (n - 1)
    group by 1
  )
  select jsonb_agg(jsonb_build_object(
    'd', to_char(days.d, 'MM/DD'),
    'active', coalesce(act.c, 0),
    'new_books', coalesce(bk.c, 0)
  ) order by days.d)
  into result
  from days
  left join act on act.d = days.d
  left join bk on bk.d = days.d;
  return coalesce(result, '[]'::jsonb);
end;
$$;
grant execute on function public.admin_active_series(int) to authenticated;

-- ── ③ 機能別の利用状況 ─────────────────────────────────────────────────────
-- どの機能がどれくらい使われているか。イベント名 / AI 機能内訳 / 本の追加経路。
create or replace function public.admin_feature_usage(p_days int default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb; n int;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_days, 30), 365));
  select jsonb_build_object(
    'events', coalesce((
      select jsonb_object_agg(event, c)
      from (select event, count(*) c from public.analytics_events
            where created_at >= now() - (n || ' days')::interval
            group by event order by count(*) desc) t
    ), '{}'::jsonb),
    'ai_features', coalesce((
      select jsonb_object_agg(f, c)
      from (select coalesce(props->>'feature', '?') f, count(*) c from public.analytics_events
            where event = 'ai_used' and created_at >= now() - (n || ' days')::interval
            group by 1 order by count(*) desc) t
    ), '{}'::jsonb),
    'book_via', coalesce((
      select jsonb_object_agg(v, c)
      from (select coalesce(props->>'via', '?') v, count(*) c from public.analytics_events
            where event = 'book_added' and created_at >= now() - (n || ' days')::interval
            group by 1 order by count(*) desc) t
    ), '{}'::jsonb)
  ) into result;
  return result;
end;
$$;
grant execute on function public.admin_feature_usage(int) to authenticated;

-- ── ④ AI コスト / API 消費（月次） ─────────────────────────────────────────
create or replace function public.admin_ai_usage(p_months int default 6)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb; n int;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_months, 6), 36));
  select coalesce(jsonb_agg(jsonb_build_object(
    'month', period_month, 'calls', total_calls, 'users', users
  ) order by period_month desc), '[]'::jsonb)
  into result
  from (
    select period_month, sum(calls)::int as total_calls, count(*)::int as users
    from public.ai_usage
    group by period_month
    order by period_month desc
    limit n
  ) t;
  return result;
end;
$$;
grant execute on function public.admin_ai_usage(int) to authenticated;

-- ── ⑤ 売上 / 課金 ─────────────────────────────────────────────────────────
create or replace function public.admin_revenue()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object(
    'active', (select count(*) from public.subscriptions where status = 'active'),
    'by_status', coalesce((
      select jsonb_object_agg(coalesce(status, '?'), c)
      from (select status, count(*) c from public.subscriptions group by status) t
    ), '{}'::jsonb),
    'expiring_30d', (
      select count(*) from public.subscriptions
      where status = 'active' and current_period_end is not null
        and current_period_end < now() + interval '30 days'
    )
  ) into result;
  return result;
end;
$$;
grant execute on function public.admin_revenue() to authenticated;

-- ── ⑥ 問い合わせ / フィードバック（一本化された受信箱） ────────────────────
-- 管理者の「サポート受信箱」。PII（本文 / 名前 / メール）を含むが管理者専用。
create or replace function public.admin_feedback(p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public._require_admin();
  select coalesce(jsonb_agg(row_to_json(f) order by f.created_at desc), '[]'::jsonb)
  into result
  from (
    select id, category, content, name, email, status, admin_note, created_at
    from public.feedback
    where (p_status is null or status = p_status)
    order by created_at desc
    limit 300
  ) f;
  return result;
end;
$$;
grant execute on function public.admin_feedback(text) to authenticated;

-- 問い合わせのトリアージ（ステータス更新 / メモ追記）。
create or replace function public.admin_feedback_update(p_id uuid, p_status text default null, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public._require_admin();
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved', 'wont_fix') then
    raise exception 'invalid status';
  end if;
  update public.feedback
     set status = coalesce(p_status, status),
         admin_note = coalesce(p_note, admin_note)
   where id = p_id;
end;
$$;
grant execute on function public.admin_feedback_update(uuid, text, text) to authenticated;

-- ── 管理者シード（必ず 1 回実行） ─────────────────────────────────────────
-- 自分（オーナー）の auth.users 行を app_admins に登録する。メールは実アドレスに。
-- ※ このメールの account でアプリにサインイン済みであること（auth.users に行が要る）。
insert into public.app_admins (user_id)
select id from auth.users where email = 'leverage.book0502@gmail.com'
on conflict (user_id) do nothing;


-- ############################################################
-- 60. supabase_admin_ops.sql — 目標・チケット
-- ############################################################
-- 🎛️ 運営オペレーション層（Founder Cockpit）— 目標 ＋ チケット。
--
-- supabase_admin_metrics.sql の上に乗る（is_app_admin() / _require_admin() に依存）。
-- 必ず supabase_admin_metrics.sql を先に適用すること。
--
--   - ops_goals : 創業者の売上/利用目標（MRR・有料会員数・総ユーザー数 ＋ 締切）。
--     ダッシュボードが現在地との差分から「達成ペース」を逆算し、やることを軌道修正する。
--   - ops_tickets: 顧客フィードバックから起票するバグ/要望チケット＋手動タスク。
--     「FB をもとにバグ修正チケットが作られる」を実現する作業ボード。
--
-- どちらも管理者専用（RLS 有効＋クライアントポリシー無し＝DEFINER RPC 経由のみ）。
-- 冪等（IF NOT EXISTS / CREATE OR REPLACE）。

-- ── 目標 ───────────────────────────────────────────────────────────────────
create table if not exists public.ops_goals (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  metric     text not null default 'mrr' check (metric in ('mrr', 'paid_users', 'users', 'gross_profit')),
  target     numeric not null default 0,
  deadline   date,
  updated_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_goals ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.ops_goals ADD COLUMN IF NOT EXISTS metric text not null default 'mrr' check (metric in ('mrr', 'paid_users', 'users', 'gross_profit'));
ALTER TABLE public.ops_goals ADD COLUMN IF NOT EXISTS target numeric not null default 0;
ALTER TABLE public.ops_goals ADD COLUMN IF NOT EXISTS deadline date;
ALTER TABLE public.ops_goals ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();
alter table public.ops_goals enable row level security;
-- 既存DB向け: metric の許容値に gross_profit（月次粗利）を追加（冪等）。
alter table public.ops_goals drop constraint if exists ops_goals_metric_check;
alter table public.ops_goals add constraint ops_goals_metric_check
  check (metric in ('mrr', 'paid_users', 'users', 'gross_profit'));

-- ── チケット（作業ボード） ─────────────────────────────────────────────────
create table if not exists public.ops_tickets (
  id                 uuid primary key default gen_random_uuid(),
  title              text not null,
  body               text,
  kind               text not null default 'task' check (kind in ('bug', 'feature', 'task')),
  priority           int  not null default 2,  -- 1=高 / 2=中 / 3=低
  status             text not null default 'open' check (status in ('open', 'in_progress', 'done', 'wont_fix')),
  source_feedback_id uuid references public.feedback(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS kind text not null default 'task' check (kind in ('bug', 'feature', 'task'));
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS priority int not null default 2;
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS status text not null default 'open' check (status in ('open', 'in_progress', 'done', 'wont_fix'));
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS source_feedback_id uuid references public.feedback(id) on delete set null;
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.ops_tickets ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();
alter table public.ops_tickets enable row level security;
create index if not exists ops_tickets_status_idx on public.ops_tickets(status, priority, created_at desc);

-- ── 目標 RPC ───────────────────────────────────────────────────────────────
create or replace function public.admin_get_goal()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare result jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object('metric', metric, 'target', target, 'deadline', deadline, 'updated_at', updated_at)
    into result from public.ops_goals where user_id = auth.uid();
  return result; -- 未設定なら null
end;
$$;
grant execute on function public.admin_get_goal() to authenticated;

create or replace function public.admin_set_goal(p_metric text, p_target numeric, p_deadline date)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public._require_admin();
  if p_metric not in ('mrr', 'paid_users', 'users', 'gross_profit') then raise exception 'invalid metric'; end if;
  insert into public.ops_goals (user_id, metric, target, deadline, updated_at)
  values (auth.uid(), p_metric, greatest(coalesce(p_target, 0), 0), p_deadline, now())
  on conflict (user_id) do update
    set metric = excluded.metric, target = excluded.target, deadline = excluded.deadline, updated_at = now();
end;
$$;
grant execute on function public.admin_set_goal(text, numeric, date) to authenticated;

-- ── チケット RPC ───────────────────────────────────────────────────────────
create or replace function public.admin_tickets()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare result jsonb;
begin
  perform public._require_admin();
  select coalesce(jsonb_agg(row_to_json(t) order by
            (case t.status when 'open' then 0 when 'in_progress' then 1 else 2 end),
            t.priority, t.created_at desc), '[]'::jsonb)
    into result
  from (
    select id, title, body, kind, priority, status, source_feedback_id, created_at, updated_at
    from public.ops_tickets
    order by created_at desc
    limit 500
  ) t;
  return result;
end;
$$;
grant execute on function public.admin_tickets() to authenticated;

create or replace function public.admin_ticket_create(
  p_title text, p_body text default null, p_kind text default 'task',
  p_priority int default 2, p_source_feedback uuid default null
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare new_id uuid;
begin
  perform public._require_admin();
  if coalesce(p_kind, 'task') not in ('bug', 'feature', 'task') then raise exception 'invalid kind'; end if;
  insert into public.ops_tickets (title, body, kind, priority, source_feedback_id)
  values (left(coalesce(nullif(trim(p_title), ''), '(無題)'), 200), p_body,
          coalesce(p_kind, 'task'), coalesce(p_priority, 2), p_source_feedback)
  returning id into new_id;
  return new_id;
end;
$$;
grant execute on function public.admin_ticket_create(text, text, text, int, uuid) to authenticated;

create or replace function public.admin_ticket_update(p_id uuid, p_status text default null, p_priority int default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public._require_admin();
  if p_status is not null and p_status not in ('open', 'in_progress', 'done', 'wont_fix') then
    raise exception 'invalid status';
  end if;
  update public.ops_tickets
     set status = coalesce(p_status, status),
         priority = coalesce(p_priority, priority),
         updated_at = now()
   where id = p_id;
end;
$$;
grant execute on function public.admin_ticket_update(uuid, text, int) to authenticated;

-- フィードバック1件からチケットを起票（カテゴリでバグ/要望/タスクに振り分け）。
-- 起票と同時に元フィードバックを in_progress にして二重対応を防ぐ。
create or replace function public.admin_ticket_from_feedback(p_feedback_id uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare fb record; new_id uuid; t_kind text;
begin
  perform public._require_admin();
  select * into fb from public.feedback where id = p_feedback_id;
  if not found then raise exception 'feedback not found'; end if;
  t_kind := case fb.category when 'bug' then 'bug' when 'feature' then 'feature' else 'task' end;
  insert into public.ops_tickets (title, body, kind, priority, source_feedback_id)
  values (left(coalesce(nullif(trim(fb.content), ''), '(無題)'), 200), fb.content, t_kind,
          case when t_kind = 'bug' then 1 else 2 end, fb.id)
  returning id into new_id;
  update public.feedback set status = 'in_progress' where id = p_feedback_id and status = 'open';
  return new_id;
end;
$$;
grant execute on function public.admin_ticket_from_feedback(uuid) to authenticated;


-- ############################################################
-- 61. supabase_admin_growth.sql — 継続率
-- ############################################################
-- 📈 運営ダッシュボード — 成長・継続率の集計（admin_metrics の上に乗る）。
-- ※ 先に supabase_admin_metrics.sql を適用すること（_require_admin 依存）。
-- 冪等（CREATE OR REPLACE）。データが無い間は 0 / 空配列を返す（壊れない）。

-- コホート継続率（D1/D7/D30）＋ 新規有料の月次推移 ＋ 解約数。
--   - 継続率は analytics_events から: 各ユーザーの初回イベント日を基準に、
--     N 日後以降にも活動があったユーザーの割合（「N日後も残っている率」）。
--     分母は「初回から N 日以上経過したユーザー」（評価機会のある人だけ）。
--   - 新規有料は subscriptions.created_at の月次件数。
create or replace function public.admin_growth()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare result jsonb;
begin
  perform public._require_admin();

  with firsts as (
    select user_id, min(created_at) as f
    from public.analytics_events
    group by user_id
  ),
  ret as (
    select
      count(*) filter (where f <= now() - interval '1 day')  as den1,
      count(*) filter (where f <= now() - interval '1 day' and exists (
        select 1 from public.analytics_events e
        where e.user_id = firsts.user_id and e.created_at >= firsts.f + interval '1 day')) as num1,
      count(*) filter (where f <= now() - interval '7 day')  as den7,
      count(*) filter (where f <= now() - interval '7 day' and exists (
        select 1 from public.analytics_events e
        where e.user_id = firsts.user_id and e.created_at >= firsts.f + interval '7 day')) as num7,
      count(*) filter (where f <= now() - interval '30 day') as den30,
      count(*) filter (where f <= now() - interval '30 day' and exists (
        select 1 from public.analytics_events e
        where e.user_id = firsts.user_id and e.created_at >= firsts.f + interval '30 day')) as num30
    from firsts
  ),
  paid_series as (
    select to_char(date_trunc('month', created_at), 'YYYY-MM') as m, count(*)::int as c
    from public.subscriptions
    group by 1
    order by 1 desc
    limit 12
  )
  select jsonb_build_object(
    'retention', (select jsonb_build_object(
      'd1_num', num1, 'd1_den', den1,
      'd7_num', num7, 'd7_den', den7,
      'd30_num', num30, 'd30_den', den30) from ret),
    'paid_new_by_month', coalesce((
      select jsonb_agg(jsonb_build_object('month', m, 'count', c) order by m) from paid_series
    ), '[]'::jsonb),
    'subs_total', (select count(*) from public.subscriptions),
    'subs_active', (select count(*) from public.subscriptions where status = 'active'),
    'subs_canceled', (select count(*) from public.subscriptions where status is not null and status <> 'active'),
    -- 当月に獲得した有料数（CAC 計算の分母に使う）。
    'paid_new_this_month', (
      select count(*) from public.subscriptions
      where created_at >= date_trunc('month', now())
    )
  ) into result;
  return result;
end;
$$;
grant execute on function public.admin_growth() to authenticated;


-- ############################################################
-- 62. supabase_admin_exclude_admins.sql — 自分の利用を数えない
-- ############################################################
-- 🧹 運営ダッシュボードの集計から「管理者（app_admins）」を除外する。
--
-- 創業者/運営者が自分でアプリを使う（テスト・ドッグフーディング）と、ユーザー数・
-- アクティブ・課金・継続率が水増しされる。顧客指標から自分（チーム）を外すのは
-- 標準的な運用。supabase_admin_metrics.sql / supabase_admin_growth.sql の集計
-- 関数を「app_admins を除外する版」で create or replace する（後勝ち・冪等）。
--
-- ※ 先に supabase_admin_metrics.sql と supabase_admin_growth.sql を適用済みであること。

-- ① 概況スナップショット（管理者除外）
create or replace function public.admin_overview()
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object(
    'users_total',   (select count(*) from auth.users u where u.id not in (select user_id from public.app_admins)),
    'new_users_7d',  (select count(*) from auth.users u where u.created_at > now() - interval '7 days' and u.id not in (select user_id from public.app_admins)),
    'new_users_30d', (select count(*) from auth.users u where u.created_at > now() - interval '30 days' and u.id not in (select user_id from public.app_admins)),
    'dau', (select count(distinct user_id) from public.analytics_events where created_at > now() - interval '1 day'  and user_id not in (select user_id from public.app_admins)),
    'wau', (select count(distinct user_id) from public.analytics_events where created_at > now() - interval '7 days' and user_id not in (select user_id from public.app_admins)),
    'mau', (select count(distinct user_id) from public.analytics_events where created_at > now() - interval '30 days' and user_id not in (select user_id from public.app_admins)),
    'books_total',   (select count(*) from public.books      where user_id not in (select user_id from public.app_admins)),
    'memos_total',   (select count(*) from public.book_memos where user_id not in (select user_id from public.app_admins)),
    'actions_total', (select count(*) from public.actions    where user_id not in (select user_id from public.app_admins)),
    'actions_done',  (select count(*) from public.actions    where done = true and user_id not in (select user_id from public.app_admins)),
    'subs_active',   (select count(*) from public.subscriptions where status = 'active' and user_id not in (select user_id from public.app_admins)),
    'feedback_open', (select count(*) from public.feedback where status = 'open' and (user_id is null or user_id not in (select user_id from public.app_admins)))
  ) into result;
  return result;
end; $$;
grant execute on function public.admin_overview() to authenticated;

-- ② アクティブ/新規本の日次推移（管理者除外）
create or replace function public.admin_active_series(p_days int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb; n int;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_days, 30), 180));
  with days as (
    select generate_series(current_date - (n - 1), current_date, interval '1 day')::date as d
  ),
  act as (
    select created_at::date as d, count(distinct user_id) as c
    from public.analytics_events
    where created_at >= current_date - (n - 1) and user_id not in (select user_id from public.app_admins)
    group by 1
  ),
  bk as (
    select created_at::date as d, count(*) as c
    from public.analytics_events
    where event = 'book_added' and created_at >= current_date - (n - 1) and user_id not in (select user_id from public.app_admins)
    group by 1
  )
  select jsonb_agg(jsonb_build_object('d', to_char(days.d, 'MM/DD'), 'active', coalesce(act.c, 0), 'new_books', coalesce(bk.c, 0)) order by days.d)
  into result
  from days left join act on act.d = days.d left join bk on bk.d = days.d;
  return coalesce(result, '[]'::jsonb);
end; $$;
grant execute on function public.admin_active_series(int) to authenticated;

-- ③ 機能別の利用状況（管理者除外）
create or replace function public.admin_feature_usage(p_days int default 30)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb; n int;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_days, 30), 365));
  select jsonb_build_object(
    'events', coalesce((
      select jsonb_object_agg(event, c) from (
        select event, count(*) c from public.analytics_events
        where created_at >= now() - (n || ' days')::interval and user_id not in (select user_id from public.app_admins)
        group by event order by count(*) desc) t), '{}'::jsonb),
    'ai_features', coalesce((
      select jsonb_object_agg(f, c) from (
        select coalesce(props->>'feature', '?') f, count(*) c from public.analytics_events
        where event = 'ai_used' and created_at >= now() - (n || ' days')::interval and user_id not in (select user_id from public.app_admins)
        group by 1 order by count(*) desc) t), '{}'::jsonb),
    'book_via', coalesce((
      select jsonb_object_agg(v, c) from (
        select coalesce(props->>'via', '?') v, count(*) c from public.analytics_events
        where event = 'book_added' and created_at >= now() - (n || ' days')::interval and user_id not in (select user_id from public.app_admins)
        group by 1 order by count(*) desc) t), '{}'::jsonb)
  ) into result;
  return result;
end; $$;
grant execute on function public.admin_feature_usage(int) to authenticated;

-- ④ AI コスト（管理者除外）
create or replace function public.admin_ai_usage(p_months int default 6)
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb; n int;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_months, 6), 36));
  select coalesce(jsonb_agg(jsonb_build_object('month', period_month, 'calls', total_calls, 'users', users) order by period_month desc), '[]'::jsonb)
  into result
  from (
    select period_month, sum(calls)::int as total_calls, count(*)::int as users
    from public.ai_usage
    where user_id not in (select user_id from public.app_admins)
    group by period_month order by period_month desc limit n
  ) t;
  return result;
end; $$;
grant execute on function public.admin_ai_usage(int) to authenticated;

-- ⑤ 売上 / 課金（管理者除外）
create or replace function public.admin_revenue()
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object(
    'active', (select count(*) from public.subscriptions where status = 'active' and user_id not in (select user_id from public.app_admins)),
    'by_status', coalesce((
      select jsonb_object_agg(coalesce(status, '?'), c)
      from (select status, count(*) c from public.subscriptions where user_id not in (select user_id from public.app_admins) group by status) t), '{}'::jsonb),
    'expiring_30d', (
      select count(*) from public.subscriptions
      where status = 'active' and current_period_end is not null
        and current_period_end < now() + interval '30 days'
        and user_id not in (select user_id from public.app_admins))
  ) into result;
  return result;
end; $$;
grant execute on function public.admin_revenue() to authenticated;

-- ⑥ 成長 / 継続率（管理者除外）
create or replace function public.admin_growth()
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  perform public._require_admin();
  with firsts as (
    select user_id, min(created_at) as f
    from public.analytics_events
    where user_id not in (select user_id from public.app_admins)
    group by user_id
  ),
  ret as (
    select
      count(*) filter (where f <= now() - interval '1 day')  as den1,
      count(*) filter (where f <= now() - interval '1 day' and exists (
        select 1 from public.analytics_events e where e.user_id = firsts.user_id and e.created_at >= firsts.f + interval '1 day')) as num1,
      count(*) filter (where f <= now() - interval '7 day')  as den7,
      count(*) filter (where f <= now() - interval '7 day' and exists (
        select 1 from public.analytics_events e where e.user_id = firsts.user_id and e.created_at >= firsts.f + interval '7 day')) as num7,
      count(*) filter (where f <= now() - interval '30 day') as den30,
      count(*) filter (where f <= now() - interval '30 day' and exists (
        select 1 from public.analytics_events e where e.user_id = firsts.user_id and e.created_at >= firsts.f + interval '30 day')) as num30
    from firsts
  ),
  paid_series as (
    select to_char(date_trunc('month', created_at), 'YYYY-MM') as m, count(*)::int as c
    from public.subscriptions
    where user_id not in (select user_id from public.app_admins)
    group by 1 order by 1 desc limit 12
  )
  select jsonb_build_object(
    'retention', (select jsonb_build_object('d1_num', num1, 'd1_den', den1, 'd7_num', num7, 'd7_den', den7, 'd30_num', num30, 'd30_den', den30) from ret),
    'paid_new_by_month', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'count', c) order by m) from paid_series), '[]'::jsonb),
    'subs_total', (select count(*) from public.subscriptions where user_id not in (select user_id from public.app_admins)),
    'subs_active', (select count(*) from public.subscriptions where status = 'active' and user_id not in (select user_id from public.app_admins)),
    'subs_canceled', (select count(*) from public.subscriptions where status is not null and status <> 'active' and user_id not in (select user_id from public.app_admins)),
    'paid_new_this_month', (select count(*) from public.subscriptions where created_at >= date_trunc('month', now()) and user_id not in (select user_id from public.app_admins))
  ) into result;
  return result;
end; $$;
grant execute on function public.admin_growth() to authenticated;


-- ############################################################
-- 63. supabase_admin_members_tasks.sql — 会員の内訳・売上
-- ############################################################
-- 🧩 操縦席の強化: ①会員内訳（有料/無料期間/解約の分離）②日次タスク。
-- ※ 先に supabase_admin_metrics.sql / _ops / _growth / _exclude_admins を適用済みであること。
-- 冪等。

-- ── ① subscriptions に「無料期間」を区別する period_type を追加 ──────────────
-- RevenueCat / App Store の period_type を保持する想定:
--   'trial' = 無料期間（売上0）、'normal'（または null）・'intro'（有料の初回価格＝創業メンバー価格「1 年目 ¥9,800」）= 有料。
--   （2026-10-02 に 'intro' を有料へ。RevenueCat の period_type は TRIAL＝無料・INTRO＝有料の初回価格。再適用で反映）
-- Webhook（RevenueCat→subscriptions）がこの列に書けば、ダッシュボードが自動で
-- 有料と無料期間を分離する。未設定（null）は有料(normal)扱い。
alter table public.subscriptions
  add column if not exists period_type text;

-- ── ② 日次タスク（今やるべきことの日次分解） ──────────────────────────────
create table if not exists public.ops_tasks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  due_date   date not null,
  dept       text,                 -- 経営 / マーケ営業 / 開発 / 経理
  title      text not null,
  done       boolean not null default false,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS due_date date;
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS dept text;
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS title text;
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS done boolean not null default false;
ALTER TABLE public.ops_tasks ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
create index if not exists ops_tasks_user_date_idx on public.ops_tasks(user_id, due_date);
alter table public.ops_tasks alter column user_id set default auth.uid();
alter table public.ops_tasks enable row level security;
-- 既存の ops_advisor_messages にも default を補填（user_id 無し insert を許容）。存在時のみ。
do $$ begin
  if to_regclass('public.ops_advisor_messages') is not null then
    alter table public.ops_advisor_messages alter column user_id set default auth.uid();
  end if;
end $$;
drop policy if exists "ops_tasks_all_own" on public.ops_tasks;
create policy "ops_tasks_all_own" on public.ops_tasks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ── ③ 売上 / 課金（会員内訳：有料 / 無料期間 / 解約。管理者除外） ────────────
-- active = 有料（status='active' かつ無料期間でない）→ MRR はこれだけで計算。
-- trial  = 無料期間（status='active' かつ period_type が trial）= 売上0。intro（有料の初回価格）は有料に数える。
-- founding = active のうち period_type='intro'（創業メンバー価格・内訳。2026-10-02 追加。無い古い定義でもアプリは 0 として動く）。
-- canceled = 解約（status が active 以外）→ 会員数に含めない。
create or replace function public.admin_revenue()
returns jsonb language plpgsql security definer set search_path = public as $$
declare result jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object(
    'active', (select count(*) from public.subscriptions
      where status = 'active' and coalesce(period_type, 'normal') <> 'trial'
        and user_id not in (select user_id from public.app_admins)),
    -- founding = 有料のうち、有料の初回価格（period_type 'intro'＝創業メンバー価格「1 年目 ¥9,800」）の人。
    -- active に含まれる（内訳）。ダッシュボードの MRR は、この人数だけ ¥9,800 ÷ 12 で数える（2026-10-02）。
    'founding', (select count(*) from public.subscriptions
      where status = 'active' and period_type = 'intro'
        and user_id not in (select user_id from public.app_admins)),
    'trial', (select count(*) from public.subscriptions
      where status = 'active' and coalesce(period_type, 'normal') = 'trial'
        and user_id not in (select user_id from public.app_admins)),
    'canceled', (select count(*) from public.subscriptions
      where status is not null and status <> 'active'
        and user_id not in (select user_id from public.app_admins)),
    'by_status', coalesce((select jsonb_object_agg(coalesce(status, '?'), c)
      from (select status, count(*) c from public.subscriptions
        where user_id not in (select user_id from public.app_admins) group by status) t), '{}'::jsonb),
    'expiring_30d', (select count(*) from public.subscriptions
      where status = 'active' and coalesce(period_type, 'normal') <> 'trial'
        and current_period_end is not null and current_period_end < now() + interval '30 days'
        and user_id not in (select user_id from public.app_admins))
  ) into result;
  return result;
end; $$;
grant execute on function public.admin_revenue() to authenticated;


-- ############################################################
-- 64. supabase_ops_advisor.sql — 参謀の会話
-- ############################################################
-- 🧠 AI 参謀（作戦会議）の会話履歴 — 運営ダッシュボードの対話相談役。
--
-- 元帥（運営者）と AI 参謀の対話を時系列で保存する。RLS は本人のみ（自分の行を
-- insert / select / delete 可）。クライアントから直接読み書きする（DEFINER RPC 不要）。
-- 運営ダッシュボードは管理者しか開けないので実質管理者専用だが、RLS 自体は
-- 「自分の行のみ」で十分（他人の会話は見えない）。冪等（DROP POLICY IF EXISTS）。

create table if not exists public.ops_advisor_messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant')),
  content    text not null,
  created_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_advisor_messages ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ops_advisor_messages ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.ops_advisor_messages ADD COLUMN IF NOT EXISTS role text check (role in ('user', 'assistant'));
ALTER TABLE public.ops_advisor_messages ADD COLUMN IF NOT EXISTS content text;
ALTER TABLE public.ops_advisor_messages ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
-- 既存テーブル向け: user_id を入れずに insert できるよう default を補填（冪等）。
alter table public.ops_advisor_messages alter column user_id set default auth.uid();

create index if not exists ops_advisor_messages_user_idx
  on public.ops_advisor_messages(user_id, created_at);

alter table public.ops_advisor_messages enable row level security;

drop policy if exists "ops_advisor_select_own" on public.ops_advisor_messages;
create policy "ops_advisor_select_own" on public.ops_advisor_messages
  for select using (auth.uid() = user_id);

drop policy if exists "ops_advisor_insert_own" on public.ops_advisor_messages;
create policy "ops_advisor_insert_own" on public.ops_advisor_messages
  for insert with check (auth.uid() = user_id);

drop policy if exists "ops_advisor_delete_own" on public.ops_advisor_messages;
create policy "ops_advisor_delete_own" on public.ops_advisor_messages
  for delete using (auth.uid() = user_id);


-- ############################################################
-- 65. supabase_ops_floor.sql — 作戦司令室の報告
-- ############################################################
-- 🏢 作戦司令室（社員フロア）の報告ログ — AI 企業の「記憶」。
-- 各社員（member_id）の報告と CEO室の統合ブリーフ（member_id='__integration__'）を
-- 追記していく。最新行 = その社員の現在の状態、過去行 = 履歴。
-- 管理者（元帥）本人の行のみ RLS で読み書き可（他人は一切見えない）。
-- さらに is_app_admin() ゲートで「管理者以外は自分の行すら作れない」ようにする
-- （UI 入口は AdminDashboard 内だが、anon キー + 自分の JWT で直接 INSERT する
--  ストレージ濫用ベクトルをテーブル側でも封じる = UI とテーブルの二層ゲート）。
-- 未適用でもクライアントは localStorage にフォールバックするため機能は壊れない。
--
-- 依存: supabase_admin_metrics.sql（is_app_admin() 関数）を先に適用すること。
-- 冪等（IF NOT EXISTS / DROP POLICY IF EXISTS）。

create table if not exists public.ops_floor_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  member_id text not null,          -- aiCompany.js の社員 id、または '__integration__'
  kind text not null default 'report',  -- 'report' | 'integration'
  status text,                      -- フロア表示用の一言（integration は null）
  body text,                        -- 成果物 / 統合ブリーフ本体（Markdown）
  created_at timestamptz not null default now(),
  constraint ops_floor_reports_member_len check (char_length(member_id) <= 64),
  constraint ops_floor_reports_status_len check (status is null or char_length(status) <= 120),
  constraint ops_floor_reports_body_len check (body is null or char_length(body) <= 8000)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_floor_reports ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ops_floor_reports ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.ops_floor_reports ADD COLUMN IF NOT EXISTS member_id text;
ALTER TABLE public.ops_floor_reports ADD COLUMN IF NOT EXISTS kind text not null default 'report';
ALTER TABLE public.ops_floor_reports ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.ops_floor_reports ADD COLUMN IF NOT EXISTS body text;
ALTER TABLE public.ops_floor_reports ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();

alter table public.ops_floor_reports enable row level security;

drop policy if exists ofr_all on public.ops_floor_reports;
create policy ofr_all on public.ops_floor_reports
  for all to authenticated
  using (auth.uid() = user_id and public.is_app_admin())
  with check (auth.uid() = user_id and public.is_app_admin());

-- 最新行・履歴の取得を速くする（user × member × 新しい順）。
create index if not exists ops_floor_reports_user_member_idx
  on public.ops_floor_reports (user_id, member_id, created_at desc);


-- ############################################################
-- 66. supabase_ops_sales_metrics.sql — 営業の週の数字
-- ############################################################
-- 📣 営業ウィークリー計測 — 営業戦略（company/sales-strategy-2026-2027.md §7）の
-- 週次KPI（新規課金/インストール/LPクリック/note PV/Xプロフクリック）を記録する。
-- App Store Connect / note / X アナリティクスの数字は自動取得できないため、
-- 週次レビュー（日曜）に操縦席の 📣 営業タブから手入力する。
-- RLS は ops_floor_reports と同じ二層ゲート（本人 AND is_app_admin()）。
-- 依存: supabase_admin_metrics.sql（is_app_admin()）。冪等。

create table if not exists public.ops_sales_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,              -- その週の月曜日
  new_paid integer,                      -- 新規課金者数
  installs integer,                      -- App インストール数
  lp_clicks integer,                     -- LP クリック（UTM 集計）
  note_pv integer,                       -- note 週間PV
  x_profile_clicks integer,              -- X プロフィールクリック
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start),
  constraint osm_memo_len check (memo is null or char_length(memo) <= 500)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS week_start date;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS new_paid integer;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS installs integer;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS lp_clicks integer;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS note_pv integer;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS x_profile_clicks integer;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS memo text;
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.ops_sales_metrics ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();
DO $bundle_uq$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS ops_sales_metrics_user_id_week_start_bundle_uq ON public.ops_sales_metrics (user_id, week_start); EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ops_sales_metrics_user_id_week_start_bundle_uq: 重なった行があるので一意の索引を作れませんでした（重なりを整理してから流し直してください）'; END $bundle_uq$;

alter table public.ops_sales_metrics enable row level security;

drop policy if exists osm_all on public.ops_sales_metrics;
create policy osm_all on public.ops_sales_metrics
  for all to authenticated
  using (auth.uid() = user_id and public.is_app_admin())
  with check (auth.uid() = user_id and public.is_app_admin());

create index if not exists ops_sales_metrics_user_week_idx
  on public.ops_sales_metrics (user_id, week_start desc);


-- ############################################################
-- 67. supabase_admin_launch_kpis.sql — ローンチの 4 つの数字
-- ############################################################
-- 🚀 ローンチの 4 つの数字（2026-10-02 オーナー承認・2026 年 11 月ローンチ）— 運営ダッシュボード用の集計。
--
-- ※ 依存: 先に supabase_admin_metrics.sql を適用すること（app_admins / _require_admin）。
--    あわせて supabase_analytics_events.sql（analytics_events）と supabase_chat_messages.sql
--    （chat_messages）が適用済みであること（どちらも本番では適用済みのはず）。
--    7 日間無料 → 有料 は supabase_subscription_events.sql（契約の履歴）が無いと「データなし」を返す
--    （この関数は表の有無を見てから読むので、順番が逆でも壊れない）。
-- 冪等（CREATE OR REPLACE）。管理者（app_admins）は全部の数字から除く。
--
-- 4 つの数字（定義と読み方は docs/launch-kpis.md）:
--   ① 初日に相談を体験した人の割合 = 登録から 24 時間以内に相談を送った人 ÷ 登録から 24 時間たった人
--      相談の証拠: chat_messages の role='user'（AI の答えを受けた相談）。
--      補助（あれば）: analytics_events の first_consult_sent / brain_memo_answer / brain_lookup_local /
--      ai_used(feature=brain)（メモが答える相談・メモで本を見つけた相談は chat_messages に残らないため）。
--   ② 7 日でメモ 10 件の割合 = 登録から 7 日以内にメモが 10 件以上になった人 ÷ 登録から 7 日たった人
--      数えるのは book_memos.created_at が [登録, 登録+7 日) のメモ。取り込み（ブクログ等）のメモは
--      元の日付で入るので、登録より前の日付のメモは「7 日以内に import_done がある人」だけ数える。
--      補助（あれば）: analytics_events の memos_reached_10（7 日以内）。
--   ③ 30 日後も使っている割合 = 登録から 30〜37 日目（30 日後からの 1 週間）に 1 回でも使った人 ÷ 登録から 37 日たった人
--      使った証拠: analytics_events（何でも）/ book_memos / chat_messages / actions の作成。
--      2026-10-10 から、ほかにも: 読む（集中モード）の reading_sessions.started_at・行動の完了 actions.completed_at。
--      表・列が無い DB ではその証拠だけ数えない（to_regclass / information_schema で確かめてから動的 SQL で読む）。**再適用が要る**。
--      book_memos.last_recalled_at は数えない（思い出しの通知を送っただけでも書かれ、本人が開いていなくても
--      「使っている」に入ってしまうため・2026-10-10）。
--   ④ 7 日間無料 → 有料の割合 = 無料期間を始めて 8 日たった人のうち、有料に進んだ人
--      無料期間の始まり: subscription_events の period_type が trial の最初の行。
--      （'intro' は有料の初回価格＝創業メンバー価格「1 年目 ¥9,800」で、無料期間ではない。分母にも分子の
--       「無料期間の始まり」にも数えない・2026-10-02。再適用で反映）
--      有料に進んだ: その後の行で（period_type='normal' かつ status='active'）または is_trial_conversion。
--      8 日 = 7 日間＋更新の処理の 1 日。サンドボックスは除く。
--
-- 週ごと: 登録した週（日本時間の月曜はじまり）で分け、各数字の 分子 / 分母 / 判定待ち（まだ日数がたっていない人）。
-- 全体: 「直近 30 日に結果が決まった人」。数字ごとに決まるまでの日数が違うので、登録日の範囲がずれる:
--   ① 登録が 31〜1 日前 ② 37〜7 日前 ③ 67〜37 日前 ④ 無料期間を始めたのが 38〜8 日前。範囲（from / to）も返す。
--
-- 返り値（jsonb）:
--   { generated_at, weeks, sources: { trial_history, trial_rows },
--     totals: { first_consult|memos10|d30|trial_paid: { num, den, pending, from, to } },
--     cohorts: [ { week: 'YYYY-MM-DD', signups,
--                  first_consult|memos10|d30: { num, den, pending },
--                  trial_paid: { started, num, den, pending } } ]   ← 新しい週が先 }

create or replace function public.admin_launch_kpis(p_weeks int default 8)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
  v_now timestamptz := now();
  v_week0 date;                 -- いちばん古い週の月曜（日本時間）
  v_base_from timestamptz;      -- 集計に入れる登録の下限（週の表と「全体」の両方をまかなう）
  v_has_trials boolean := to_regclass('public.subscription_events') is not null;
  v_trials jsonb := '{}'::jsonb; -- user_id → { t: 無料期間を始めた時刻, c: 有料に進んだ時刻 }
  v_trial_rows int := 0;
  v_more_use jsonb := '{}'::jsonb; -- user_id → true（③ の追加の証拠が 30〜37 日目にある人・2026-10-10）
  v_more_sql text := '';
  v_totals jsonb;
  v_cohorts jsonb;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_weeks, 8), 26));
  v_week0 := (date_trunc('week', v_now at time zone 'Asia/Tokyo'))::date - (n - 1) * 7;
  v_base_from := least(v_week0::timestamp at time zone 'Asia/Tokyo', v_now - interval '67 days');

  -- ④ の材料。表が無い DB でも関数が壊れないよう、表があるときだけ動的 SQL で読む。
  if v_has_trials then
    execute $q$
      with starts as (
        select e.user_id, min(e.event_at) as trial_at
        from public.subscription_events e
        where e.period_type = 'trial'
          and coalesce(e.environment, 'production') <> 'sandbox'
          and e.user_id not in (select user_id from public.app_admins)
        group by e.user_id
      ),
      conv as (
        select s.user_id, s.trial_at, (
          select min(e.event_at) from public.subscription_events e
          where e.user_id = s.user_id
            and e.event_at > s.trial_at
            and coalesce(e.environment, 'production') <> 'sandbox'
            and ((e.period_type = 'normal' and e.status = 'active') or e.is_trial_conversion is true)
        ) as conv_at
        from starts s
      )
      select
        coalesce(jsonb_object_agg(user_id::text, jsonb_build_object('t', trial_at, 'c', conv_at)), '{}'::jsonb),
        (select count(*)::int from public.subscription_events)
      from conv
    $q$ into v_trials, v_trial_rows;
  end if;

  -- ③ の追加の証拠（2026-10-10）。表・列があるものだけを or でつなぎ、動的 SQL で読む。
  if to_regclass('public.reading_sessions') is not null then
    v_more_sql := v_more_sql || ' or exists (select 1 from public.reading_sessions r where r.user_id = u.id'
      || ' and r.started_at >= u.created_at + interval ''30 days'' and r.started_at < u.created_at + interval ''37 days'')';
  end if;
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'actions' and column_name = 'completed_at') then
    v_more_sql := v_more_sql || ' or exists (select 1 from public.actions a where a.user_id = u.id'
      || ' and a.completed_at >= u.created_at + interval ''30 days'' and a.completed_at < u.created_at + interval ''37 days'')';
  end if;
  -- book_memos.last_recalled_at は数えない（通知を送っただけでも書かれる＝本人が使ったとは限らない・2026-10-10）。
  if v_more_sql <> '' then
    execute 'select coalesce(jsonb_object_agg(u.id::text, true), ''{}''::jsonb) from auth.users u'
      || ' where u.created_at >= $1 and u.id not in (select user_id from public.app_admins)'
      || ' and (false' || v_more_sql || ')'
      into v_more_use using v_base_from;
  end if;

  with base as (
    select u.id, u.created_at as s,
           (date_trunc('week', u.created_at at time zone 'Asia/Tokyo'))::date as wk
    from auth.users u
    where u.created_at >= v_base_from
      and u.id not in (select user_id from public.app_admins)
  ),
  flags as (
    select
      b.id, b.s, b.wk,
      -- ① 初日に相談
      (b.s <= v_now - interval '1 day') as e_consult,
      (
        exists (select 1 from public.chat_messages c
                where c.user_id = b.id and c.role = 'user'
                  and c.created_at >= b.s and c.created_at < b.s + interval '1 day')
        or exists (select 1 from public.analytics_events e
                   where e.user_id = b.id
                     and e.created_at >= b.s and e.created_at < b.s + interval '1 day'
                     and (e.event in ('first_consult_sent', 'brain_memo_answer', 'brain_lookup_local')
                          or (e.event = 'ai_used' and e.props->>'feature' = 'brain')))
      ) as h_consult,
      -- ② 7 日でメモ 10 件
      (b.s <= v_now - interval '7 days') as e_memo,
      (
        (select count(*) from (
           select 1 from public.book_memos m
           where m.user_id = b.id
             and m.created_at < b.s + interval '7 days'
             and (m.created_at >= b.s or exists (
                   select 1 from public.analytics_events e
                   where e.user_id = b.id and e.event = 'import_done'
                     and e.created_at >= b.s and e.created_at < b.s + interval '7 days'))
           limit 10) z) >= 10
        or exists (select 1 from public.analytics_events e
                   where e.user_id = b.id and e.event = 'memos_reached_10'
                     and e.created_at >= b.s and e.created_at < b.s + interval '7 days')
      ) as h_memo,
      -- ③ 30 日後も使っている（30〜37 日目）
      (b.s <= v_now - interval '37 days') as e_d30,
      (
        exists (select 1 from public.analytics_events e
                where e.user_id = b.id
                  and e.created_at >= b.s + interval '30 days' and e.created_at < b.s + interval '37 days')
        or exists (select 1 from public.book_memos m
                   where m.user_id = b.id
                     and m.created_at >= b.s + interval '30 days' and m.created_at < b.s + interval '37 days')
        or exists (select 1 from public.chat_messages c
                   where c.user_id = b.id
                     and c.created_at >= b.s + interval '30 days' and c.created_at < b.s + interval '37 days')
        or exists (select 1 from public.actions a
                   where a.user_id = b.id
                     and a.created_at >= b.s + interval '30 days' and a.created_at < b.s + interval '37 days')
        or (v_more_use ? (b.id::text))   -- 読む・行動の完了・思い出し（2026-10-10）
      ) as h_d30,
      -- ④ 7 日間無料 → 有料
      ((v_trials -> (b.id::text)) ->> 't')::timestamptz as trial_at,
      ((v_trials -> (b.id::text)) ->> 'c')::timestamptz as conv_at
    from base b
  ),
  weeks as (
    select (v_week0 + i * 7) as wk from generate_series(0, n - 1) as i
  ),
  coh as (
    select
      w.wk,
      count(f.id) as signups,
      count(f.id) filter (where f.e_consult) as c_den,
      count(f.id) filter (where f.e_consult and f.h_consult) as c_num,
      count(f.id) filter (where f.e_memo) as m_den,
      count(f.id) filter (where f.e_memo and f.h_memo) as m_num,
      count(f.id) filter (where f.e_d30) as r_den,
      count(f.id) filter (where f.e_d30 and f.h_d30) as r_num,
      count(f.id) filter (where f.trial_at is not null) as t_started,
      count(f.id) filter (where f.trial_at is not null and f.trial_at <= v_now - interval '8 days') as t_den,
      count(f.id) filter (where f.trial_at is not null and f.trial_at <= v_now - interval '8 days' and f.conv_at is not null) as t_num
    from weeks w
    left join flags f on f.wk = w.wk
    group by w.wk
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'week', to_char(coh.wk, 'YYYY-MM-DD'),
      'signups', coh.signups,
      'first_consult', jsonb_build_object('num', coh.c_num, 'den', coh.c_den, 'pending', coh.signups - coh.c_den),
      'memos10',       jsonb_build_object('num', coh.m_num, 'den', coh.m_den, 'pending', coh.signups - coh.m_den),
      'd30',           jsonb_build_object('num', coh.r_num, 'den', coh.r_den, 'pending', coh.signups - coh.r_den),
      'trial_paid',    jsonb_build_object('started', coh.t_started, 'num', coh.t_num, 'den', coh.t_den, 'pending', coh.t_started - coh.t_den)
    ) order by coh.wk desc), '[]'::jsonb),
    jsonb_build_object(
      'first_consult', (select jsonb_build_object(
          'num', count(*) filter (where f.h_consult), 'den', count(*),
          'pending', (select count(*) from flags g where not g.e_consult),
          'from', to_char((v_now - interval '31 days') at time zone 'Asia/Tokyo', 'YYYY-MM-DD'),
          'to',   to_char((v_now - interval '1 day')  at time zone 'Asia/Tokyo', 'YYYY-MM-DD'))
        from flags f where f.s >= v_now - interval '31 days' and f.s < v_now - interval '1 day'),
      'memos10', (select jsonb_build_object(
          'num', count(*) filter (where f.h_memo), 'den', count(*),
          'pending', (select count(*) from flags g where not g.e_memo),
          'from', to_char((v_now - interval '37 days') at time zone 'Asia/Tokyo', 'YYYY-MM-DD'),
          'to',   to_char((v_now - interval '7 days')  at time zone 'Asia/Tokyo', 'YYYY-MM-DD'))
        from flags f where f.s >= v_now - interval '37 days' and f.s < v_now - interval '7 days'),
      'd30', (select jsonb_build_object(
          'num', count(*) filter (where f.h_d30), 'den', count(*),
          'pending', (select count(*) from flags g where not g.e_d30 and g.s >= v_now - interval '67 days'),
          'from', to_char((v_now - interval '67 days') at time zone 'Asia/Tokyo', 'YYYY-MM-DD'),
          'to',   to_char((v_now - interval '37 days') at time zone 'Asia/Tokyo', 'YYYY-MM-DD'))
        from flags f where f.s >= v_now - interval '67 days' and f.s < v_now - interval '37 days'),
      'trial_paid', (select jsonb_build_object(
          'num', count(*) filter (where x.t >= v_now - interval '38 days' and x.t < v_now - interval '8 days' and x.c is not null),
          'den', count(*) filter (where x.t >= v_now - interval '38 days' and x.t < v_now - interval '8 days'),
          'pending', count(*) filter (where x.t >= v_now - interval '8 days'),
          'from', to_char((v_now - interval '38 days') at time zone 'Asia/Tokyo', 'YYYY-MM-DD'),
          'to',   to_char((v_now - interval '8 days')  at time zone 'Asia/Tokyo', 'YYYY-MM-DD'))
        from (select (value->>'t')::timestamptz as t, (value->>'c')::timestamptz as c
              from jsonb_each(v_trials)) x)
    )
  into v_cohorts, v_totals
  from coh;

  return jsonb_build_object(
    'generated_at', v_now,
    'weeks', n,
    'sources', jsonb_build_object(
      'trial_history', v_has_trials,
      'trial_rows', v_trial_rows,
      'trial_starts', (select count(*) from jsonb_object_keys(v_trials))
    ),
    'totals', v_totals,
    'cohorts', v_cohorts
  );
end;
$$;
grant execute on function public.admin_launch_kpis(int) to authenticated;


-- ############################################################
-- 68. supabase_admin_goal.sql — 有料ユーザー 1,000 人の目標・毎週の見直し
-- ############################################################
-- 🎯 2027 年中に有料ユーザー 1,000 人（2026-10-11 オーナー決定）— 運営ダッシュボードの「目標の進み具合」と毎週の見直し。
--
-- ※ 依存（先に流す）: supabase_admin_metrics.sql（app_admins / is_app_admin / _require_admin）・
--    supabase_admin_ops.sql（ops_goals）・supabase_ops_sales_metrics.sql（ops_sales_metrics）。
--    読むだけの表（無くても壊れない＝有無を確かめてから動的 SQL で読む）:
--    subscription_events（契約の履歴）・lp_events（紹介ページの記録）・subscriptions・analytics_events。
-- 冪等（IF NOT EXISTS・CREATE OR REPLACE・DROP POLICY IF EXISTS）。管理者（app_admins）は全部の数から除く。
-- 画面の読み方と毎週の見直しの手順は docs/goal-1000.md。
--
-- 作るもの:
--   ① ops_goals に道しるべ（milestones）と公開日（launch_date）の列 ＋ admin_goal_plan() / admin_set_goal_plan()
--   ② ops_sales_metrics に「App Store のページの表示」（store_page_views）の列（手入力・ストアのページ → 入手の率）
--   ③ ops_weekly_reviews ＝ 毎週の見直しの記録（数字のかたまり＋選んだ打ち手＋メモ）。本人 AND 管理者だけ
--   ④ admin_goal_weekly(p_weeks) ＝ 週ごとの流れ（紹介ページ → 登録 → 7 日間無料 → 有料 → 解約 → 純増）と
--      今の有料・年額・創業メンバーの更新・共有した人

-- ── ① 目標の道しるべ ─────────────────────────────────────────────────────────
alter table if exists public.ops_goals add column if not exists milestones jsonb;
alter table if exists public.ops_goals add column if not exists launch_date date;
do $$ begin
  if to_regclass('public.ops_goals') is not null and not exists (
    select 1 from pg_constraint where conname = 'ops_goals_milestones_check'
  ) then
    alter table public.ops_goals add constraint ops_goals_milestones_check
      check (milestones is null or (jsonb_typeof(milestones) = 'array' and jsonb_array_length(milestones) <= 24
                                    and pg_column_size(milestones) < 4096));
  end if;
end $$;

-- 返り値: { metric, target, deadline, milestones: [{ d: 'YYYY-MM-DD', n }], launch_date } か null（未設定）
create or replace function public.admin_goal_plan()
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare result jsonb;
begin
  perform public._require_admin();
  select jsonb_build_object('metric', metric, 'target', target, 'deadline', deadline,
                            'milestones', milestones, 'launch_date', launch_date, 'updated_at', updated_at)
    into result from public.ops_goals where user_id = auth.uid();
  return result;
end;
$$;
grant execute on function public.admin_goal_plan() to authenticated;

-- 有料ユーザーの目標（人数・期限・道しるべ・公開日）を保存する。metric は paid_users に固定。
create or replace function public.admin_set_goal_plan(
  p_target numeric, p_deadline date, p_milestones jsonb default null, p_launch date default null
)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  perform public._require_admin();
  if p_milestones is not null and (jsonb_typeof(p_milestones) <> 'array' or jsonb_array_length(p_milestones) > 24) then
    raise exception 'invalid milestones';
  end if;
  insert into public.ops_goals (user_id, metric, target, deadline, milestones, launch_date, updated_at)
  values (auth.uid(), 'paid_users', greatest(coalesce(p_target, 0), 0), p_deadline, p_milestones, p_launch, now())
  on conflict (user_id) do update
    set metric = 'paid_users', target = excluded.target, deadline = excluded.deadline,
        milestones = excluded.milestones, launch_date = excluded.launch_date, updated_at = now();
end;
$$;
grant execute on function public.admin_set_goal_plan(numeric, date, jsonb, date) to authenticated;

-- ── ② 手入力の週の数字に「ストアのページの表示」 ─────────────────────────────────
alter table if exists public.ops_sales_metrics add column if not exists store_page_views integer;

-- ── ③ 毎週の見直し ────────────────────────────────────────────────────────────
create table if not exists public.ops_weekly_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,
  numbers jsonb not null default '{}'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  weakest text,
  memo text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, week_start),
  constraint owr_numbers_size check (pg_column_size(numbers) < 4096),
  constraint owr_actions_size check (pg_column_size(actions) < 4096),
  constraint owr_weakest_len check (weakest is null or char_length(weakest) <= 40),
  constraint owr_memo_len check (memo is null or char_length(memo) <= 1000)
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS week_start date;
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS numbers jsonb not null default '{}'::jsonb;
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS actions jsonb not null default '[]'::jsonb;
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS weakest text;
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS memo text;
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.ops_weekly_reviews ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();
DO $bundle_uq$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS ops_weekly_reviews_user_id_week_start_bundle_uq ON public.ops_weekly_reviews (user_id, week_start); EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'ops_weekly_reviews_user_id_week_start_bundle_uq: 重なった行があるので一意の索引を作れませんでした（重なりを整理してから流し直してください）'; END $bundle_uq$;

alter table public.ops_weekly_reviews enable row level security;

drop policy if exists owr_all on public.ops_weekly_reviews;
create policy owr_all on public.ops_weekly_reviews
  for all to authenticated
  using (auth.uid() = user_id and public.is_app_admin())
  with check (auth.uid() = user_id and public.is_app_admin());

create index if not exists ops_weekly_reviews_user_week_idx
  on public.ops_weekly_reviews (user_id, week_start desc);

-- ── ④ 週ごとの流れ ────────────────────────────────────────────────────────────
-- 週は日本時間の月曜はじまり。新しい週が先。
-- 有料（paid）: 契約の履歴の 1 行が status が active / past_due で、7 日間無料（period_type='trial'）でないもの
--   （is_trial_conversion の行も有料）。'intro'（創業メンバー価格）は有料。
-- 新規の有料: 人ごとの履歴で「有料でない → 有料」に変わった行（解約から戻った人も入る）。
-- 解約: 「有料 → status が canceled」に変わった行（7 日間無料のまま終わった人は入れない）。
-- 年額: product_id に annual / year が入る（App Store の orime_annual）。Stripe の price_… は月額に数える。
-- 週の終わりの有料（paid_end）: その週の終わりより前の最後の行が有料の人。
-- サンドボックス（TestFlight・審査）は除く。
-- 返り値（jsonb）:
--   { generated_at, weeks, sources: { subscription_events, lp_events, subscriptions },
--     now: { paid, paid_annual, trial }, founding: { count, renew_from, renew_to, by_month: { 'YYYY-MM': n } },
--     share_users_28d,
--     rows: [ { week, lp_views, lp_views_by_variant, lp_clicks, lp_clicks_by_variant, signups,
--               trial_starts, trial_paid: { num, den, pending },
--               new_paid, new_paid_annual, churned, churned_annual, paid_end, paid_annual_end } ] }
--   （月額＝全体 − 年額。7 日間無料・有料・解約の数は、契約の履歴が無ければ null）
create or replace function public.admin_goal_weekly(p_weeks int default 12)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
  v_now timestamptz := now();
  v_week0 date;
  v_from timestamptz;
  v_has_ev boolean := to_regclass('public.subscription_events') is not null;
  v_has_lp boolean := to_regclass('public.lp_events') is not null;
  v_has_subs boolean := to_regclass('public.subscriptions') is not null;
  v_has_period boolean := exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'period_type');
  v_weeks jsonb := '[]'::jsonb;  -- [{ week, from, to }]
  v_lp jsonb := '{}'::jsonb;     -- week → { views, views_by, clicks, clicks_by }
  v_subs jsonb := '{}'::jsonb;   -- week → { trial_starts, trial_num, trial_den, trial_pending, new_*, churned_*, paid_end, paid_annual_end }
  v_signups jsonb := '{}'::jsonb;
  v_now_paid jsonb := jsonb_build_object('paid', 0, 'paid_annual', 0, 'trial', 0);
  v_founding jsonb := jsonb_build_object('count', 0, 'renew_from', null, 'renew_to', null, 'by_month', '{}'::jsonb);
  v_share int := 0;
  v_rows jsonb;
  v_trial_expr text;
begin
  perform public._require_admin();
  n := greatest(1, least(coalesce(p_weeks, 12), 26));
  v_week0 := (date_trunc('week', v_now at time zone 'Asia/Tokyo'))::date - (n - 1) * 7;
  v_from := v_week0::timestamp at time zone 'Asia/Tokyo';

  select coalesce(jsonb_agg(jsonb_build_object(
           'week', to_char(w, 'YYYY-MM-DD'),
           'from', (w::timestamp at time zone 'Asia/Tokyo'),
           'to', ((w + 7)::timestamp at time zone 'Asia/Tokyo')) order by w), '[]'::jsonb)
    into v_weeks
  from (select (v_week0 + i * 7) as w from generate_series(0, n - 1) as i) x;

  -- 登録（管理者を除く）
  select coalesce(jsonb_object_agg(wk, c), '{}'::jsonb) into v_signups
  from (
    select to_char((date_trunc('week', u.created_at at time zone 'Asia/Tokyo'))::date, 'YYYY-MM-DD') as wk, count(*) as c
    from auth.users u
    where u.created_at >= v_from and u.id not in (select user_id from public.app_admins)
    group by 1
  ) s;

  -- 紹介ページ（訪問＝lp_view のタブの数・押下＝cta_click の回数。variant ごとも）
  if v_has_lp then
    execute $q$
      with e as (
        select to_char((date_trunc('week', created_at at time zone 'Asia/Tokyo'))::date, 'YYYY-MM-DD') as wk,
               event, coalesce(variant, 'none') as v, session_id
        from public.lp_events
        where created_at >= $1 and event in ('lp_view', 'cta_click')
      ),
      per_v as (
        select wk, v,
               count(distinct session_id) filter (where event = 'lp_view') as views,
               count(*) filter (where event = 'cta_click') as clicks
        from e group by wk, v
      ),
      tot as (
        select wk, count(distinct session_id) filter (where event = 'lp_view') as views,
               count(*) filter (where event = 'cta_click') as clicks
        from e group by wk
      )
      select coalesce(jsonb_object_agg(t.wk, jsonb_build_object(
        'views', t.views, 'clicks', t.clicks,
        'views_by', (select coalesce(jsonb_object_agg(p.v, p.views), '{}'::jsonb) from per_v p where p.wk = t.wk),
        'clicks_by', (select coalesce(jsonb_object_agg(p.v, p.clicks), '{}'::jsonb) from per_v p where p.wk = t.wk)
      )), '{}'::jsonb)
      from tot t
    $q$ into v_lp using v_from;
  end if;

  -- 契約の履歴から、7 日間無料・新規の有料・解約・週の終わりの有料
  if v_has_ev then
    execute $q$
      with ev as (
        select e.user_id, e.event_at, e.created_at, e.status, e.period_type,
               ((coalesce(e.status, '') in ('active', 'past_due') and coalesce(e.period_type, 'normal') <> 'trial')
                 or e.is_trial_conversion is true) as paid,
               (coalesce(e.product_id, '') ~* '(annual|year)') as annual
        from public.subscription_events e
        where coalesce(e.environment, 'production') <> 'sandbox'
          and e.user_id not in (select user_id from public.app_admins)
      ),
      seq as (
        select ev.*,
               coalesce(lag(paid) over (partition by user_id order by event_at, created_at), false) as was_paid,
               coalesce(lag(annual) over (partition by user_id order by event_at, created_at), false) as was_annual
        from ev
      ),
      tr as (
        select user_id, min(event_at) as t from ev where period_type = 'trial' group by user_id
      ),
      trc as (
        select tr.user_id, tr.t,
               (select min(x.event_at) from ev x where x.user_id = tr.user_id and x.event_at > tr.t and x.paid) as c
        from tr
      ),
      weeks as (
        select (w->>'week') as wk, (w->>'from')::timestamptz as f, (w->>'to')::timestamptz as t
        from jsonb_array_elements($1) w
      )
      select coalesce(jsonb_object_agg(w.wk, jsonb_build_object(
        'trial_starts', (select count(*) from trc where trc.t >= w.f and trc.t < w.t),
        'trial_den', (select count(*) from trc where trc.t >= w.f and trc.t < w.t and trc.t <= $2 - interval '8 days'),
        'trial_num', (select count(*) from trc where trc.t >= w.f and trc.t < w.t and trc.t <= $2 - interval '8 days'
                        and trc.c is not null and trc.c < trc.t + interval '8 days'),
        'trial_pending', (select count(*) from trc where trc.t >= w.f and trc.t < w.t and trc.t > $2 - interval '8 days'),
        'new_paid', (select count(*) from seq s where s.paid and not s.was_paid and s.event_at >= w.f and s.event_at < w.t),
        'new_paid_annual', (select count(*) from seq s where s.paid and not s.was_paid and s.annual and s.event_at >= w.f and s.event_at < w.t),
        'churned', (select count(*) from seq s where s.was_paid and not s.paid and s.status = 'canceled' and s.event_at >= w.f and s.event_at < w.t),
        'churned_annual', (select count(*) from seq s where s.was_paid and not s.paid and s.status = 'canceled' and s.was_annual and s.event_at >= w.f and s.event_at < w.t),
        'paid_end', (select count(*) filter (where l.paid) from (
            select distinct on (user_id) user_id, paid from ev where event_at < least(w.t, $2)
            order by user_id, event_at desc, created_at desc) l),
        'paid_annual_end', (select count(*) filter (where l.paid and l.annual) from (
            select distinct on (user_id) user_id, paid, annual from ev where event_at < least(w.t, $2)
            order by user_id, event_at desc, created_at desc) l)
      )), '{}'::jsonb)
      from weeks w
    $q$ into v_subs using v_weeks, v_now;
  end if;

  -- 今の有料（subscriptions・7 日間無料を除く）・年額・創業メンバー（2026-11〜12 に始めた年額）の更新
  if v_has_subs then
    v_trial_expr := case when v_has_period then 'coalesce(s.period_type, ''normal'')' else '''normal''' end;
    execute format($q$
      select jsonb_build_object(
        'paid', count(*) filter (where s.status = 'active' and %1$s <> 'trial'),
        'paid_annual', count(*) filter (where s.status = 'active' and %1$s <> 'trial' and coalesce(s.price_id, '') ~* '(annual|year)'),
        'trial', count(*) filter (where s.status = 'active' and %1$s = 'trial'))
      from public.subscriptions s
      where s.user_id not in (select user_id from public.app_admins)
    $q$, v_trial_expr) into v_now_paid;

    execute format($q$
      with f as (
        select s.current_period_end as r
        from public.subscriptions s
        where s.status = 'active'
          and s.user_id not in (select user_id from public.app_admins)
          and (%1$s = 'intro'
               or (coalesce(s.price_id, '') ~* '(annual|year)' and %1$s <> 'trial'
                   and s.created_at >= timestamp '2026-11-01 00:00' at time zone 'Asia/Tokyo'
                   and s.created_at <  timestamp '2027-01-01 00:00' at time zone 'Asia/Tokyo'))
      )
      select jsonb_build_object(
        'count', (select count(*) from f),
        'renew_from', (select to_char(min(r) at time zone 'Asia/Tokyo', 'YYYY-MM-DD') from f),
        'renew_to', (select to_char(max(r) at time zone 'Asia/Tokyo', 'YYYY-MM-DD') from f),
        'by_month', (select coalesce(jsonb_object_agg(m, c), '{}'::jsonb) from (
            select to_char(r at time zone 'Asia/Tokyo', 'YYYY-MM') as m, count(*) as c from f where r is not null group by 1) z))
    $q$, v_trial_expr) into v_founding;
  end if;

  -- 共有の画像を作った人（直近 28 日・⑨ 広がる）
  if to_regclass('public.analytics_events') is not null then
    select count(distinct user_id) into v_share
    from public.analytics_events
    where event = 'share_card' and created_at > v_now - interval '28 days'
      and user_id not in (select user_id from public.app_admins);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'week', w->>'week',
    'lp_views', case when v_has_lp then coalesce((v_lp -> (w->>'week') ->> 'views')::int, 0) end,
    'lp_views_by_variant', coalesce(v_lp -> (w->>'week') -> 'views_by', '{}'::jsonb),
    'lp_clicks', case when v_has_lp then coalesce((v_lp -> (w->>'week') ->> 'clicks')::int, 0) end,
    'lp_clicks_by_variant', coalesce(v_lp -> (w->>'week') -> 'clicks_by', '{}'::jsonb),
    'signups', coalesce((v_signups ->> (w->>'week'))::int, 0),
    'trial_starts', case when v_has_ev then coalesce((v_subs -> (w->>'week') ->> 'trial_starts')::int, 0) end,
    'trial_paid', case when v_has_ev then jsonb_build_object(
        'num', coalesce((v_subs -> (w->>'week') ->> 'trial_num')::int, 0),
        'den', coalesce((v_subs -> (w->>'week') ->> 'trial_den')::int, 0),
        'pending', coalesce((v_subs -> (w->>'week') ->> 'trial_pending')::int, 0)) end,
    'new_paid', case when v_has_ev then coalesce((v_subs -> (w->>'week') ->> 'new_paid')::int, 0) end,
    'new_paid_annual', case when v_has_ev then coalesce((v_subs -> (w->>'week') ->> 'new_paid_annual')::int, 0) end,
    'churned', case when v_has_ev then coalesce((v_subs -> (w->>'week') ->> 'churned')::int, 0) end,
    'churned_annual', case when v_has_ev then coalesce((v_subs -> (w->>'week') ->> 'churned_annual')::int, 0) end,
    'paid_end', case when v_has_ev then coalesce((v_subs -> (w->>'week') ->> 'paid_end')::int, 0) end,
    'paid_annual_end', case when v_has_ev then coalesce((v_subs -> (w->>'week') ->> 'paid_annual_end')::int, 0) end
  ) order by (w->>'week') desc), '[]'::jsonb)
  into v_rows
  from jsonb_array_elements(v_weeks) w;

  return jsonb_build_object(
    'generated_at', v_now,
    'weeks', n,
    'sources', jsonb_build_object('subscription_events', v_has_ev, 'lp_events', v_has_lp, 'subscriptions', v_has_subs),
    'now', v_now_paid,
    'founding', v_founding,
    'share_users_28d', v_share,
    'rows', v_rows
  );
end;
$$;
grant execute on function public.admin_goal_weekly(int) to authenticated;


-- ############################################################
-- 69. supabase_admin_profit.sql — 今月の売上と推定の粗利
-- ############################################################
-- 💰 今月の売上と推定の粗利（2026-10-22 オーナー「現在の売り上げと推定の粗利がわかったりもしたい」「めっちゃいいものにガンガン進化させて」）
--   運営ダッシュボードの概況（admin/ProfitCard.jsx・src/lib/adminProfit.js）。
--
-- 依存（先に流す）: supabase_admin_metrics.sql（app_admins / _require_admin）・supabase_subscriptions.sql（subscriptions）・
--   supabase_admin_members_tasks.sql（subscriptions.period_type）・supabase_ai_usage.sql + supabase_ai_cost.sql（ai_usage.cost_mjpy）。
--   読むだけの表（無くても壊れない＝有無を確かめてから読む）: ai_token_lots（追加トークンの購入）・book_field_ai_daily（分野の AI）・
--   subscription_events（契約の履歴＝月ごとの推移）・ai_usage.purpose_mjpy（用途ごとの原価）。
-- 冪等。管理者（app_admins）は全部の数から除く。サンドボックス（TestFlight・審査）の購入・出来事は除く。
--
-- ① admin_profit(p_month) … p_month は日本時間の月 'YYYY-MM'（null なら今月）。返り値（jsonb）:
--   { month, generated_at,
--     paid: { monthly, annual, founding, trial },            -- 今の契約（status='active'）の人数。founding＝創業メンバー価格（period_type 'intro'）
--     packs: { 'orime_tokens_300': n, … },                   -- その月に買われた追加トークン（本番の購入だけ・取引の件数）
--     ai_cost_mjpy,                                           -- その月の AI の原価（1/1000 円・有料 'YYYY-MM'＋無料 'free-YYYY-MM'＋その月に終わる無料期間 'trial-YYYY-MM-DD'）
--     purpose_mjpy: { consult: mjpy, … },                     -- その月の用途ごとの原価（ai_usage.purpose_mjpy の合計・列が無ければ {}）
--     fields_ai_calls,                                        -- その月に AI で分野を決めた本の数（1 冊 約 ¥0.13・book_field_ai_daily）
--     paid_users_ai: { users, over_half, top_mjpy } }        -- 有料の行のうち原価のある人の数・枠（¥240）の半分を超えた人・いちばん多い人の原価（1 人は特定しない）
-- ② admin_profit_series(p_months) … 直近 p_months か月（今月を含む・古い順）の同じ材料。人数は各月の末（今月は今）の契約の状態
--   （subscription_events から・無ければ今月だけ subscriptions から）。[{ month, paid:{…}, packs:{…}, ai_cost_mjpy, fields_ai_calls, churned }]
-- ③ admin_renewals(p_months) … 次の p_months か月の更新の見込み（今の契約の current_period_end の月ごと）。
--   [{ month, annual, founding, monthly }]（人数。金額は画面で）。monthly は毎月の更新＝今の月額の人数をそのまま各月に。
-- 金額の計算（価格・手数料・税）は画面側 src/lib/adminProfit.js（価格の真実はストア）。

-- ── 共通: ある月の材料（人数は引数で受ける）────────────────────────────────────────
create or replace function public._admin_profit_month(p_month text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_from timestamptz;
  v_to timestamptz;
  v_packs jsonb := '{}'::jsonb;
  v_fields int := 0;
  v_cost bigint := 0;
  v_purpose jsonb := '{}'::jsonb;
  v_dist jsonb := jsonb_build_object('users', 0, 'over_half', 0, 'top_mjpy', 0);
begin
  v_from := (p_month || '-01')::date::timestamp at time zone 'Asia/Tokyo';
  v_to := ((p_month || '-01')::date + interval '1 month')::timestamp at time zone 'Asia/Tokyo';

  if to_regclass('public.ai_usage') is not null then
    begin
      execute $q$
        select coalesce(sum(cost_mjpy), 0)::bigint from public.ai_usage
         where user_id not in (select user_id from public.app_admins)
           and (period_month = $1 or period_month = 'free-' || $1 or period_month like 'trial-' || $1 || '-%')
      $q$ into v_cost using p_month;
      execute $q$
        select jsonb_build_object(
          'users', count(*),
          'over_half', count(*) filter (where cost_mjpy > 120000),
          'top_mjpy', coalesce(max(cost_mjpy), 0))
          from public.ai_usage
         where period_month = $1 and coalesce(cost_mjpy, 0) > 0
           and user_id not in (select user_id from public.app_admins)
      $q$ into v_dist using p_month;
    exception when undefined_column then v_cost := 0; -- supabase_ai_cost.sql 未適用
    end;
    begin
      execute $q$
        select coalesce(jsonb_object_agg(k, v), '{}'::jsonb) from (
          select e.key as k, sum((e.value)::numeric)::bigint as v
            from public.ai_usage u, jsonb_each_text(coalesce(u.purpose_mjpy, '{}'::jsonb)) e
           where u.user_id not in (select user_id from public.app_admins)
             and (u.period_month = $1 or u.period_month = 'free-' || $1 or u.period_month like 'trial-' || $1 || '-%')
           group by e.key) t
      $q$ into v_purpose using p_month;
    exception when undefined_column then v_purpose := '{}'::jsonb; -- supabase_ai_usage_purpose.sql 未適用
    end;
  end if;

  if to_regclass('public.ai_token_lots') is not null then
    execute $q$
      select coalesce(jsonb_object_agg(product_id, n), '{}'::jsonb)
        from (select product_id, count(*)::int as n from public.ai_token_lots
               where environment = 'production' and purchased_at >= $1 and purchased_at < $2
                 and user_id not in (select user_id from public.app_admins)
               group by product_id) t
    $q$ into v_packs using v_from, v_to;
  end if;

  if to_regclass('public.book_field_ai_daily') is not null then
    execute $q$
      select coalesce(sum(calls), 0)::int from public.book_field_ai_daily
       where day >= $1::date and day < ($1::date + interval '1 month')
    $q$ into v_fields using (p_month || '-01');
  end if;

  return jsonb_build_object('month', p_month, 'packs', v_packs, 'ai_cost_mjpy', v_cost, 'purpose_mjpy', v_purpose,
                            'fields_ai_calls', v_fields, 'paid_users_ai', v_dist);
end $$;
revoke all on function public._admin_profit_month(text) from public;
-- Supabase は anon と authenticated にも実行権を直接付けるので、public からの取り消しだけでは閉じない（下請けは _require_admin を通らない・2026-11-26 監査）。
revoke all on function public._admin_profit_month(text) from anon, authenticated;

-- 今の契約の人数（subscriptions から）。
create or replace function public._admin_profit_paid_now()
returns jsonb
language sql security definer set search_path = public
as $$
  select jsonb_build_object(
    'monthly', count(*) filter (where coalesce(period_type, 'normal') not in ('trial', 'intro') and coalesce(price_id, '') !~* '(annual|year)'),
    'annual', count(*) filter (where coalesce(period_type, 'normal') not in ('trial', 'intro') and coalesce(price_id, '') ~* '(annual|year)'),
    'founding', count(*) filter (where period_type = 'intro'),
    'trial', count(*) filter (where period_type = 'trial'))
  from public.subscriptions
  where status = 'active' and user_id not in (select user_id from public.app_admins);
$$;
revoke all on function public._admin_profit_paid_now() from public;
-- Supabase は anon と authenticated にも実行権を直接付けるので、public からの取り消しだけでは閉じない（下請けは _require_admin を通らない・2026-11-26 監査）。
revoke all on function public._admin_profit_paid_now() from anon, authenticated;

-- ── ① 今月 ─────────────────────────────────────────────────────────────────────────
create or replace function public.admin_profit(p_month text default null)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare v_month text; v_body jsonb;
begin
  perform public._require_admin();
  v_month := coalesce(nullif(trim(p_month), ''), to_char(now() at time zone 'Asia/Tokyo', 'YYYY-MM'));
  if v_month !~ '^\d{4}-\d{2}$' then raise exception 'bad month'; end if;
  v_body := public._admin_profit_month(v_month);
  return v_body || jsonb_build_object('generated_at', now(), 'paid', public._admin_profit_paid_now());
end $$;
revoke all on function public.admin_profit(text) from public;
grant execute on function public.admin_profit(text) to authenticated;

-- ── ② 月ごとの推移 ──────────────────────────────────────────────────────────────────
create or replace function public.admin_profit_series(p_months int default 12)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_n int := greatest(1, least(coalesce(p_months, 12), 36));
  v_this date := (date_trunc('month', now() at time zone 'Asia/Tokyo'))::date;
  v_out jsonb := '[]'::jsonb;
  v_m date;
  v_month text;
  v_end timestamptz;
  v_paid jsonb;
  v_churn int;
  v_has_events boolean := to_regclass('public.subscription_events') is not null;
  i int;
begin
  perform public._require_admin();
  for i in reverse (v_n - 1)..0 loop
    v_m := (v_this - (i || ' months')::interval)::date;
    v_month := to_char(v_m, 'YYYY-MM');
    v_end := least(now(), ((v_m + interval '1 month')::timestamp at time zone 'Asia/Tokyo'));
    v_churn := 0;
    if i = 0 then
      v_paid := public._admin_profit_paid_now();
    elsif v_has_events then
      -- その月の末の時点で、人ごとのいちばん新しい出来事。
      execute $q$
        with ev as (
          select user_id, status, period_type, product_id, event_at
            from public.subscription_events
           where event_at < $1 and coalesce(environment, 'production') <> 'sandbox'
             and user_id not in (select user_id from public.app_admins)
        ), last as (
          select distinct on (user_id) user_id, status, period_type, product_id from ev order by user_id, event_at desc
        )
        select jsonb_build_object(
          'monthly', count(*) filter (where status = 'active' and coalesce(period_type, 'normal') not in ('trial', 'intro') and coalesce(product_id, '') !~* '(annual|year)'),
          'annual', count(*) filter (where status = 'active' and coalesce(period_type, 'normal') not in ('trial', 'intro') and coalesce(product_id, '') ~* '(annual|year)'),
          'founding', count(*) filter (where status = 'active' and period_type = 'intro'),
          'trial', count(*) filter (where status = 'active' and period_type = 'trial'))
        from last
      $q$ into v_paid using v_end;
    else
      v_paid := jsonb_build_object('monthly', 0, 'annual', 0, 'founding', 0, 'trial', 0, 'unknown', true);
    end if;
    if v_has_events then
      -- その月に解約した人（有料 → canceled）。
      execute $q$
        with ev as (
          select user_id, status, period_type, event_at,
                 lag(status) over (partition by user_id order by event_at) as prev_status,
                 lag(period_type) over (partition by user_id order by event_at) as prev_type
            from public.subscription_events
           where coalesce(environment, 'production') <> 'sandbox'
             and user_id not in (select user_id from public.app_admins)
        )
        select count(distinct user_id)::int from ev
         where status = 'canceled' and prev_status = 'active' and coalesce(prev_type, 'normal') <> 'trial'
           and event_at >= $1 and event_at < $2
      $q$ into v_churn using ((v_m)::timestamp at time zone 'Asia/Tokyo'), ((v_m + interval '1 month')::timestamp at time zone 'Asia/Tokyo');
    end if;
    v_out := v_out || jsonb_build_array(public._admin_profit_month(v_month) || jsonb_build_object('paid', v_paid, 'churned', v_churn));
  end loop;
  return v_out;
end $$;
revoke all on function public.admin_profit_series(int) from public;
grant execute on function public.admin_profit_series(int) to authenticated;

-- ── ③ 更新の見込み（次の 12 か月）────────────────────────────────────────────────
create or replace function public.admin_renewals(p_months int default 12)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_n int := greatest(1, least(coalesce(p_months, 12), 24));
  v_this date := (date_trunc('month', now() at time zone 'Asia/Tokyo'))::date;
  v_monthly int;
  v_out jsonb;
begin
  perform public._require_admin();
  select count(*) into v_monthly from public.subscriptions
   where status = 'active' and coalesce(period_type, 'normal') not in ('trial', 'intro') and coalesce(price_id, '') !~* '(annual|year)'
     and user_id not in (select user_id from public.app_admins);
  select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'monthly', v_monthly,
           'annual', coalesce(a.annual, 0), 'founding', coalesce(a.founding, 0)) order by m.month), '[]'::jsonb)
    into v_out
  from (select to_char(v_this + (g || ' months')::interval, 'YYYY-MM') as month from generate_series(0, v_n - 1) g) m
  left join (
    select to_char(current_period_end at time zone 'Asia/Tokyo', 'YYYY-MM') as month,
           count(*) filter (where coalesce(period_type, 'normal') not in ('trial', 'intro') and coalesce(price_id, '') ~* '(annual|year)')::int as annual,
           count(*) filter (where period_type = 'intro')::int as founding
      from public.subscriptions
     where status = 'active' and current_period_end is not null
       and user_id not in (select user_id from public.app_admins)
     group by 1
  ) a on a.month = m.month;
  return v_out;
end $$;
revoke all on function public.admin_renewals(int) from public;
grant execute on function public.admin_renewals(int) to authenticated;


-- ############################################################
-- 70. supabase_admin_retention_days.sql — 無料ユーザーの継続（8 つの日 × 3 つの型）
-- ############################################################
-- 🧭 無料ユーザーの継続を 8 つの日 × 3 つの型で数える（2026-11-26 オーナー「無料ユーザー（読書習慣なし・少し読む・結構読む）が
--   1・3・5・7・30・90・180・365 日目に使い続ける仕組みになれているか」）。
--
-- admin_retention_days() → jsonb
--   { days: [1,3,5,7,30,90,180,365],
--     rows: [{ segment: 'all'|'none'|'little'|'lot', day, den, num }] ,
--     return_moment: { shown, open, dismiss }, invite: n, review_link: n }
--   - 対象は無料ユーザー（いま有効な契約の無い人）。管理者（app_admins）は数えない。
--   - はじまりの日＝その人の最初の記録（analytics_events）。
--   - N 日目に使った＝はじまりから N−1 日後〜N+1 日後（3 日の幅）に記録がある（N が 30 以上は ±3 日）。
--     分母は、はじまりから N+1 日（30 以上は N+3 日）たった人だけ。
--   - 型（はじめの 30 日に書いたメモの数）: none＝0 件（読書の習慣がない人に多い）・little＝1〜9 件・lot＝10 件以上。
--   - 数は事実だけ（画面は MCP の ops_dashboard＝Claude のアーティファクト）。
-- 依存: supabase_admin_metrics.sql（_require_admin・app_admins）。subscriptions / book_memos が無くても動く（無い表は数えない）。
-- 冪等（CREATE OR REPLACE）。読むだけ。

create or replace function public.admin_retention_days()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  result jsonb;
  has_subs boolean := to_regclass('public.subscriptions') is not null;
  has_memos boolean := to_regclass('public.book_memos') is not null;
begin
  perform public._require_admin();

  create temp table if not exists _rd_users (user_id uuid primary key, f timestamptz, seg text) on commit drop;
  delete from _rd_users;

  insert into _rd_users (user_id, f, seg)
  select e.user_id, min(e.created_at), 'none'
  from public.analytics_events e
  where e.user_id is not null
    and e.user_id not in (select user_id from public.app_admins)
  group by e.user_id;

  if has_subs then
    execute 'delete from _rd_users u using public.subscriptions s where s.user_id = u.user_id and s.status = ''active''';
  end if;

  if has_memos then
    execute $q$
      update _rd_users u set seg = case when c.n >= 10 then 'lot' when c.n >= 1 then 'little' else 'none' end
      from (
        select u2.user_id, count(m.id) as n
        from _rd_users u2
        left join public.book_memos m on m.user_id = u2.user_id and m.created_at < u2.f + interval '30 day'
        group by u2.user_id
      ) c
      where c.user_id = u.user_id
    $q$;
  end if;

  with days(d) as (values (1), (3), (5), (7), (30), (90), (180), (365)),
  segs(s) as (values ('all'), ('none'), ('little'), ('lot')),
  grid as (
    select s.s as segment, d.d as day,
      case when d.d >= 30 then 3 else 1 end as w
    from segs s cross join days d
  ),
  counted as (
    select g.segment, g.day,
      count(u.user_id) filter (where u.f <= now() - make_interval(days => g.day + g.w)) as den,
      count(u.user_id) filter (where u.f <= now() - make_interval(days => g.day + g.w) and exists (
        select 1 from public.analytics_events e
        where e.user_id = u.user_id
          and e.created_at >= u.f + make_interval(days => greatest(g.day - g.w, 0))
          and e.created_at <  u.f + make_interval(days => g.day + g.w)
      )) as num
    from grid g
    left join _rd_users u on (g.segment = 'all' or u.seg = g.segment)
    group by g.segment, g.day
  )
  select jsonb_build_object(
    'days', jsonb_build_array(1, 3, 5, 7, 30, 90, 180, 365),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('segment', segment, 'day', day, 'den', den, 'num', num) order by segment, day) from counted), '[]'::jsonb),
    'return_moment', jsonb_build_object(
      'shown', (select count(*) from public.analytics_events where event = 'return_moment' and props->>'action' = 'shown'),
      'open', (select count(*) from public.analytics_events where event = 'return_moment' and props->>'action' = 'open'),
      'dismiss', (select count(*) from public.analytics_events where event = 'return_moment' and props->>'action' = 'dismiss')
    ),
    'invite', (select count(*) from public.analytics_events where event = 'invite_share'),
    'advisor_share', (select count(*) from public.analytics_events where event = 'advisor_share'),
    'consult_share', (select count(*) from public.analytics_events where event = 'consult_share'),
    'review_link', (select count(*) from public.analytics_events where event = 'review_link')
  ) into result;
  return result;
end;
$$;

revoke all on function public.admin_retention_days() from public, anon;
grant execute on function public.admin_retention_days() to authenticated;


-- ############################################################
-- 71. supabase_admin_mcp.sql — 運営ダッシュボードを AI と連携から読む
-- ############################################################
-- 🛰️🔌 運営ダッシュボードを AI と連携（MCP）から 1 回で読む（2026-11-08 オーナー「運営ダッシュボードをアーティファクトにしたい」）
--
-- Claude の会話の中のダッシュボード（アーティファクト）は、「orime」コネクタの道具 ops_dashboard を 1 回呼んで数字を描く。
-- 道具の中身は api/_mcp.js → この関数。既存の集計関数（admin_overview / admin_revenue / admin_growth / admin_launch_kpis /
-- admin_goal_plan / admin_goal_weekly / admin_profit / admin_profit_series / admin_renewals）は auth.uid() で管理者を確かめるので、
-- service_role から呼ぶときは、このラッパーが「その利用者としての JWT の claims」を同じトランザクションの中だけ置いてから呼ぶ。
--
-- フィードバックの本文（名前・メール）は渡さない＝件数だけ（admin_overview の feedback_open）。
-- 守り: 実行できるのは service_role だけ（REVOKE/GRANT）。p_user_id が app_admins に無ければ例外。無い関数は null（未適用の SQL があっても壊れない）。
-- 依存: supabase_admin_metrics.sql（app_admins）・admin_ops（ops_tickets）・admin_members_tasks（ops_tasks）・admin_goal（ops_weekly_reviews）・ops_sales_metrics。ほかの admin_* は有無を確かめてから呼ぶ。冪等。

-- ── 自動で動く Claude Code と SNS の投稿（2026-11-08 オーナー「やることを載せておいたら自動的に Claude Code が常に動く」「SNS の投稿も自動で」）────
-- ops_tasks に 担当（me＝自分・claude＝Claude Code が取りに来る）・状態（todo / doing / done / blocked）・結果 を足す。done（真偽）は状態と同期。
alter table if exists public.ops_tasks add column if not exists assignee text not null default 'me';
alter table if exists public.ops_tasks add column if not exists status text not null default 'todo';
alter table if exists public.ops_tasks add column if not exists result text;
alter table if exists public.ops_tasks add column if not exists started_at timestamptz;
alter table if exists public.ops_tasks add column if not exists finished_at timestamptz;
do $$ begin
  if to_regclass('public.ops_tasks') is not null then
    if not exists (select 1 from pg_constraint where conname = 'ops_tasks_assignee_chk') then
      alter table public.ops_tasks add constraint ops_tasks_assignee_chk check (assignee in ('me', 'claude'));
    end if;
    if not exists (select 1 from pg_constraint where conname = 'ops_tasks_status_chk') then
      alter table public.ops_tasks add constraint ops_tasks_status_chk check (status in ('todo', 'doing', 'done', 'blocked'));
    end if;
    if not exists (select 1 from pg_constraint where conname = 'ops_tasks_result_len') then
      alter table public.ops_tasks add constraint ops_tasks_result_len check (result is null or char_length(result) <= 4000);
    end if;
    update public.ops_tasks set status = 'done' where done = true and status <> 'done';
  end if;
end $$;

-- SNS の投稿の予定と記録。書くのは MCP の道具 ops_post（管理者だけ・service_role）。RLS 有効・ポリシー無し。
create table if not exists public.ops_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('x', 'threads', 'instagram')),
  text text not null check (char_length(text) <= 4000),
  image_url text check (image_url is null or char_length(image_url) <= 1000),
  scheduled_at timestamptz not null default now(),
  status text not null default 'scheduled' check (status in ('scheduled', 'posted', 'failed', 'canceled')),
  posted_id text,
  posted_url text,
  error text,
  posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- （まとめが自動で足した: 前からある表に足りない列を足す）
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS id uuid default gen_random_uuid();
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS user_id uuid references auth.users(id) on delete cascade;
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS platform text check (platform in ('x', 'threads', 'instagram'));
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS text text check (char_length(text) <= 4000);
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS image_url text check (image_url is null or char_length(image_url) <= 1000);
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS scheduled_at timestamptz not null default now();
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS status text not null default 'scheduled' check (status in ('scheduled', 'posted', 'failed', 'canceled'));
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS posted_id text;
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS posted_url text;
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS error text;
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS posted_at timestamptz;
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS created_at timestamptz not null default now();
ALTER TABLE public.ops_posts ADD COLUMN IF NOT EXISTS updated_at timestamptz not null default now();
create index if not exists ops_posts_due_idx on public.ops_posts(status, scheduled_at);
alter table public.ops_posts enable row level security;

-- 投稿の画像の置き場（公開・Threads と Instagram は公開 URL の画像しか受け取らない）。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ops-media', 'ops-media', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.admin_snapshot_for(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v jsonb := '{}'::jsonb;
  part jsonb;
begin
  if p_user_id is null or not exists (select 1 from public.app_admins where user_id = p_user_id) then
    raise exception 'not authorized';
  end if;
  -- このトランザクションの中だけ、本人として auth.uid() が返るようにする（is_app_admin / _require_admin が通る）。
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  begin select public.admin_overview() into part; exception when others then part := null; end;
  v := v || jsonb_build_object('overview', part);
  begin select public.admin_revenue() into part; exception when others then part := null; end;
  v := v || jsonb_build_object('revenue', part);
  begin select public.admin_growth() into part; exception when others then part := null; end;
  v := v || jsonb_build_object('growth', part);
  begin select public.admin_launch_kpis(8) into part; exception when others then part := null; end;
  v := v || jsonb_build_object('launch', part);
  begin select public.admin_goal_plan() into part; exception when others then part := null; end;
  v := v || jsonb_build_object('goal', part);
  begin select public.admin_goal_weekly(12) into part; exception when others then part := null; end;
  v := v || jsonb_build_object('weekly', part);
  begin select public.admin_profit(null) into part; exception when others then part := null; end;
  v := v || jsonb_build_object('profit', part);
  begin select public.admin_profit_series(12) into part; exception when others then part := null; end;
  v := v || jsonb_build_object('profit_series', part);
  begin select public.admin_renewals(12) into part; exception when others then part := null; end;
  v := v || jsonb_build_object('renewals', part);
  begin select public.admin_active_series(30) into part; exception when others then part := null; end;
  v := v || jsonb_build_object('active_series', part);
  -- 無料ユーザーの継続（1・3・5・7・30・90・180・365 日目 × 読書の習慣の型・2026-11-26・supabase_admin_retention_days.sql）
  begin select public.admin_retention_days() into part; exception when others then part := null; end;
  v := v || jsonb_build_object('retention_days', part);

  -- 運営のやること（名前・メールは渡さない。フィードバックは本文 300 字まで・開いているものだけ・50 件）
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'category', f.category, 'content', left(f.content, 300), 'status', f.status, 'admin_note', f.admin_note, 'created_at', f.created_at) order by f.created_at desc), '[]'::jsonb)
      into part from (select * from public.feedback where status in ('open', 'in_progress') order by created_at desc limit 50) f;
  exception when others then part := null; end;
  v := v || jsonb_build_object('feedback', part);
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'kind', t.kind, 'priority', t.priority, 'status', t.status, 'created_at', t.created_at, 'updated_at', t.updated_at) order by t.priority, t.created_at desc), '[]'::jsonb)
      into part from (select * from public.ops_tickets where status in ('open', 'in_progress') order by priority, created_at desc limit 100) t;
  exception when others then part := null; end;
  v := v || jsonb_build_object('tickets', part);
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'due_date', k.due_date, 'dept', k.dept, 'title', k.title, 'done', k.done, 'assignee', k.assignee, 'status', k.status, 'result', left(k.result, 400), 'started_at', k.started_at, 'finished_at', k.finished_at) order by k.due_date, k.created_at), '[]'::jsonb)
      into part from (select * from public.ops_tasks where user_id = p_user_id and (done = false or coalesce(finished_at, created_at) >= now() - interval '7 days') and due_date <= (now() at time zone 'Asia/Tokyo')::date + 14 order by due_date limit 200) k;
  exception when others then part := null; end;
  v := v || jsonb_build_object('tasks', part);
  begin
    select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'platform', q.platform, 'text', left(q.text, 300), 'image_url', q.image_url, 'scheduled_at', q.scheduled_at, 'status', q.status, 'posted_url', q.posted_url, 'error', left(q.error, 200), 'posted_at', q.posted_at) order by q.scheduled_at desc), '[]'::jsonb)
      into part from (select * from public.ops_posts where user_id = p_user_id and (status = 'scheduled' or scheduled_at >= now() - interval '14 days') order by scheduled_at desc limit 100) q;
  exception when others then part := null; end;
  v := v || jsonb_build_object('posts', part);
  begin
    select coalesce(jsonb_agg(jsonb_build_object('week_start', r.week_start, 'numbers', r.numbers, 'actions', r.actions, 'weakest', r.weakest, 'memo', r.memo, 'updated_at', r.updated_at) order by r.week_start desc), '[]'::jsonb)
      into part from (select * from public.ops_weekly_reviews where user_id = p_user_id order by week_start desc limit 8) r;
  exception when others then part := null; end;
  v := v || jsonb_build_object('weekly_reviews', part);
  begin
    select coalesce(jsonb_agg(to_jsonb(m) - 'user_id' - 'id' order by m.week_start desc), '[]'::jsonb)
      into part from (select * from public.ops_sales_metrics where user_id = p_user_id order by week_start desc limit 12) m;
  exception when others then part := null; end;
  v := v || jsonb_build_object('sales_metrics', part);

  return v || jsonb_build_object('generated_at', now());
end;
$$;

revoke all on function public.admin_snapshot_for(uuid) from public;
revoke all on function public.admin_snapshot_for(uuid) from anon;
revoke all on function public.admin_snapshot_for(uuid) from authenticated;
grant execute on function public.admin_snapshot_for(uuid) to service_role;

-- ── 指示を受ける（2026-11-08 オーナー「このダッシュボードから様々な指示を出せれば最高」）────────────────
-- Claude の会話から「orime」コネクタの道具（ops_feedback / ops_tickets / ops_tasks / ops_goal / ops_week）で呼ぶ。
-- 決まった動作だけ（p_action の一覧）。中身は既存の admin_* 関数と ops_* の表。本人として動く（上と同じ claims の置き方）。
create or replace function public.admin_act_for(p_user_id uuid, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  a jsonb := coalesce(p_args, '{}'::jsonb);
  out jsonb;
  new_id uuid;
  wk date;
begin
  if p_user_id is null or not exists (select 1 from public.app_admins where user_id = p_user_id) then
    raise exception 'not authorized';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user_id::text, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_user_id::text, true);

  case p_action
    when 'feedback_list' then
      select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'category', f.category, 'content', left(f.content, 600), 'status', f.status, 'admin_note', f.admin_note, 'created_at', f.created_at) order by f.created_at desc), '[]'::jsonb)
        into out from (select * from public.feedback where (a->>'status') is null or status = (a->>'status') order by created_at desc limit 100) f;
    when 'feedback_update' then
      perform public.admin_feedback_update((a->>'id')::uuid, a->>'status', a->>'note');
      out := jsonb_build_object('ok', true);
    when 'ticket_list' then
      select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'body', left(t.body, 600), 'kind', t.kind, 'priority', t.priority, 'status', t.status, 'created_at', t.created_at, 'updated_at', t.updated_at) order by t.priority, t.created_at desc), '[]'::jsonb)
        into out from (select * from public.ops_tickets where (a->>'status') is null or status = (a->>'status') order by priority, created_at desc limit 200) t;
    when 'ticket_create' then
      new_id := public.admin_ticket_create(a->>'title', a->>'body', coalesce(a->>'kind', 'task'), coalesce((a->>'priority')::int, 2), null);
      out := jsonb_build_object('ok', true, 'id', new_id);
    when 'ticket_update' then
      perform public.admin_ticket_update((a->>'id')::uuid, a->>'status', (a->>'priority')::int);
      out := jsonb_build_object('ok', true);
    when 'task_list' then
      select coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'due_date', k.due_date, 'dept', k.dept, 'title', k.title, 'done', k.done, 'assignee', k.assignee, 'status', k.status, 'result', k.result, 'started_at', k.started_at, 'finished_at', k.finished_at, 'created_at', k.created_at) order by k.due_date, k.created_at), '[]'::jsonb)
        into out from (select * from public.ops_tasks where user_id = p_user_id
                        and (coalesce((a->>'include_done')::boolean, false) or done = false)
                        and ((a->>'assignee') is null or assignee = (a->>'assignee'))
                        and ((a->>'status') is null or status = (a->>'status'))
                       order by due_date, created_at limit 300) k;
    when 'task_add' then
      insert into public.ops_tasks (user_id, due_date, dept, title, assignee)
      values (p_user_id, coalesce((a->>'due_date')::date, (now() at time zone 'Asia/Tokyo')::date), left(a->>'dept', 40), left(coalesce(nullif(trim(a->>'title'), ''), '(無題)'), 200), coalesce(a->>'assignee', 'me'))
      returning id into new_id;
      out := jsonb_build_object('ok', true, 'id', new_id);
    when 'task_done' then
      update public.ops_tasks
         set done = coalesce((a->>'done')::boolean, true),
             status = case when coalesce((a->>'done')::boolean, true) then 'done' else 'todo' end,
             finished_at = case when coalesce((a->>'done')::boolean, true) then now() else null end,
             result = coalesce(left(a->>'result', 4000), result)
       where id = (a->>'id')::uuid and user_id = p_user_id;
      out := jsonb_build_object('ok', found);
    when 'task_update' then
      -- Claude Code が「取りかかった・終わった・止まった」を書く。状態・結果・題・期日・担当のどれでも。
      if (a->>'status') is not null and (a->>'status') not in ('todo', 'doing', 'done', 'blocked') then raise exception 'invalid status'; end if;
      update public.ops_tasks
         set status = coalesce(a->>'status', status),
             done = case when coalesce(a->>'status', status) = 'done' then true else false end,
             result = coalesce(left(a->>'result', 4000), result),
             title = coalesce(left(nullif(trim(a->>'title'), ''), 200), title),
             due_date = coalesce((a->>'due_date')::date, due_date),
             dept = coalesce(left(a->>'dept', 40), dept),
             assignee = coalesce(a->>'assignee', assignee),
             started_at = case when (a->>'status') = 'doing' and started_at is null then now() else started_at end,
             finished_at = case when (a->>'status') in ('done', 'blocked') then now() when (a->>'status') in ('todo', 'doing') then null else finished_at end
       where id = (a->>'id')::uuid and user_id = p_user_id;
      out := jsonb_build_object('ok', found);
    when 'task_claim' then
      -- 担当 claude・todo の中で期日の早い 1 つを doing にして返す（同時に 2 つのセッションが取っても 1 つだけ）。
      update public.ops_tasks set status = 'doing', started_at = now()
       where id = (select id from public.ops_tasks where user_id = p_user_id and assignee = 'claude' and status = 'todo' order by due_date, created_at limit 1 for update skip locked)
       returning jsonb_build_object('id', id, 'title', title, 'due_date', due_date, 'dept', dept, 'created_at', created_at) into out;
    when 'post_list' then
      select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'platform', q.platform, 'text', q.text, 'image_url', q.image_url, 'scheduled_at', q.scheduled_at, 'status', q.status, 'posted_url', q.posted_url, 'error', q.error, 'posted_at', q.posted_at) order by q.scheduled_at), '[]'::jsonb)
        into out from (select * from public.ops_posts where user_id = p_user_id and ((a->>'status') is null or status = (a->>'status')) order by scheduled_at limit 200) q;
    when 'post_add' then
      if (a->>'platform') not in ('x', 'threads', 'instagram') then raise exception 'invalid platform'; end if;
      insert into public.ops_posts (user_id, platform, text, image_url, scheduled_at)
      values (p_user_id, a->>'platform', left(a->>'text', 4000), left(a->>'image_url', 1000), coalesce((a->>'scheduled_at')::timestamptz, now()))
      returning id into new_id;
      out := jsonb_build_object('ok', true, 'id', new_id);
    when 'post_update' then
      if (a->>'status') is not null and (a->>'status') not in ('scheduled', 'posted', 'failed', 'canceled') then raise exception 'invalid status'; end if;
      update public.ops_posts
         set text = coalesce(left(a->>'text', 4000), text), image_url = coalesce(left(a->>'image_url', 1000), image_url),
             scheduled_at = coalesce((a->>'scheduled_at')::timestamptz, scheduled_at), status = coalesce(a->>'status', status),
             posted_id = coalesce(a->>'posted_id', posted_id), posted_url = coalesce(left(a->>'posted_url', 1000), posted_url),
             error = case when (a->>'status') = 'posted' then null else coalesce(left(a->>'error', 1000), error) end,
             posted_at = case when (a->>'status') = 'posted' then now() else posted_at end, updated_at = now()
       where id = (a->>'id')::uuid and user_id = p_user_id;
      out := jsonb_build_object('ok', found);
    when 'post_due' then
      -- 出す時刻が来た予定を 1 回につき 5 つまで。読むだけ（出せたかは post_update で書く）。
      select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'platform', q.platform, 'text', q.text, 'image_url', q.image_url, 'scheduled_at', q.scheduled_at) order by q.scheduled_at), '[]'::jsonb)
        into out from (select * from public.ops_posts where user_id = p_user_id and status = 'scheduled' and scheduled_at <= now() order by scheduled_at limit 5) q;
    when 'task_delete' then
      delete from public.ops_tasks where id = (a->>'id')::uuid and user_id = p_user_id;
      out := jsonb_build_object('ok', found);
    when 'goal_get' then
      begin select public.admin_goal_plan() into out; exception when others then out := null; end;
    when 'goal_set' then
      perform public.admin_set_goal_plan((a->>'target')::numeric, (a->>'deadline')::date, a->'milestones', (a->>'launch_date')::date);
      out := jsonb_build_object('ok', true);
    when 'week_review_save' then
      wk := coalesce((a->>'week_start')::date, date_trunc('week', (now() at time zone 'Asia/Tokyo'))::date);
      insert into public.ops_weekly_reviews (user_id, week_start, numbers, actions, weakest, memo, updated_at)
      values (p_user_id, wk, coalesce(a->'numbers', '{}'::jsonb), coalesce(a->'actions', '[]'::jsonb), left(a->>'weakest', 40), left(a->>'memo', 1000), now())
      on conflict (user_id, week_start) do update
        set numbers = excluded.numbers, actions = excluded.actions, weakest = excluded.weakest, memo = excluded.memo, updated_at = now();
      out := jsonb_build_object('ok', true, 'week_start', wk);
    when 'sales_week_save' then
      wk := coalesce((a->>'week_start')::date, date_trunc('week', (now() at time zone 'Asia/Tokyo'))::date);
      insert into public.ops_sales_metrics (user_id, week_start, new_paid, installs, lp_clicks, note_pv, x_profile_clicks, store_page_views, memo, updated_at)
      values (p_user_id, wk, (a->>'new_paid')::int, (a->>'installs')::int, (a->>'lp_clicks')::int, (a->>'note_pv')::int, (a->>'x_profile_clicks')::int, (a->>'store_page_views')::int, left(a->>'memo', 500), now())
      on conflict (user_id, week_start) do update
        set new_paid = coalesce(excluded.new_paid, ops_sales_metrics.new_paid), installs = coalesce(excluded.installs, ops_sales_metrics.installs),
            lp_clicks = coalesce(excluded.lp_clicks, ops_sales_metrics.lp_clicks), note_pv = coalesce(excluded.note_pv, ops_sales_metrics.note_pv),
            x_profile_clicks = coalesce(excluded.x_profile_clicks, ops_sales_metrics.x_profile_clicks), store_page_views = coalesce(excluded.store_page_views, ops_sales_metrics.store_page_views),
            memo = coalesce(excluded.memo, ops_sales_metrics.memo), updated_at = now();
      out := jsonb_build_object('ok', true, 'week_start', wk);
    else
      raise exception 'unknown action';
  end case;
  return coalesce(out, 'null'::jsonb);
end;
$$;

revoke all on function public.admin_act_for(uuid, text, jsonb) from public;
revoke all on function public.admin_act_for(uuid, text, jsonb) from anon;
revoke all on function public.admin_act_for(uuid, text, jsonb) from authenticated;
grant execute on function public.admin_act_for(uuid, text, jsonb) to service_role;


-- ############################################################
-- 72. supabase_sns_media.sql — SNS の自動投稿の動画と画像の置き場
-- ############################################################
-- 🎬 SNS の自動投稿の動画と画像の置き場（2026-12-03 オーナー「アウトプット（投稿）もなるべく自動的に」「動画の置き場は Supabase の公開の箱」）。
-- Buffer（Instagram・TikTok・Threads の予約）が読める公開の URL が要る。Mac の npm run mkt:media が、運営の道具 ops_post の
-- upload_url（署名つきの URL・同じ名前には 1 回だけ置ける）で置き、14 日たったら ops_post の media_cleanup で消す。利用者のデータは入れない。
-- 書き込みは service_role（サーバー）だけ（公開の箱は読むだけ・ポリシーは作らない＝anon・authenticated は書けない）。冪等。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sns-media', 'sns-media', true, 52428800, array['video/mp4', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;


-- ############################################################
-- 73. supabase_hardening_2026_11.sql — 大きさの上限・運営の表は管理者だけ・記録の時刻はサーバーの今
-- ############################################################
-- 🛡 DB の守りの追加（2026-11-26 監査・M3／L4）
--
-- 1. 利用者が書ける列の大きさの上限（「登録せずに始める」でアカウントはタダで作れるので、1 つのアカウントが
--    数 MB の行を繰り返し入れて DB を埋め、全体を読み取り専用にできた）。数字はアプリの上限（src/lib/limits.js）の約 2 倍。
--    既にある行は壊さない（NOT VALID＝これから入れる・直す行だけを確かめる）。表・列が無ければ飛ばす。
-- 2. 運営の表（ops_tasks・ops_advisor_messages）は管理者だけ（前は誰でも自分の行を書けた）。
--    書き手は運営の道具（service_role）なので、ふつうの利用者は使わない。
-- 3. 記録の時刻は利用者が決められない（analytics_events・chat_messages の created_at をサーバーの今にする＝
--    ローンチの数字をずらせた）。service_role と SQL Editor（運営の作業）はそのまま。
-- 冪等。何度流しても同じ。

-- ─── 1. 大きさの上限 ─────────────────────────────
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('chat_messages',        'chat_messages_size_chk',        'content',          'char_length(content) <= 20000'),
      ('chat_messages',        'chat_messages_refs_size_chk',   'refs',             'refs is null or pg_column_size(refs) < 16384'),
      ('book_memos',           'book_memos_text_len',           'text',             'text is null or char_length(text) <= 10000'),
      ('books',                'books_memo_len',                'leverage_memo',    'leverage_memo is null or char_length(leverage_memo) <= 100000'),
      ('advisor_sessions',     'advisor_sessions_size_chk',     'messages',         'pg_column_size(messages) + pg_column_size(recommended_books) < 262144'),
      ('analytics_events',     'analytics_events_event_len',    'event',            'char_length(event) <= 64'),
      ('ops_advisor_messages', 'ops_advisor_messages_len',      'content',          'char_length(content) <= 20000'),
      ('ops_tasks',            'ops_tasks_title_len',           'title',            'char_length(title) <= 500'),
      ('theme_reports',        'theme_reports_content_len',     'content',          'content is null or char_length(content) <= 100000')
    ) as t(tbl, conname, col, expr)
  loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = r.tbl and column_name = r.col)
       and not exists (select 1 from pg_constraint where conname = r.conname) then
      execute format('alter table public.%I add constraint %I check (%s) not valid', r.tbl, r.conname, r.expr);
    end if;
  end loop;
end $$;

-- ─── 2. 運営の表は管理者だけ ─────────────────────────────
do $$
begin
  if to_regclass('public.ops_tasks') is not null and to_regprocedure('public.is_app_admin()') is not null then
    drop policy if exists "ops_tasks_all_own" on public.ops_tasks;
    create policy "ops_tasks_all_own" on public.ops_tasks for all to authenticated
      using (auth.uid() = user_id and public.is_app_admin())
      with check (auth.uid() = user_id and public.is_app_admin());
  end if;
  if to_regclass('public.ops_advisor_messages') is not null and to_regprocedure('public.is_app_admin()') is not null then
    drop policy if exists "ops_advisor_select_own" on public.ops_advisor_messages;
    create policy "ops_advisor_select_own" on public.ops_advisor_messages for select to authenticated
      using (auth.uid() = user_id and public.is_app_admin());
    drop policy if exists "ops_advisor_insert_own" on public.ops_advisor_messages;
    create policy "ops_advisor_insert_own" on public.ops_advisor_messages for insert to authenticated
      with check (auth.uid() = user_id and public.is_app_admin());
    drop policy if exists "ops_advisor_delete_own" on public.ops_advisor_messages;
    create policy "ops_advisor_delete_own" on public.ops_advisor_messages for delete to authenticated
      using (auth.uid() = user_id and public.is_app_admin());
  end if;
end $$;

-- ─── 3. 記録の時刻はサーバーの今 ─────────────────────────────
create or replace function public.force_created_now()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  -- 利用者（authenticated・anon）が入れるときだけ。service_role と SQL Editor はそのまま（運営の作業・移し替え）。
  if current_user in ('authenticated', 'anon') then
    new.created_at := now();
  end if;
  return new;
end;
$$;

do $$
begin
  if to_regclass('public.analytics_events') is not null then
    drop trigger if exists analytics_events_created_now on public.analytics_events;
    create trigger analytics_events_created_now before insert on public.analytics_events
      for each row execute function public.force_created_now();
  end if;
  if to_regclass('public.chat_messages') is not null then
    drop trigger if exists chat_messages_created_now on public.chat_messages;
    create trigger chat_messages_created_now before insert on public.chat_messages
      for each row execute function public.force_created_now();
  end if;
end $$;
