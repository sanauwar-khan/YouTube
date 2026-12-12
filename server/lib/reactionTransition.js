const reactions = new Set(["like", "dislike"]);

export const getReactionTransition = (currentReaction, requestedReaction) => {
  if (!reactions.has(requestedReaction)) {
    throw new TypeError("Requested reaction must be like or dislike");
  }
  if (currentReaction !== null && !reactions.has(currentReaction)) {
    throw new TypeError("Current reaction must be like, dislike, or null");
  }

  const nextReaction =
    currentReaction === requestedReaction ? null : requestedReaction;
  return {
    previousReaction: currentReaction,
    nextReaction,
    likeDelta:
      Number(nextReaction === "like") - Number(currentReaction === "like"),
    dislikeDelta:
      Number(nextReaction === "dislike") - Number(currentReaction === "dislike"),
  };
};
