export interface TagDefinition {
  slug: string;
  tone: string;
}

interface TagSource {
  id: string;
  data: {
    tags: readonly string[];
  };
}

export function zennTagSlugs(topics: readonly string[], defined: ReadonlySet<string>) {
  const tags = new Set<string>();
  for (const topic of topics) {
    if (defined.has(topic)) tags.add(topic);
  }
  tags.add('zenn');
  return [...tags];
}

export function indexPostTags<T extends TagSource>(
  posts: readonly T[],
  definitions: readonly TagDefinition[],
) {
  const groups = new Map<string, { tag: TagDefinition; posts: T[] }>(
    definitions.map((tag) => [tag.slug, { tag, posts: [] }]),
  );

  const taggedPosts = posts.map((post) => {
    const postGroups = post.data.tags.map((slug) => {
      const group = groups.get(slug);
      if (!group) {
        throw new Error(`Post "${post.id}" references undefined tag "${slug}" in src/content/tags.yaml`);
      }
      return group;
    });

    // Preserve frontmatter order and repetition, but count each post once per tag.
    for (const group of new Set(postGroups)) {
      group.posts.push(post);
    }
    return { post, tags: postGroups.map(({ tag }) => tag) };
  });

  const tagGroups = [...groups.values()]
    .filter((group) => group.posts.length > 0)
    .sort((a, b) => b.posts.length - a.posts.length || a.tag.slug.localeCompare(b.tag.slug));

  return { taggedPosts, tagGroups };
}
