-- 🎬 SNS の自動投稿の動画と画像の置き場（2026-12-03 オーナー「アウトプット（投稿）もなるべく自動的に」「動画の置き場は Supabase の公開の箱」）。
-- Buffer（Instagram・TikTok・Threads の予約）が読める公開の URL が要る。Mac の npm run mkt:media が、運営の道具 ops_post の
-- upload_url（署名つきの URL・同じ名前には 1 回だけ置ける）で置き、14 日たったら ops_post の media_cleanup で消す。利用者のデータは入れない。
-- 書き込みは service_role（サーバー）だけ（公開の箱は読むだけ・ポリシーは作らない＝anon・authenticated は書けない）。冪等。
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sns-media', 'sns-media', true, 52428800, array['video/mp4', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
