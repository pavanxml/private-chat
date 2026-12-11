function roomMentions(content, choices, presence, sender) {
  if (!Array.isArray(choices) || !presence) return [];
  const names = new Map(Array.from(presence.values(), ({ presenceId, displayName }) => [presenceId, displayName]));
  const mentions = [];
  for (const choice of choices.slice(0, 100)) {
    if (!choice || typeof choice.id !== 'string' || choice.id === sender) continue;
    const { id, start, end } = choice;
    const name = names.get(id);
    if (!name || !Number.isInteger(start) || !Number.isInteger(end) ||
        start < 0 || end > content.length || content.slice(start, end) !== `@${name}`) continue;
    mentions.push({ id, start, end });
  }
  let end = 0;
  return mentions.sort((a, b) => a.start - b.start).filter((mention) => {
    if (mention.start < end) return false;
    end = mention.end;
    return true;
  });
}

function keepEditedMentions(previous, next, mentions) {
  if (!mentions?.length || previous === next) return mentions;
  let start = 0;
  while (start < Math.min(previous.length, next.length) && previous[start] === next[start]) start++;
  let suffix = 0;
  while (suffix < Math.min(previous.length, next.length) - start &&
    previous[previous.length - suffix - 1] === next[next.length - suffix - 1]) suffix++;
  const changeEnd = previous.length - suffix;
  const shift = next.length - previous.length;
  return mentions.flatMap((mention) => {
    if (mention.end <= start) return [mention];
    if (mention.start >= changeEnd) return [{ ...mention, start: mention.start + shift, end: mention.end + shift }];
    return [];
  });
}

module.exports = { roomMentions, keepEditedMentions };
