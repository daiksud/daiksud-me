---
type: Feature
title: 個別記事のルートと共通表示
description: ルート直下のURLで記事とプロフィールを読み、記事一覧やタグ一覧から移動するための受入条件。
---

## Feature: ルート直下のURLで個別記事を読む

読者は記事とプロフィールを同じ表示形式で読み、記事一覧やタグ一覧からそれらに移動できます。

### Scenario: POST-06 ブログとZennの記事を公開日順に探す

- Given: サイト内の記事と、daiksud/zenn の公開記事、下書き、公開予約中の記事がある
- When: サイトをビルドする
- Then: 記事一覧とRSSには公開日時を迎えた公開記事だけが新しい順に並び、ホームには同じ総件数と最新3件が表示される
- And: 公開記事が4件以上あるときだけ、ホームの「最新の記事」ペインの末尾に「もっと読む」が表示される
- And: 「もっと読む」の左端は記事タイトルの左端と揃い、リンクから同じタブで記事一覧（`/posts`）を開ける
- And: Zennの記事には日本時間での公開日、掲載元、タイトル、本文の抜粋とタグが表示される
- And: タイトルからZennの原文を新しいタブで開ける。サイト内にはその個別ページも共有画像も生成しない
- And: 公開記事で `published_at` が未指定または不正な場合、ファイル名を示してビルドが失敗する

### Rule: ファイル名で個別記事のルートを決める

#### Scenario: POST-01 複数の記事に移動する

- Given: `fixture-post.md` と `second-post.md` が存在する
- When: サイトを生成する
- Then: `/fixture-post` と `/second-post` で記事を読める
- And: ホーム、記事一覧、タグ一覧、本文内の内部リンクがルート直下の記事URLを参照する
- And: `/posts/<slug>` にはページもリダイレクトも生成しない
- And: `/posts` と `/tags` の一覧ページを維持する
- And: 個別記事ではナビゲーションの「記事一覧」を選択状態にするが、一覧ページを現在のページとして示さない

#### Scenario: POST-02 記事名が既存のルートと競合する

- Given: MarkdownまたはMDXの記事のslugが `posts`、`tags`、`404` のいずれかである
- When: サイトを生成する
- Then: 競合するslugを示してビルドが失敗し、記事一覧、タグ一覧、[404ページ](not-found.feature.md)を上書きしない

### Rule: プロフィールにも共通の記事表示を使う

#### Scenario: POST-03 プロフィールを読む

- Given: [profile.md](../../src/content/posts/profile.md) に詳しいプロフィールがある
- When: 読者が「プロフィール」メニューから移動する
- Then: `/profile` で記事を読める
- And: 他の記事と同じ日付・タグ・一覧掲載のルールに従う
- And: ホームの短い紹介を「自己紹介」ペインとして維持し、詳しいプロフィールへのリンクを設ける

#### Scenario: POST-04 記事の冒頭を読む

- Given: `fixture-post.md` と `profile.md` が存在する
- When: 読者が各記事を表示する
- Then: 記事ペインの「記事」見出しは表示しない
- And: 最初のターミナル行はそれぞれ `cat fixture-post.md` と `cat profile.md` である
- And: 記事タイトルの見出しとアクセシブルな記事名を維持する

ビルドの成功と拒否の契約は [content.build.test.mjs](../../tests/content.build.test.mjs) に対応します。そのフィクスチャのブラウザー検証では、読みやすいMarkdown、メタデータ、タグ一覧、記事への内部リンク、旧階層ルートが存在しないことを確認します。

[reader.browser.mjs](../../tests/acceptance/reader.browser.mjs) のブラウザー検証でPOST-01、POST-03、POST-04を確認します。フィクスチャのビルドテストではPOST-02と不正なタグの検証を維持します。デプロイ先での操作では、フィクスチャの内容が公開されていると仮定せず、実際の一覧からリンクを選びます。
