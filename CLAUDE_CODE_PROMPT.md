# Claude Code 自動化プロンプト

## このファイルについて
Claude Code（またはAntigravity）に渡すプロンプトのテンプレートです。
台本とスライドを入力として、mapping.json を自動生成させます。

---

## プロンプト例

```
あなたは研修動画制作の自動化アシスタントです。

以下の入力ファイルがあります:
- input/narration.srt: ナレーションの字幕ファイル（Vrewで生成）
- input/slides/: 画面資料のJPEG画像（01.jpg, 02.jpg, ...）

タスク:
1. narration.srt を読み込み、各字幕エントリの内容を確認してください。
2. slides/ フォルダ内の画像を確認してください。
3. 字幕の内容とスライドの順番を照らし合わせて、
   どのスライドがどの字幕番号の範囲に対応するかを判定してください。
4. 判定結果を input/mapping.json として出力してください。

mapping.json のフォーマット:
[
  {
    "slideFile": "01.jpg",
    "startSubIndex": 1,
    "endSubIndex": 3,
    "note": "このスライドの内容の要約"
  }
]

判定のヒント:
- スライドの画像内容（タイトルや図表）を参考にしてください
- 台本の話題の切り替わりポイントでスライドが変わることが多いです
- 1枚のスライドに対して複数の字幕が対応するのが通常です

その後、以下のコマンドを実行してください:
node scripts/generate-composition.mjs --input ./input
npx remotion render TrainingVideo out/video.mp4
```

---

## ワンライナー実行例

```bash
# Claude Code CLI で一発実行
claude -p "input/フォルダのSRTとスライドを分析して、mapping.jsonを生成し、動画をレンダリングしてください" --allowedTools bash,read,write
```
