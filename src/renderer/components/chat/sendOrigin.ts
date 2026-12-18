/**
 * Where the user's last message was sent from, so its bubble can fly up
 * from the input once it shows in the chat.
 */
interface SendOrigin {
  text: string;
  rect: DOMRect;
  sentAt: number;
}

/** Shown later than this after sending, the bubble just appears. */
const SEND_ORIGIN_MAX_AGE_MS = 4000;

let lastSendOrigin: SendOrigin | null = null;

export const markSendOrigin = (text: string, rect: DOMRect | undefined) => {
  lastSendOrigin = rect
    ? { text: text.trim(), rect, sentAt: Date.now() }
    : null;
};

/** Where a message with this text was sent from; only once, for one bubble. */
export const takeSendOrigin = (text: string): DOMRect | null => {
  const origin = lastSendOrigin;
  if (
    !origin ||
    Date.now() - origin.sentAt > SEND_ORIGIN_MAX_AGE_MS ||
    origin.text !== text.trim()
  ) {
    return null;
  }
  lastSendOrigin = null;
  return origin.rect;
};
