# LP をリッチに見せるための画像の指示文（2026-12-04）

> オーナー「リッチでわかりやすく、お金をかけている HP だと思われるように」「リッチなものにするために必要な画像があれば指示文章を作って」。
> いまの LP の写真は 2 枚（`world-basis`＝付箋の入った開いた本・`world-final`＝窓ぎわの本とカップ）。元の幅が約 1024 しかなく、大きく出すとぼけるので「小さく・控えめに」しか使えていない。
> **お金をかけて見える一番の近道は、大きく出しても崩れない、光の良い写真を数枚そろえること。** 下の 5 枚が揃えば、ヒーローを写真の上に組み直し、節の区切りを写真で入れられる。

## 0. 全部に共通の決まり

- **撮影か AI か**: 本物の写真が第一（スマホでも可・朝の窓ぎわの自然光で撮る）。AI で作ってもよい。LP に「写真はイメージです（AI で作成）」の注記は置かない（2026-12-04 オーナー「このような蛇足は不要」）。
- **写さないもの**: 人の顔（手だけは可）・実在の本の表紙と書名・読める本文・他社のロゴ・アプリの画面（画面はこちらで本物の画面写真を重ねる＝作った画面にしない）・文字。
- **世界観**: 生成り（オフホワイト）・木・紙・栗色（#8B4A2B 前後）が少し入る。朝〜昼の窓からの斜めの自然光・浅い被写界深度・静か。きらきら・未来的・青紫・ネオンは無し。
- **大きさ**: 長い辺 2400px 以上（できれば 3000）。JPEG か PNG。
- **置き場**: `company/lp-images/` に下のファイル名で置き、「LP の写真を置いた」と Claude に伝える → こちらで webp（480/960/1600/2400）に書き出して LP に組む。

---

## 1. `hero-desk`（ヒーローの舞台・いちばん大事）

**使う所**: PC はヒーローの右半分の大きな写真の上に、本物のアプリの画面（端末）を立てる。スマホは端末の後ろに写真を敷く。
**比率**: 横 16:10（3000×1875）と、縦 4:5（2400×3000）の 2 枚（同じ場面を引きと寄りで）。
**構図**: 画面の右 45% に何も無い木の机の面（ここに端末を重ねる）。左に開いた本と付箋とペン。

```
Editorial still-life photograph, top-down at a 35-degree angle, of a warm oak desk by a window in soft early-morning daylight. On the left third: an open hardcover book lying flat (pages blurred, no readable text, no cover visible), three small kraft-paper sticky tabs in muted terracotta and cream sticking out of the pages, a matte black fountain pen resting diagonally. A plain off-white ceramic cup of black coffee at the top-left edge, partly cropped. The right 45% of the frame is empty oak desk surface with gentle window-light shadow stripes — clean negative space for placing a phone later. Palette: warm off-white, honey oak, chestnut brown accents. Shallow depth of field, natural film grain, quiet and premium, like a Kinfolk magazine spread. No people, no hands, no phone, no logos, no text.
```

## 2. `scene-commute`（使う場面 1・朝の通勤）

**使う所**: 「使い方は、3 つだけ。」の上か、新しい「こんな時に」の帯（3 枚並び）。
**比率**: 4:5（2400×3000）。

```
Candid lifestyle photograph of a commuter's hands on a quiet morning train: one hand holds a closed business paperback with a single terracotta sticky tab, the other hand holds a smartphone with the screen facing down onto the book. Wool coat sleeve, soft window light passing by, shallow depth of field with blurred train interior. Warm neutral palette (charcoal, camel, off-white). Face not visible, no readable text, no book cover design, no logos. Natural, documentary, premium.
```

## 3. `scene-1on1`（使う場面 2・1on1 の前）

**比率**: 4:5（2400×3000）。

```
Editorial photograph of a small meeting-room table just before a one-on-one: a closed notebook, an open business book with two sticky tabs, a pen, and two glasses of water, soft daylight from a large window, light wood and white walls, one empty chair slightly pulled out. Calm, focused, minimal Japanese office aesthetic. No people, no faces, no screens, no readable text, no logos. Warm neutral palette with a small chestnut-brown accent (a leather notebook). Shallow depth of field.
```

## 4. `scene-night`（使う場面 3・夜に読む）

**比率**: 4:5（2400×3000）。

```
Intimate photograph of a reading corner at night: a warm brass desk lamp casting a soft pool of light on an open book with a few sticky tabs, a ceramic mug, a wool throw on an armchair edge. Deep warm shadows, amber and chestnut tones, cozy and quiet. No people, no faces, no readable text, no book cover design, no logos, no phone. Shot like a high-end interior magazine, natural grain.
```

## 5. `paper`（紙の地・料金と最後の入口の背景）

**使う所**: 料金の区画と最後の入口の地に、ごく薄く（不透明度 6〜10%）重ねて「上質な紙」の手ざわりを出す。
**比率**: 正方形 2048×2048・**継ぎ目なく繰り返せる（seamless tile）**。

```
Seamless tileable texture of high-quality off-white Japanese washi / cotton paper, very subtle natural fibers and gentle tooth, even soft lighting with no shadows or vignetting, neutral warm white (#F7F5F1). Flat, uniform, no folds, no stains, no text. Designed to repeat seamlessly as a website background.
```

---

## 6. 写真が届いたら、こちらで変えること（予定）

1. ヒーロー（PC）: `hero-desk` を右半分いっぱいに角丸 12 で敷き、その上に本物のアプリの画面を立てる（今の端末と一節のカードはそのまま重ねる）。マウスでの傾きはそのまま。
2. ヒーロー（スマホ）: 端末の後ろに縦の `hero-desk` を敷く。
3. 「使う場面」の帯: 3 枚（通勤・1on1 の前・夜）を横に並べ、それぞれに 1 行（「朝の電車で、昨日の一行を思い出す」など）。スマホは横送り。
4. 料金・最後の入口: `paper` をごく薄く敷く。
5. 「1 画面に 1 枚まで」「元の大きさを超えて引き伸ばさない」（DESIGN.md の LP の写真）は守る。`DESIGN.md` と `SPEC.md` も同じコミットで直す。


## 7. 届いた（2026-12-04）
5 枚とも届いた（元は `company/lp-images/*.jpg`・`node scripts/lp-photos.mjs` で `public/lp/photo-*.webp`）。ヒーロー＝`hero-desk`（`VITE_LP_HERO=desk`・前の絵は `?hero=talk`）・使う場面の帯「読んだ本を、毎日の仕事に。」＝3 枚（会話の見本と答えのもとの間）・紙＝料金と最後の入口の地（明るい設定だけ）。注記と説明の 1 行は置かない。

同日オーナー「冒頭の画像は以前のイメージイラストが良い」で、ヒーローはイラスト（`talk`）に戻した。`hero-desk` は `?hero=desk` で見られる形として残す。料金の節もやめたので、紙の地は最後の入口だけ。
