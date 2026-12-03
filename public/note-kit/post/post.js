// 📮 毎日の投稿のページ（2026-11-29）。データはページの中の <script type="application/json" id="kit">（scripts/marketing/post-kit.mjs が書く）。
(() => {
  const kit = JSON.parse(document.getElementById('kit').textContent);
  const $ = (s, el = document) => el.querySelector(s);
  const toastEl = $('#toast');
  let tt;
  const toast = (m) => { toastEl.textContent = m; toastEl.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('on'), 1600); };
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* 無くても使える */ } } };

  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
    }
    toast(`${what}をコピーしました`);
  }
  async function saveImage(src, name) {
    try {
      const blob = await (await fetch(src)).blob();
      const file = new File([blob], name, { type: blob.type || 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const w = window.open(src, '_blank'); // 開いた画像を長押しで保存
    if (!w) toast('画像を長押しして「写真に保存」');
  }
  const el = (tag, attrs = {}, kids = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else if (v != null) n.setAttribute(k, v); }
    for (const c of [].concat(kids)) if (c) n.append(c);
    return n;
  };
  const btn = (label, on, cls = '') => el('button', { class: `btn ${cls}`.trim(), type: 'button', onclick: on, text: label });
  const link = (label, href, cls = '') => el('a', { class: `btn ${cls}`.trim(), href, target: '_blank', rel: 'noopener', text: label });
  const preview = (text, label = '本文を見る') => text ? el('details', {}, [el('summary', { text: label }), el('pre', { text })]) : null;

  function step(day, id, title, when, body) {
    const key = `orime.post.${day.iso}.${id}`;
    const done = store.get(key) === '1';
    const box = el('input', { type: 'checkbox', 'aria-label': `${title}を出した` });
    box.checked = done;
    const card = el('section', { class: `step${done ? ' done' : ''}` });
    box.addEventListener('change', () => { store.set(key, box.checked ? '1' : '0'); card.classList.toggle('done', box.checked); });
    // 自動で予約される投稿（2026-12-03）: 手で出すと二重になるので印を付ける
    const auto = (day.autoSlots || []).includes(id);
    card.append(el('div', { class: 'head' }, [el('h2', { text: title }), auto ? el('span', { class: 'when', text: '🤖 自動' }) : when ? el('span', { class: 'when', text: when }) : null, el('label', { class: 'check' }, [box, '済'])]));
    body.forEach((b) => b && card.append(b));
    return card;
  }

  function renderDay(day) {
    const out = $('#day'); out.textContent = '';
    out.append(el('p', { class: 'theme', text: `${day.date}（${day.dow}）${day.theme}` }));
    // 自動で予約される日（2026-12-03 SNS の自動運転）: X・Threads・Instagram（リール）・TikTok は手で出さない＝二重になる
    out.append(el('p', { class: 'note', text: day.auto
      ? '🤖 の付いた投稿は、前の晩に自動で予約されます。手で出さないでください。手で出すのは 🤖 の無い投稿（note・ストーリー・カルーセル・【 】の残る投稿・返信つきの投稿・X の動画）だけ。'
      : '✋ この日はまだ自動で出ません（承認前）。手で出すか、Claude に「この週を承認」と伝えてください。' }));
    day.notes.forEach((n) => out.append(el('p', { class: 'note', text: n })));
    const P = day.posts;
    // note のハッシュタグ（2026-12-03）: 公開の画面の「ハッシュタグ」に 1 つずつ入れる。押すと 1 つコピー・「全部コピー」は空白区切り
    const tags = day.noteTags || [];
    const tagRow = tags.length ? [
      el('p', { class: 'label', text: '公開するときのハッシュタグ（押すと 1 つずつコピー）' }),
      el('div', { class: 'row' }, tags.map((t) => btn(t, () => copy(t, t), 'tag')).concat([btn('全部コピー', () => copy(tags.join(' '), 'ハッシュタグ'))])),
    ] : [];
    if (day.noteEdit) out.append(step(day, 'note', '1. note を公開', '朝', [el('div', { class: 'row' }, [link('note の下書きを開く', day.noteEdit, 'main'), day.noteUrl ? btn('公開の URL をコピー', () => copy(day.noteUrl, 'URL')) : null]), ...tagRow]));
    // X は朝（note の告知・画像）と夜（動画と問い・21:00）の 2 本（2026-12-03）。朝が無い日は X 1 本（note のあと）
    // 番号は出す順に 1 から（note の無い日・ストーリーの無い日も飛ばない）
    let no = 0;
    const num = () => { no += 1; return no; };
    if (day.noteEdit) num();
    const after = day.noteEdit ? 'note のあと' : '朝';
    // Threads も朝（画像）と夜（動画）に分ける日がある（2026-12-03 オーナー「Threads も朝と夜に分けて」）
    const posts = [
      ...(P.xam ? [['xam', 'X（朝・画像）', 'x', '朝'], ...(P.xnoon ? [['xnoon', 'X（昼）', 'x', '13:13']] : []), ['x', 'X（夜・動画）', 'x', '21:00']] : [['x', 'X', 'x', after]]),
      ...(P.thram ? [['thram', 'Threads（朝・画像）', 'threads', after], ['threads', 'Threads（夜・動画）', 'threads', '21:00']] : [['threads', 'Threads', 'threads', after]]),
    ].sort((a, b) => (a[3] === '21:00') - (b[3] === '21:00')); // 朝と昼の分を先に（並びは X → Threads のまま）
    const postStep = ([id, name, url, when]) => {
      const p = P[id]; if (!p) return;
      out.append(step(day, id, `${num()}. ${name}`, when, [
        // 動画の投稿は 1 枚目に動画・2 枚目に画像（2026-12-03 オーナー「X と Threads の動画は 1 枚目に動画を入れたい」）
        p.video ? el('p', { class: 'label', text: p.image
          ? `添えるもの：1 枚目＝動画 ${p.video}（iCloud の「orime SNS」・Instagram と同じ）／2 枚目＝下の画像`
          : `動画：${p.video}（Instagram と同じファイルを添える）` }) : null,
        p.image ? el('img', { class: 'img', src: `img/${p.image}`, alt: '', loading: 'lazy' }) : null,
        el('div', { class: 'row' }, [
          p.image ? btn('画像を保存', () => saveImage(`img/${p.image}`, p.image)) : null,
          link(`${name} で開く（本文入り）`, (url === 'x' ? 'https://x.com/intent/post?text=' : 'https://www.threads.net/intent/post?text=') + encodeURIComponent(p.text), 'main'),
        ]),
        el('div', { class: 'row' }, [btn('本文をコピー', () => copy(p.text, '本文')), p.reply ? btn('返信をコピー', () => copy(p.reply, '返信'), 'ok') : null]),
        preview(p.text), p.reply ? el('p', { class: 'label', text: `返信 1：${p.reply}` }) : null,
      ]));
    };
    posts.filter((x) => x[3] !== '21:00').forEach(postStep); // 朝と note のあと
    if (P.story) {
      const s = P.story;
      out.append(step(day, 'story', `${num()}. Instagram のストーリー`, 'note のあと', [
        el('img', { class: 'img tall', src: `img/${s.image}`, alt: '', loading: 'lazy' }),
        el('div', { class: 'row' }, [btn('画像を保存', () => saveImage(`img/${s.image}`, s.image), 'main'), s.link ? btn('リンクをコピー', () => copy(s.link, 'リンク')) : null, s.sticker ? btn('スタンプの文字をコピー', () => copy(s.sticker, 'スタンプの文字')) : null]),
        el('p', { class: 'label', text: `スタンプ →「リンク」→ 文字「${s.sticker || ''}」・写真とロゴの間に置く → ハイライト「説明書」へ` }),
      ]));
    }
    posts.filter((x) => x[3] === '21:00').forEach(postStep); // 夜の X（動画）は Instagram と同じ 21:00
    if (P.instagram) {
      const p = P.instagram;
      out.append(step(day, 'instagram', `${num()}. Instagram のリール`, '21:00', [
        el('p', { class: 'label', text: `動画：${p.video || ''}${p.seconds ? `（約 ${p.seconds} 秒）` : ''}　iCloud Drive の「orime SNS」→ 写真に保存してから` }),
        el('div', { class: 'row' }, [btn('説明欄をコピー', () => copy(p.text, '説明欄'), 'main'), link('Instagram を開く', 'https://www.instagram.com/')]),
        preview(p.text, '説明欄を見る'),
      ]));
    }
    if (P.tiktok2) {
      const p = P.tiktok2;
      out.append(step(day, 'tiktok2', `${num()}. TikTok（昼・出だし違い）`, '12:31', [
        el('p', { class: 'label', text: `動画：${p.video || ''}` }),
        el('div', { class: 'row' }, [btn('説明文をコピー', () => copy(p.text, '説明文'), 'main'), link('TikTok を開く', 'https://www.tiktok.com/')]),
        preview(p.text, '説明文を見る'),
      ]));
    }
    if (P.tiktok) {
      const p = P.tiktok;
      out.append(step(day, 'tiktok', `${num()}. TikTok`, '21:00', [
        el('p', { class: 'label', text: `動画：リールと同じ${P.instagram?.video ? `（${P.instagram.video}）` : ''}・BGM は声 100%・曲 10〜15%` }),
        el('div', { class: 'row' }, [btn('説明文をコピー', () => copy(p.text, '説明文'), 'main'), link('TikTok を開く', 'https://www.tiktok.com/')]),
        preview(p.text, '説明文を見る'),
      ]));
    }
  }

  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 日本時間
  const pick = kit.days.find((d) => d.iso === today) || kit.days.find((d) => d.iso > today) || kit.days[kit.days.length - 1];
  const bar = $('#days');
  kit.days.forEach((d) => {
    const b = el('button', { type: 'button', 'aria-pressed': d === pick ? 'true' : 'false' }, [`${d.date}`, el('small', { text: d.iso === today ? `${d.dow}・今日` : d.dow })]);
    b.addEventListener('click', () => { bar.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); renderDay(d); });
    bar.append(b);
  });
  if (pick) renderDay(pick);
})();
