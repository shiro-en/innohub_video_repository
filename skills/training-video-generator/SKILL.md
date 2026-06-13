---
name: training-video-generator
description: |
  Generate corporate training videos from a narration script (.docx or .txt) and slide images.
  Use this skill whenever the user wants to create a training video, narration video, or
  presentation-style video from text scripts and slides. Also trigger when the user mentions
  "研修動画", "ナレーション動画", "training video", "remotion-training-video", or asks to
  convert a script/document into a video with voiceover.
---

# Training Video Generator

**DOCX/TXT script + Slide images → Azure TTS audio → Remotion render → MP4 video**

Project: `~/Documents/GitHub/remotion-training-video/`

## 最重要ルール

### テロップ文字数制限（厳守）

- **1行あたり必ず40字以内**（超過禁止）
- **1回のテロップ表示は最大2行**（3行以上は絶対禁止）
- `+`プレフィックスで結合する場合も、各行が40字以内であること
- 3行以上になる場合は行を分割して別テロップにする
- script.txt生成後に全行を確認し、40字超・3行以上の行がないかチェックすること

### 台本の忠実な再現（明示ルール）

- **ナレーション台本(docx/txt)は原本の内容をそのままナレーション・テロップとして使用する**
- 短縮・要約・言い換え・省略は一切禁止
- docxから変換する際は、変換後にdocxと全文比較して欠落がないか必ず検証すること
- 比較方法: Python zipfile+xml.etreeでdocx全段落を抽出し、script.txtの各行と先頭40文字で照合

## パイプライン実行順序

```
0. スライド画像をPDFから抽出（毎回必須）
   mutool draw -F png -r 144 "元のPDF" -o input/slides/%02d.png
   cp input/slides/*.png public/slides/
   ※ リポジトリに前回制作のスライドが残っていても、必ず最新のPDFから再生成すること
   ※ 古いPNGをそのまま流用しないこと（前回動画のスライドが混入する原因になる）

1. script.txt を準備（docxから変換 or 手動作成。docx内に「#スライド1」等を記載しておく）
2. node scripts/generate-audio.mjs        → narration.mp3 + narration.srt + mapping.json(自動生成)
3. ？タイミングトリムをnarration.srtに適用 → SRT後処理スクリプト
4. node scripts/generate-composition.mjs   → src/generated-data.js
5. node node_modules/.bin/remotion render TrainingVideo out/video.mp4 --codec h264
   ※ Node.js v22以降で npx が EPERM エラーになる場合があるため、直接パスを使用する
6. 完成後にアーカイブ保存（必須）
   bash scripts/archive-video.sh "動画名"
   例: bash scripts/archive-video.sh "3-1-6_役割設定（ロールプロンプト）の威力"
   → archive/動画名/ フォルダに script.txt, script.docx, mapping.json,
     narration.mp3, narration.srt, slides/*.png, 完成MP4 をまとめて保存
   ※ 新しい動画を作るときに input/ や public/slides/ が上書きされるため、必ずアーカイブすること
```

## script.txt フォーマット

```
# コメント行（無視される）
# --- スライド 1 ---           ← スライド番号を明記
1行目のテロップテキスト
2行目のテロップテキスト

# --- スライド 2 ---           ← 空行でスライド区切り
3行目のテロップテキスト
+4行目は3行目と結合して2行テロップ  ← +プレフィックスで2行結合
```

| 記法 | 効果 |
|------|------|
| `1行 = 1テロップ` | 1文1行（厳守） |
| 空行 | スライド区切り |
| `#` | コメント（無視） |
| `+` プレフィックス | 直前行と結合して2行テロップ（同一ボックス内表示） |
| `{漢字\|よみがな}` | TTS読み仮名指定（テロップには漢字のみ表示） |
| `{文字\|}` | テロップに表示するがTTSでは読み上げない |
| `[pause:Nms]` | N msのポーズ挿入 |
| `（英語のカタカナ読み）` | 英語直後の読み仮名括弧（例: `（チェーン・オブ・ソート）`）は**削除すること**。テロップに不要な括弧が表示され、TTSでも読まれるため |

