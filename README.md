---
type: Guide
title: daiksud.me
description: Astro で動く個人ブログを手元で起動し、記事の執筆やサイトの開発を始める。
---

## daiksud.me

[daiksud.me](https://daiksud.me) は、技術の実験や個人プロジェクトについて書く日本語のブログです。
Astro で Markdown と MDX から静的なページを生成し、Cloudflare Workers で配信します。
[記事一覧](https://daiksud.me/posts)と [RSS](https://daiksud.me/rss.xml) には [Zenn](https://zenn.dev/daiksud) と [X](https://x.com/daiksud/articles) の記事も公開日順に掲載します。

### 手元でサイトを開く

[mise](https://mise.jdx.dev/) を用意し、リポジトリのルートで [mise.toml](mise.toml) の内容を確認してから実行します。
Node.js と pnpm のバージョンは [.node-version](.node-version) と [package.json](package.json) で指定しています。
開発サーバーの起動、型チェック、ビルドには Git と GitHub への接続が必要です。[手元の Zenn 原稿を使う方法](docs/writing.md#zenn-の記事を掲載する)もあります。

```sh
mise trust mise.toml
mise install
mise exec -- pnpm install --frozen-lockfile
mise exec -- pnpm run dev
```

ターミナルに表示されたローカル URL を開きます。

[記事の書き方](docs/writing.md)のサンプルを [src/content/posts](src/content/posts) に `my-post.md` として保存すると、`/my-post` でプレビューできます。

### ビルドする

開発サーバーを停止するか、別のターミナルで実行します。

```sh
mise exec -- pnpm run check
mise exec -- pnpm run build
```

型チェックとビルドが成功すると、`dist/` にページ、共有画像、`rss.xml` が生成されます。

### 目的別のガイド

| やりたいこと | 参照先 |
| --- | --- |
| 記事を書く、タグや共有画像を設定する | [記事の書き方](docs/writing.md) |
| ホームや記事の見た目を変える | [画面構成と日本語の組版](docs/development/layout.md) |
| テストを選ぶ、失敗時のログを調べる | [開発環境とテスト](docs/development/testing.md) |
| PR を出す、ラベルを管理する | [開発規約](CONTRIBUTING.md) |
| 必須チェックや自動承認の状態を調べる | [CI とレビュー](docs/development/ci.md) |
| 本番や Preview のビルドと配信を確認する | [Cloudflare へのデプロイ](docs/development/deployment.md) |
| 画面やフィードが満たす条件を調べる | [機能別の受入条件](docs/features)・[用語集](docs/glossary.md) |
