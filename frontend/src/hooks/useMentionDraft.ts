import { useState } from 'react';
import type { ChatMention } from '@/types';
import type { RoomMember } from './useChatSocket';

type Draft = { value: string; mentions: ChatMention[] };
const emptyDraft: Draft = { value: '', mentions: [] };
const mentionQuery = /(?:^|[\s([{])@([^@\r\n]{0,64})$/u;

function rebase(mentions: ChatMention[], start: number, end: number, shift: number) {
  return mentions.flatMap((mention) => {
    if (mention.end <= start) return [mention];
    if (mention.start >= end) return [{ ...mention, start: mention.start + shift, end: mention.end + shift }];
    return [];
  });
}

function updateMentions(previous: Draft, value: string): ChatMention[] {
  if (!previous.mentions.length || value === previous.value) return previous.mentions;
  const original = previous.value;
  const sharedLength = Math.min(original.length, value.length);
  let start = 0;
  while (start < sharedLength && original[start] === value[start]) start++;
  let suffix = 0;
  while (suffix < sharedLength - start && original[original.length - suffix - 1] === value[value.length - suffix - 1]) suffix++;
  return rebase(previous.mentions, start, original.length - suffix, value.length - original.length);
}

export function useMentionDraft(members: RoomMember[]) {
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [caret, setCaret] = useState<number | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const { value, mentions } = draft;
  const match = caret === null ? null : mentionQuery.exec(value.slice(0, caret));
  const query = match ? { start: match.index + match[0].indexOf('@'), name: match[1].toLowerCase() } : null;
  const options = query && !mentions.some(({ start, end }) => start <= query.start && query.start < end)
    ? members.filter(({ name }) => name.toLowerCase().includes(query.name.trim())).slice(0, 8)
    : [];
  const activeIndex = Math.min(selectedIndex, Math.max(0, options.length - 1));

  function moveCaret(position: number | null) {
    setCaret(position);
    setSelectedIndex(0);
  }

  function update(value: string, position: number | null = null) {
    setDraft((previous) => ({ value, mentions: updateMentions(previous, value) }));
    moveCaret(position);
  }

  function insert(member: RoomMember, start: number, end: number, separate: boolean) {
    if (!member.presenceId) return;
    const prefix = separate && start > 0 && !/[\s([{]/u.test(value[start - 1]) ? ' ' : '';
    const tag = `@${member.name}`;
    const space = /^\s/u.test(value.slice(end)) ? '' : ' ';
    const inserted = prefix + tag + space;
    const next = value.slice(0, start) + inserted + value.slice(end);
    if (next.length > 4000) return;
    const shifted = rebase(mentions, start, end, next.length - value.length);
    const at = start + prefix.length;
    const mention = { id: member.presenceId, start: at, end: at + tag.length };
    setDraft({ value: next, mentions: [...shifted, mention] });
    moveCaret(null);
    return start + inserted.length;
  }

  function moveOption(direction: number) {
    setSelectedIndex((activeIndex + direction + options.length) % options.length);
  }

  function clear(sentValue: string) {
    setDraft((current) => current.value === sentValue ? emptyDraft : current);
    moveCaret(null);
  }

  function outgoing() {
    const content = value.trim();
    const trim = value.length - value.trimStart().length;
    return { content, mentions: mentions.map(({ id, start, end }) => ({ id, start: start - trim, end: end - trim })) };
  }

  return { value, options, activeIndex, start: query?.start, moveCaret, moveOption, update, insert, clear, outgoing };
}