## ユーザー辞書（読み仮名固定ルール）

これらの単語は毎回 `{単語|よみがな}` 記法で読み仮名を指定すること。

数字・英略語・熟語・難読語は積極的に `{単語|よみがな}` を付けること。

| 単語 | 正しい読み | 記法例 |
|------|-----------|--------|
| 口調 | クチョウ | `{口調\|クチョウ}` |
| 断定的 | ダンテイテキ | `{断定的\|ダンテイテキ}` |
| 企画書 | キカクショ | `{企画書\|キカクショ}` |
| 真逆 | マギャク | `{真逆\|マギャク}` |
| 1対1 | いちたいいち | `{1対1\|いちたいいち}` |
| MECE | ミーシー | `{MECE\|ミーシー}` |
| 型 | かた | `{型\|かた}` |
| 方（かたの意） | かた | `{方\|かた}` |
| 属人的 | ぞくじんてき | `{属人的\|ぞくじんてき}` |
| 留めて | とどめて | `{留め\|とどめ}て` |
| 100選 | ひゃくせん | `{100選\|ひゃくせん}` |
| 30代 | サンジュウダイ | `{30代\|サンジュウダイ}` |
| 間に合わせたい | まにあわせたい | `{間に合わせたい\|まにあわせたい}` |
| A4 | エーヨン | `{A4\|エーヨン}` |
| 成果物 | せいかぶつ | `{成果物\|せいかぶつ}` |
| NG | エヌジー | `{NG\|エヌジー}` |
| 空（からの意） | から | `{空\|から}` |
| サポート | サポオト | `{サポート\|サポオト}` |
| レポート | レポオト | `{レポート\|レポオト}` |
| 一言一句 | イチゴンイック | `{一言一句\|イチゴンイック}` |
| 生地 | キジ | `{生地\|キジ}` |
| 上（うえの意） | うえ | `{上\|うえ}` |
| 迷う | マヨウ | `{迷う\|マヨウ}` |
| 血肉 | チニク | `{血肉\|チニク}` |
| 地頭 | じあたま | `{地頭\|じあたま}` |
| 深掘り | ふかぼり | `{深掘り\|ふかぼり}` |
| ＝（全角イコール） | イコオル | `{＝\|イコオル}` |
| 道しるべ | みちしるべ | `{道しるべ\|みちしるべ}` |
| 凄まじい | すさまじい | `{凄まじい\|すさまじい}` |
| 日々（語頭が聞こえづらい場合） | ひび | `[pause:100ms]{日々\|ひび}` |

## 音声生成ルール（generate-audio.mjs）

### ボイス設定
- Voice: `ja-JP-KeitaNeural`
- Rate: `0.95`, Pitch: `+6%`, Style: `chat`, StyleDegree: `1.2`, Volume: `+15%`

### SSML変換ルール（適用順序）

| 変換元 | 変換先 | 説明 |
|--------|--------|------|
| `{漢字\|よみがな}` | `<sub alias="よみがな">漢字</sub>` | 読み仮名指定 |
| `{文字\|}` | （空文字） | 読み上げから除去 |
| `[pause:Nms]` | `<break time="Nms"/>` | カスタムポーズ |
| `、` | `、<break time="300ms"/>` | 読点ポーズ |
| `→` | `→<break time="200ms"/>` | 矢印ポーズ |
| `：` | `：<break time="200ms"/>` | コロンポーズ |
| `…` | `、` | 三点リーダーを読点と同じポーズ長に |
| `！` | `、` | 感嘆符を読点と同じポーズ長に |
| `？` | `、` | ？の長い自然ポーズを、と同じ長さに短縮（SSMLのみ） |
| `」と` | `」<break time="150ms"/>と` | 引用助詞ポーズ |
| `」「` | `」<break time="150ms"/>「` | 隣接鉤括弧ポーズ |
| `・` | `・<break time="150ms"/>` | 中黒ポーズ |

### グループ合成
- 行末が句読点(`、。！？`)や`」と`で終わらない連続行は `[pause:100ms]` で連結してまとめてTTS合成
- これによりテロップ間の不自然なポーズを防止

