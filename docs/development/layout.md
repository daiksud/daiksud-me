---
type: Reference
title: 画面構成と日本語の組版
description: ホームのペイン、記事レイアウト、文字組みを変更するときの参照先と表示ルール。
---

## 画面構成と日本語の組版

画面の案内、読み上げ用ラベル、ページ情報、ドキュメントは日本語で書きます。
ブランド名、コマンド、URL、設定キー、タグの slug は元の表記を使います。
サイト名 `daiksud.me`、プロンプト `daiksud@kawasaki:~$`、所在地 `Kawasaki, Japan` の値は [site.ts](../../src/config/site.ts) で管理します。

### ホームのペイン

画面、設計、CSS、テストでは、コンテンツを区切る領域を **ペイン** と呼びます。
名称は [tmux](https://github.com/tmux/tmux/wiki/Getting-Started#sessions-windows-and-panes) と [herdr](https://herdr.dev/docs/concepts/#pane) に由来します。
ターミナル風の表示に、セッション管理やペインの分割・移動・サイズ変更の機能はありません。

| ペイン | CSS クラス | 内容 |
| --- | --- | --- |
| サイドバー | `sidebar-pane` | ホーム、記事一覧、タグ一覧、プロフィールへのリンクと使用中のタグ |
| ウェルカム | `welcome-pane` | サイトの概要と `ls` の出力を模したページ内目次 |
| 記事 | `posts-pane` | 最新の 3 件と全記事数。続きがあるときは記事一覧へのリンク。記事がないときはその案内 |
| 自己紹介 | `about-pane` | アバター、名前、活動内容、所在地、紹介文、詳しいプロフィールへのリンク |
| 作ったもの | `projects-pane` | 制作物の名前と概要、各 GitHub リポジトリとリポジトリ一覧へのリンク |
| フッター | `footer-pane` | 締めのプロンプト、GitHub、X、Zenn、RSS へのリンクと著作権表示 |

6 つのペインは [Pane.astro](../../src/components/Pane.astro) を使います。
外枠は `pane`、共通の見出しや補足には `pane-heading`、`pane-label`、`pane-link`、`pane-footnote` を使います。

- [SiteLayout.astro](../../src/layouts/SiteLayout.astro) はサイドバー（`aside`）とフッター（`footer`）を同名のグリッド領域 `sidebar`、`footer` に配置します。ブランド名とタグラインを表示する上部バーはペインに含めません。
- [Home.astro](../../src/components/Home.astro) は残りの 4 つを `dashboard` 直下の `section` として配置します。ウェルカムはコマンド行と `h1` から始め、ほかの 3 つには共通のペイン見出しを付けます。

画面幅 1280px で共通ナビゲーションの位置が、1000px で「自己紹介」と「作ったもの」の並び方が変わります。
変更時は[ナビゲーションとホームの目次](../features/navigation.feature.md)に沿って、余白、リンク先、キーボード操作を確認します。

### 記事と目次

[PostLayout.astro](../../src/layouts/PostLayout.astro) はプロフィールを含むすべての記事に共通です。
冒頭のコマンドは MDX の記事でも `cat <slug>.md` と表示します。
記事と目次の幅は間隔を含めて最大 1200px です。画面幅 1000px 以上では目次に 208px を割り当てます。
表示条件とスクロール時の動作は[記事の目次](../features/table-of-contents.feature.md)、本文の後のリンクは[記事末尾のナビゲーション](../features/article-navigation.feature.md)で確認します。

### 日本語の組版

[共通スタイル](../../src/styles/global.css)と記事レイアウトを合わせて確認します。
以下の px 換算はルートの文字サイズが 16px の場合です。

| 対象 | 指定 |
| --- | --- |
| 本文 | 行高は 1.85。画面幅 1280px 以上で 18px、未満で 16px |
| 記事タイトルとサイトのタグライン | タイトルは最大 36px、タグラインは 14px |
| 記事ペインの内側の余白 | 基本は 24px、画面幅 640px 以下で 20px |

記事のヘッダー、本文、下部ナビゲーションは左右の余白を揃え、ペイン内の幅を使い切ります。
本文だけに固定の `max-width` を設けることは避けます。

日本語の本文は `word-break: normal` の後に `word-break: auto-phrase` を指定し、未対応のブラウザーでも折り返せるようにします。
改行できる位置を明示したい場合は `<wbr>` を使います。見出しに `font-feature-settings: "palt"` と `text-wrap: balance` を使い、本文には `balance` を指定しません。
[Chrome の日本語組版の解説](https://developer.chrome.com/blog/css-i18n-features)も参照してください。
