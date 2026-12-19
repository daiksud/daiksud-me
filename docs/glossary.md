---
type: Reference
title: ブログの用語
description: 記事の分類、購読、記事内の移動に関する用語。
---

## 記事の分類

| 用語 | 定義 | コード上の名前 |
| --- | --- | --- |
| タグ定義 | 記事で利用できる識別子と表示色。YAML内の定義順に意味はない | `TagDefinition` |
| 使用中のタグ | 1件以上の記事から参照されているタグ定義 | `siteTags` |
| タグ参照 | 記事に指定されたタグの識別子。未定義の識別子はビルドエラーになる | `post.data.tags` |

[記事のタグ定義と参照](behavior/tags.feature.md)のルールを [indexPostTags](../src/lib/tags.ts) で適用し、[getBlogContent](../src/lib/content.ts) が各ページに渡します。

## RSS購読

| 用語 | 定義 | コード上の名前 |
| --- | --- | --- |
| RSSフィード | サイトのメタデータと、プロフィールを含む一覧掲載記事ごとの項目を収録した静的な購読用ドキュメント | `/rss.xml` |
| 要約 | フィードリーダーに渡す記事の説明。記事本文全体は含めない | `description` |
| フィード内の識別子 | 本番の記事の絶対URLと同じ値を持つ、安定した識別子。要約や更新日を編集しても変わらない | `guid` |
| 本番オリジン | すべてのビルド環境で購読用の絶対URLに使用する、設定済みの `https://daiksud.me` | Astroの `site` |

[RSS の購読と検出](features/rss.feature.md)・[フィードの生成処理](../src/pages/rss.xml.ts)を参照してください。

## 記事内の移動

| 用語 | 定義 | コード上の名前 |
| --- | --- | --- |
| 目次 | 対象となる見出しが2件以上ある場合に表示する、記事の節への静的なリンク一覧 | [TableOfContents](../src/components/TableOfContents.astro) |
| 対象となる見出し | 本文のh2またはh3見出し。表示名とIDは既存のMarkdownレンダラーが生成する | [`tocHeadings`](../src/layouts/PostLayout.astro) |

詳細は[記事の目次](features/table-of-contents.feature.md)を参照してください。