### レートリミット対策
- API呼び出し間隔: 2秒
- 429エラー: 指数バックオフ（3〜45秒）で最大8回リトライ
- 401エラー: トークン再取得してリトライ

## mapping.json（自動生成）

### 仕組み
- `generate-audio.mjs` が script.txt の `# --- スライド N ---` コメントを読み取り、正しいmapping.jsonを自動生成
- docxに `#スライド1`、`#スライド2` 等と記載しておけば、変換後のscript.txtに `# --- スライド 1 ---` として反映される
- **スライドコメントがない場合**は従来通り空行でスライド区切り（フォールバック）

### docx側の書き方
```
#スライド1
みなさん、日々の業務の中で...（1枚目のスライドのナレーション）

#スライド2
実は、この「なる早」や...（2枚目のスライドのナレーション）
```

### 対応するコメントパターン（正規表現: `/^#\s*-*\s*スライド\s*(\d+)/i`）
- `#スライド1` ← docxで書くシンプルな形式
- `# スライド 1`
- `# --- スライド 1 ---` ← generate-audio.mjs用の正式形式

### 構造
```json
[
  {"slideFile": "01.png", "startSubIndex": 1, "endSubIndex": 7, "note": "スライド1"},
  {"slideFile": "02.png", "startSubIndex": 8, "endSubIndex": 16, "note": "スライド2"}
]
```

### 注意事項
- `+`プレフィックス行はエントリとしてカウントされない（直前行に結合されるため）
- mapping.jsonが期待通りか確認するには、generate-audio.mjs実行後の出力を確認

## ？タイミングトリム（SRT後処理）

SRTテキストが `？」[との、]*` パターンで終わるエントリのendTimeを0.5秒削減する。

```javascript
// 対象判定: /？」[との、]*\s*$/ にマッチするエントリ
// 処理: endTime -= 500ms
// ガード: endTime >= startTime + 500ms を保証
// ギャップ防止: 次エントリのstartTimeとの間にギャップが生じた場合、
//              前エントリのendTimeを次のstartTimeまで延長して埋める
```

## SRTタイミング調整ガイド

テロップの切り替えタイミングを調整する場合：

### テロップ切り替えが早すぎる場合
**現在表示中のテロップグループの末尾に `[pause:Nms]` を追加**してdurationを延ばす。

```
# 例：このテロップの表示が短すぎる場合
このテロップを長く表示したい。[pause:400ms]
```

### 読み上げ間に間が必要な場合
該当行の先頭（またはポーズを入れたい位置）に `[pause:Nms]` を追加する。

```
# 例：「するとAIは、」の前に間を入れる
[pause:500ms]するとAIは、
```

### 調整の目安
- 切り替えタイミングの調整: **300〜600ms** 程度
- 短い間: 100〜200ms
- 通常の間: 300〜500ms
- 長い間（場面転換等）: 600〜1000ms

## テロップスタイリング（Subtitle.jsx 確定仕様）

### 1行テロップ
```jsx
padding: "14px 20px 16px"   // top: 14px, left/right: 20px, bottom: 16px
lineHeight: 1.05
maxWidth: 1860
// 外側divに lineHeight: 1.8 を設定（縦位置調整用）
```

### 2行テロップ
```jsx
padding: "12px 22px 14px"   // top: 12px, left/right: 22px, bottom: 14px
lineHeight: 1.25
```

### 共通スタイル
```jsx
fontSize: 46
fontWeight: 700
fontFamily: '"Noto Sans JP", "Hiragino Sans", "Yu Gothic", sans-serif'
backgroundColor: "rgba(0, 48, 123, 0.85)"   // 紺色背景
color: "#FFFFFF"
borderRadius: "16px"
letterSpacing: "-0.01em"
textShadow: "0px 3px 0px rgba(0,0,0,0.75)"
position: absolute, bottom: 27px, 中央寄せ
```

### 調整ガイド
- 背景縦幅を広く/狭くする → top/bottom padding を **2px単位** で増減
- 表示テキストから `。` は全て除去

## 自動改行アルゴリズム（insertNaturalBreak）

38文字超の1行テロップを自然な位置で2行に分割する（1行あたり上限は40字）。

