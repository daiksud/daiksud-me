---
type: Feature
title: RSSの購読と検出
description: 読者が要約フィードを見つけ、安定した本番URLで元の記事を開ける。
---

## Feature: 記事を購読する

読者は共通レイアウトを使うサイトのどのページからでもRSSフィードを見つけ、フィードリーダーから元の記事を開けます。

### Rule: フィードを記事一覧に合わせる

#### Scenario: RSS-01 公開記事のフィードを読む

- Given: 記事にプロフィールが含まれ、それぞれ公開日が異なる
- When: 静的サイトをビルドする
- Then: `/rss.xml` にサイトのタイトル、説明、本番へのリンクが含まれる
- And: 一覧に掲載される各記事が、公開日の新しい順で1回ずつ現れる
- And: 各項目にタイトル、要約、最初の公開日、記事への絶対リンクが含まれる
- And: 各項目に、サイトに表示するタグが重複のないカテゴリとして含まれる
- And: 記事のリンクとGUIDには、掲載元に応じて `https://daiksud.me/<slug>`、`https://zenn.dev/daiksud/articles/<slug>`、`https://x.com/daiksud/status/<id>` を使用する
- And: フィードには記事のHTML全文ではなく要約を含める

#### Scenario: RSS-02 要約が変わっても識別子を維持する

- Given: 公開済みの記事に既存のフィード項目がある
- When: その説明と更新日を変更し、サイトを再ビルドする
- Then: 要約は変わるが、GUIDと最初の公開日は変わらない

#### Scenario: RSS-03 XML内のテキストを維持する

- Given: 記事のタイトルと要約に日本語とXMLで特別な意味を持つ文字が含まれる
- When: リーダーがフィードをXMLとして解析する
- Then: 元のタイトルと要約のテキストが維持される

#### Scenario: RSS-04 空のフィードを読む

- Given: 記事コレクションが空である
- When: サイトをビルドする
- Then: `/rss.xml` が、サイトのメタデータを持ち、項目がない有効なRSSになる

### Rule: 読者がフィードを見つけて開ける

#### Scenario: RSS-05 本番フィードを検出する

- Given: 読者がホーム、記事一覧、タグ一覧、プロフィール、または記事を開く
- When: リーダーがページのHTMLのheadを調べる
- Then: RSSのalternateリンクが1つあり、`https://daiksud.me/rss.xml` を指す
- And: RSSチャンネルのAtom形式の自己参照リンクが `https://daiksud.me/rss.xml` を指す
- And: 検出用リンク、チャンネルのリンク、記事のリンク、GUIDで、本番オリジンがローカルやPreviewのホストに置き換わらない

#### Scenario: RSS-06 フッターからフィードを開く

- Given: 読者がデスクトップまたはモバイルのビューポートを使用している
- When: キーボードで共通フッターに移動する
- Then: 表示されたRSSリンクにフォーカスを当て、`/rss.xml` を開ける
- And: RSSまたはXMLのContent-Typeで応答が成功する
- And: 既存のナビゲーションとフッターのリンクを引き続き利用できる

### 検証範囲

フィクスチャによる結合テストでは、独立したコンテンツと解析したXMLを使ってRSS-01〜RSS-04を検証します。共通の読者の操作では、ローカルと照合済みのPreviewビルドでRSS-05とRSS-06を検証します。RSS の応答は本番では `noindex` がなく、Preview では `X-Robots-Tag: noindex` があることを確認します。ローカルのテストサーバーはCloudflareのヘッダーを再現しません。本番の検証には `https://daiksud.me/rss.xml` を使用します。本番オリジンを設定しても、DNSやCloudflareのカスタムドメインは設定されません。
