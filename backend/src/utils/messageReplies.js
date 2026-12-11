// The original must belong to the same room, including when loading history.
const joinReply = 'LEFT JOIN messages quoted ON quoted.id = m.reply_to_id AND quoted.room_id = m.room_id';
const replyFields = `CASE WHEN quoted.id IS NOT NULL THEN jsonb_build_object(
  'id', quoted.id::text, 'sender_name', quoted.sender_name, 'message_type', quoted.message_type,
  'content', CASE WHEN quoted.deleted_at IS NULL THEN LEFT(quoted.content, 240) ELSE '' END,
  'deleted_at', quoted.deleted_at
) END AS reply`;

function parseReplyId(value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return null;
  const id = String(value);
  return /^[1-9]\d{0,18}$/.test(id) && BigInt(id) <= 9223372036854775807n ? id : null;
}

module.exports = { joinReply, replyFields, parseReplyId };