### 優先順位
| 優先度 | 分割位置 | 説明 |
|--------|----------|------|
| P0 | 文中の `。` | 常に文境界で分割（末尾の。は除く） |
| P1 | `、`（読点） | 中点に最も近いもの |
| P2 | 鉤括弧パターン | `」`＋助詞の後 or `「`の前 |
| P3 | `のかと` | 名詞節の終わり |
| P4 | `は` `が` `を` | 強助詞 |
| P5 | `て` | 補助動詞の前を除く（ている/ていく/てくる等） |
| P6 | `に` `で` `も` `の` | 弱助詞 |
| P7 | 中点 | フォールバック |

### ルール
- 改行位置は全体の **25%〜75%** の範囲に限定
- `という`、`である` は**分割しない**
- `breakOverrides` Map でエッジケースを手動指定可能（key=SRTテキスト全文, value=分割位置インデックス）
- **テロップは最大2行まで。3行以上になる場合は script.txt で行を分割すること**
- 目安: 38文字超 かつ分割後も38文字超になりそうな行は積極的に2行に分割
- 1行の上限は40字。40字を超える行は必ずscript.txtで分割すること

## BGM

- 音量: `0.15`（ナレーション対比）
- ループ再生
- **最後3秒間でフェードアウト**（音量を線形に0に）
- TrainingVideo.jsx の `<Audio>` コンポーネントで制御

## スライドトランジション

- ページカール方式（SlideDisplay.jsx）
- 24フレーム（0.8秒）のアニメーション
- 8フレーム先行開始（スライド切替ポイントの前からトランジション開始）

## 動画仕様

- 解像度: 1920×1080 (Full HD)
- FPS: 30
- コーデック: H.264
- 最後に2秒の余白（最終テロップ後）

## 出力ファイル名

- PDFまたはDOCXのファイル名から拡張子を除いた名前を使用する
- 例: `3-1-4_AIに"考えさせる"プロンプト技術.pdf` → `out/3-1-4_AIに"考えさせる"プロンプト技術.mp4`

## Prerequisites

- Node.js + npm dependencies (`npm install`)
- Azure Speech Service credentials:
  ```bash
  export AZURE_SPEECH_KEY="your-key"
  export AZURE_SPEECH_REGION="japaneast"
  ```
- `.env` ファイルでも設定可能

## 助詞直後の語頭が聞こえづらい問題（ja-JP-KeitaNeural の特性）

`ja-JP-KeitaNeural` は助詞「は／が／を」の後に続く語の語頭を、前後と自然につなぐために**発音を圧縮・短縮**することがある。特に「〜は + 名詞語頭」の境界で発生しやすい。

**対策:** 助詞の直後に `[pause:100ms]` を挿入する。

例:
- `AIは無数にある` → `AIは[pause:100ms]無数にある`
- `他社はどこを想定` → `他社は[pause:100ms]どこを想定`
- `私たちはその質問` → `私たちは[pause:100ms]その質問`

## トラブルシューティング

| 問題 | 対処 |
|------|------|
| テロップが消えて空白が出る | SRTのギャップチェック → 前エントリのendTimeを次のstartTimeまで延長 |
| mapping.jsonがおかしい | generate-audio.mjsの自動生成が原因。手動で正しいマッピングを書き戻す |
| Azure 429エラー | 自動リトライが働く。頻発する場合はAPI呼び出し間隔を延長 |
| 台本が不足している | docxと全文比較して欠落を検出。`+`プレフィックスや読み仮名記法に注意 |
| 長いテロップが見切れる | 38文字以下に分割するか、`+`プレフィックスで2行テロップにする |
| ？の後のポーズが長い | SSML側で？→、に置換済み。さらに調整が必要ならSRTトリムも適用 |
| 単語の頭が聞こえづらい | 助詞「は/が/を」直後なら `[pause:100ms]` を助詞の直後に挿入。その他は `[pause:150ms]`〜`[pause:200ms]` を当該語の直前に挿入 |
| スライド画像が前回の動画のものになっている | リポジトリに前回のスライドが残存。Step 0 の mutool draw で必ず再抽出すること |
