---
type: Feature
title: MDX記事に引用したXの投稿
description: Xのウィジェットを読み込めない場合も、読者が引用文と出典を確認できる。
---

## Feature: MDX記事でXの投稿を読む

Markdown（`.md`）からMDX（`.mdx`）へ拡張子だけを変えても、[記事のURL](posts.feature.md)は変わりません。どちらも脚注と外部リンクを同じように処理します。

### Scenario: MDX-01 一覧から記事を見つけ、ウィジェットがなくても引用を読む

- Given: 最新の記事 `x-post.mdx` にタグがあり、本文にXの投稿の引用、表、脚注がある
- When: 読者がホーム、記事一覧、タグ一覧、RSSフィードのいずれかで記事を探す
- Then: どこからでも拡張子のない `/x-post` に移動できる
- When: JavaScriptが無効な状態、またはウィジェットを読み込めない状態で記事を開く
- Then: 引用文、投稿者名、投稿日を読める
- And: 「Xで投稿を見る」リンクは元の投稿のURLを新しいタブで開く
- And: 表と脚注を読める
- And: モバイル幅でもデスクトップ幅でも記事が画面から横にはみ出さない

### 埋め込みと検証範囲

[XPost](../../src/components/XPost.astro) は、引用と出典へのリンクを `blockquote.twitter-tweet` に含めます。このコンポーネントを使ったページだけが `https://platform.x.com/widgets.js` を非同期で読み込みます。ビルド時にoEmbedを呼び出さず、クライアント側のフレームワークも使いません。

Xの稼働状況、プライバシー設定、コンテンツブロッカーによってウィジェットを表示できない場合があります。[結合テスト](../../tests/content.build.test.mjs)では外部スクリプトへの通信を遮断し、JavaScriptの有効時と無効時の両方でMDX-01を検証します。

投稿の引用方法は[記事の書き方](../writing.md)を参照してください。外部仕様は[Xの投稿の埋め込み](https://docs.x.com/x-for-websites/embedded-posts/overview)と[AstroのMDX連携](https://docs.astro.build/en/guides/integrations-guide/mdx/)で確認できます。
