---
type: Guide
title: 記事の書き方
description: 記事ファイルを作成し、タグや共有画像を設定して公開前の表示を確認する。
---

## 記事の書き方

[開発サーバーを起動](../README.md#手元でサイトを開く)して、記事を編集しながら表示を確認します。
以下のファイルパスはリポジトリのルートを基準にしています。

### 記事ファイルを作る

[src/content/posts](../src/content/posts) 直下に `my-post.md` を作り、次の内容を保存します。
Astro コンポーネントを使う記事は `.mdx` で作成できます。

```markdown
---
title: Astro でブログを作る
description: 最初の記事を追加して、一覧と本文の表示を確認します。
publishedAt: 2026-10-01
tags:
  - astro
  - development
---

## 記事を追加する

Markdown ファイルを用意します。

## 表示を確認する

記事一覧から新しい記事を開きます。
```

この例の URL は `/my-post` です。ファイル名から URL の末尾（slug）が決まるため、記事の先頭に `slug` は書きません。
`posts`、`tags`、`404` は予約済みで、使うとビルドが失敗します。`/posts/<slug>` へのページやリダイレクトは生成しません。
[プロフィール](../src/content/posts/profile.md) も `/profile` で読める記事として扱います。

### 記事の情報と見出しを決める

冒頭の `---` で囲んだ部分を frontmatter と呼びます。[記事のスキーマ](../src/content.config.ts) が各項目を検証します。

| 項目 | 指定方法 |
| --- | --- |
| `title` | 必須。空白だけのタイトルは使えません。ページの大見出しになります。 |
| `description` | 必須。記事一覧、リンクのプレビュー、RSS に使う要約です。空白だけにはできません。 |
| `publishedAt` | 必須。公開日を `2026-10-01` のように書きます。一覧と RSS は公開日の新しい順です。 |
| `updatedAt` | 任意。例は `2026-10-02` です。公開日時と異なると記事に更新日が表示されます。 |
| `tags` | 任意。[タグの定義](#タグを追加する)にある識別子を配列で指定します。省略するとタグは付きません。 |
| `ogImage`、`ogImageAlt` | 任意。[専用の共有画像と代替テキスト](#共有画像を選ぶ)を指定します。 |

公開日と更新日は日付または日時の文字列で指定し、空欄や真偽値、数値は使えません。更新日がない場合は項目ごと省略します。

記事タイトルはレイアウトが `h1` として表示します。本文は `##` から始め、`#` 見出しは使いません。
`##` と `###` が合計 2 件以上あると、[記事の目次](features/table-of-contents.feature.md) が自動で表示されます。

### Zenn の記事を掲載する

[daiksud/zenn](https://github.com/daiksud/zenn/tree/main/articles) の `articles/<slug>.md` に記事を書きます。
`published: true` の記事には `published_at: 2026-07-09 22:42` のように日本時間で初回公開日時を指定してください。日付だけの場合はその日の午前0時です。
下書きは `published: false` にし、公開日時を省略できます。

ブログはビルド時に同リポジトリの `main` を読み、公開日時を迎えた記事へのリンクを作ります。
冒頭の段落から100文字までを抜粋し、`topics` のうちブログで定義済みのタグと `#zenn` を付けます。
記事を下書きに戻すか原稿を削除すると、次のビルドでブログの一覧と RSS から外れます。
Zenn 上での削除は [Zenn の手順](https://zenn.dev/zenn/articles/zenn-cli-guide)に従います。

記事の変更が `main` に入ると[ブログの再ビルド](development/deployment.md#zenn-の記事を反映する)が始まります。
予約記事は公開日時以降の最初のビルドで掲載します。手元で別の原稿を試す場合は、記事ディレクトリの絶対パスを指定して起動します。

```sh
ZENN_ARTICLES_DIR=/path/to/zenn/articles mise exec -- pnpm run dev
```

### X の記事を掲載する

[X の記事一覧](https://x.com/daiksud/articles)から公開済みの記事を開き、[x-articles.yaml](../src/content/x-articles.yaml) に追記します。
URL の `/status/` に続く数字を引用符で囲んでキーにし、タイトル、要約、時差を含む公開日時、任意のタグを記入します。
公開日時は `2026-12-30T15:59:43+09:00` のように記入します。タイトルや要約に `: ` が含まれる場合は、値全体を引用符で囲みます。

公開日時を過ぎた次のビルドから、記事のタイトルは原文に、X のアイコンと「X」は著者の X 記事一覧にリンクします。
`#x` は自動で付きます。X での変更は自動で同期されないため、修正や削除もこのファイルに反映してください。
最後の1件を削除するときはファイルを空にして残します。

### タグを追加する

まず [src/content/tags.yaml](../src/content/tags.yaml) の `catalog.tags` に使いたいタグがあるか確認します。
新しいタグだけを既存の配列に追加します。次の例は定義済みの 2 件を抜き出したものです。

```yaml
catalog:
  tags:
    - slug: astro
      tone: blue
    - slug: development
      tone: pink
```

`slug` と `tone` は両方とも必須です。色は `blue`、`purple`、`green`、`pink`、`yellow`、`orange`、`cyan`、`muted` から選びます。
識別子は空にせず、空白を含めないでください。定義の重複や、記事から未定義のタグへの参照があるとビルドは失敗します。
表示順や集計方法は[タグの定義と参照](behavior/tags.feature.md)を参照してください。

### 共有画像を選ぶ

画像を省略すると、ビルド時に記事タイトル入りの PNG（1200×630px）が生成されます。
代替テキストは記事タイトルです。サンプル記事では `dist/og/my-post.png` を確認できます。

専用の画像を使う場合は、PNG、JPEG、WebP、GIF のいずれかをリポジトリに追加します。
例えば `src/content/posts/images/example.jpg` を保存し、記事ファイルからの相対パスを frontmatter に追記します。

```yaml
ogImage: ./images/example.jpg
ogImageAlt: コードとドキュメントを同じリポジトリで管理する構成図
```

`ogImageAlt` を省略すると記事タイトルが使われます。画像の URL、形式、寸法は [Open Graph のメタデータ](features/open-graph.feature.md) に反映されます。

### MDX で X の投稿を引用する

`.mdx` ファイルの frontmatter の後で [XPost](../src/components/XPost.astro) を読み込み、引用したい場所に配置します。
次の例の URL、引用文、投稿者、日付を元の投稿に合わせて置き換えます。

```mdx
import XPost from '../../components/XPost.astro';

<XPost url="https://x.com/example/status/123">
  <p>引用文</p>
  <p>投稿者名（@example）、投稿日</p>
</XPost>
```

外部スクリプトが読み込めない場合にも、[引用と元の投稿へのリンク](features/x-posts.feature.md) が読めるようにします。

### 公開前に確認する

1. `/posts` から記事を開き、タイトル、日付、本文、目次を確認します。
2. タグがある場合は記事のタグを選び、`/tags` の該当箇所へ移動できることを確認します。
3. [型チェックとビルド](../README.md#ビルドする)を実行し、共有画像と `dist/rss.xml` の要約を確認します。フィードのリンクにはローカルでも本番 URL を使います。

[記事の URL と表示](features/posts.feature.md)・[タグのナビゲーション](features/tags.feature.md)・[RSS の購読と検出](features/rss.feature.md)に詳しい受入条件があります。
変更の提出方法は[開発規約](../CONTRIBUTING.md)を参照してください。
