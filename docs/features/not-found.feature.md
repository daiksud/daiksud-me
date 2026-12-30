---
type: Feature
title: サイト共通デザインの404ページ
description: サーバーがHTTP 404を返しながら、読者が存在しないページから別のページへ移動できる。
---

## Feature: サイト共通デザインの404ページ

静的な `404.html` では、共通のサイトレイアウトと既存のCloudflareの `404-page` 処理を使用します。記事として扱わず、記事一覧、タグ、RSS項目、メインナビゲーションには追加しません。

### Scenario: NOTFOUND-01 存在しないページを開く

- Given: 存在しないトップレベルのページ、または深い階層のページを要求する
- Then: 応答のステータスはHTTP 404である
- And: 要求したURLはリダイレクトされない
- And: ページが見つからなかったことを画面で説明する
- And: 共通ナビゲーションを維持する
- And: 本番では `noindex` を付けず、Preview では `X-Robots-Tag: noindex` を付ける

### Scenario: NOTFOUND-02 JavaScriptなしで別のページへ移動する

- Given: JavaScriptが無効になっている
- And: 深い階層にある存在しないURLをモバイル幅またはデスクトップ幅で開く
- Then: 共通スタイルが読み込まれ、ページがビューポート内に収まる
- And: 「ホーム」と「記事一覧」を利用でき、キーボードのフォーカスが見える
- When: いずれかの移動用リンクを選択する
- Then: 既存のリンク先が同じホストの同じタブで開く

### Scenario: NOTFOUND-03 競合する記事slugを拒否する

- Given: 記事のファイル名が `404.md` である
- When: サイトをビルドする
- Then: 対処方法が分かるルート競合エラーでビルドが失敗する

### 検証範囲

[404 ページのブラウザー検証](../../tests/acceptance/not-found.browser.mjs)を[読者の操作](../../tests/acceptance/reader.browser.mjs)から実行します。
ローカルでは[テストサーバー](../../tests/acceptance/server.mjs)が生成済みのエラーページを HTTP 404 で返します。
Cloudflare の応答は照合済みの Preview で確認します。存在しない URL を要求し、ステータス、本文、ヘッダー、リンクを検証します。

[ビルドテスト](../../tests/content.build.test.mjs)は[予約済みの slug との競合](posts.feature.md)を検証します。
記事、タグ、フィードへの掲載条件はそれぞれの受入テストで確認します。DNS やカスタムドメインの有効化、リリース操作は対象外です。
