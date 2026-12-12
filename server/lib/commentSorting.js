const createdAt = (comment) => new Date(comment.createdAt || 0).getTime();
const reactionCount = (comment, reaction) => comment[reaction]?.length || 0;
const relevance = (comment) =>
  reactionCount(comment, "likes") - reactionCount(comment, "dislikes") - (comment.reportCount || 0);

export function sortComments(comments, sort) {
  const rows = [...comments];
  if (sort === "oldest") return rows.sort((a, b) => createdAt(a) - createdAt(b));
  if (sort === "liked") {
    return rows.sort((a, b) =>
      reactionCount(b, "likes") - reactionCount(a, "likes") || createdAt(b) - createdAt(a)
    );
  }
  if (sort === "relevant") {
    return rows.sort((a, b) => relevance(b) - relevance(a) || createdAt(b) - createdAt(a));
  }
  return rows.sort((a, b) => createdAt(b) - createdAt(a));
}
