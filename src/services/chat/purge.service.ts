import { AuditLog, ChatConversation } from "../../models";
import { env } from "../../config/env";
import { logger } from "../../utils/logger";

const DAY = 24 * 60 * 60 * 1000;

/** When a chat deleted at `deletedAt` is erased for good. */
export const chatPurgeAt = (deletedAt: Date) => new Date(new Date(deletedAt).getTime() + env.CHAT_DELETE_GRACE_DAYS * DAY);

/**
 * Erases, for good, every chat that was deleted more than CHAT_DELETE_GRACE_DAYS days ago. Until then a deleted
 * chat only sits in the Trash, where an admin can still restore it. Runs at start-up and every few hours
 * (see server.ts). A short note goes in the audit log (how many, never the messages).
 */
export async function purgeDeletedChats() {
  try {
    const cutoff = new Date(Date.now() - env.CHAT_DELETE_GRACE_DAYS * DAY);
    // `deletedAt` in the filter is what lets this query see deleted chats (see models/softDelete).
    const due = await ChatConversation.find({ deletedAt: { $lte: cutoff } }).select("_id").lean();
    if (!due.length) return 0;
    const { deletedCount } = await ChatConversation.deleteMany({ _id: { $in: due.map((c) => c._id) } });
    const n = deletedCount ?? 0;
    await AuditLog.create({
      action: "chat.purge",
      entity: "chat",
      byName: "System",
      summary: `Erased ${n} chat${n === 1 ? "" : "s"} deleted more than ${env.CHAT_DELETE_GRACE_DAYS} days ago`,
      meta: { chats: n },
    });
    logger.info(`Chat clean-up: erased ${n} chat${n === 1 ? "" : "s"} deleted more than ${env.CHAT_DELETE_GRACE_DAYS} days ago`);
    return n;
  } catch (err) {
    logger.error("Chat clean-up failed:", err);
    return 0;
  }
}
