import { v4 as uuidv4 } from 'uuid';
import type { IpcMainInvokeEvent, WebContents } from 'electron';

interface PendingConfirm {
  resolve: (allow: boolean) => void;
  conversationId: number;
  allowScope: string;
}

const grantKey = (conversationId: number, scope: string) =>
  `${conversationId}:${scope}`;

/**
 * What "Allow for this chat" covers for a request that names no scope of
 * its own: the same tool on the same target (a connection, a project, a
 * notebook) for the rest of the chat.
 */
export const defaultAllowScope = (toolName: string, cwd: string): string =>
  `${toolName}:${cwd}`;

export class TerminalConfirmGate {
  // Map from requestId → { resolve, conversationId, allowScope }
  private static pending = new Map<string, PendingConfirm>();

  /**
   * "Allow for this chat" grants, keyed `${conversationId}:${allowScope}`.
   * In memory only: a new chat, or the same chat after a restart, asks again.
   */
  private static grants = new Set<string>();

  /**
   * The conversations with Autopilot on: nothing they request is asked
   * about. Whoever starts a run says whether it is on (the choice itself is
   * saved with the conversation).
   */
  private static autopilot = new Set<number>();

  /**
   * Ask the user to allow a command. The banner offers Deny, Allow (once)
   * and "Allow for this chat"; once that is granted, later requests with the
   * same scope in the same conversation resolve `true` without a prompt.
   * `allowScope` says what such a grant covers; without it, it is the same
   * tool on the same `cwd`. With Autopilot on in the conversation nothing is
   * asked: the request resolves `true` right away.
   */
  static async request(opts: {
    event: IpcMainInvokeEvent | WebContents;
    conversationId: number;
    toolName: string;
    command: string;
    cwd: string;
    allowScope?: string;
  }): Promise<boolean> {
    if (this.autopilot.has(opts.conversationId)) return true;
    const allowScope =
      opts.allowScope || defaultAllowScope(opts.toolName, opts.cwd);
    if (this.grants.has(grantKey(opts.conversationId, allowScope))) {
      return true;
    }
    const requestId = uuidv4();
    return new Promise((resolve) => {
      this.pending.set(requestId, {
        resolve,
        conversationId: opts.conversationId,
        allowScope,
      });
      const sender = 'sender' in opts.event ? opts.event.sender : opts.event;
      sender.send('agent:terminal-confirm', {
        conversationId: opts.conversationId,
        requestId,
        toolName: opts.toolName,
        command: opts.command,
        cwd: opts.cwd,
        allowScope,
      });
    });
  }

  /**
   * Answer a pending request. `remember` records an "Allow for this chat"
   * grant; requests with the same scope already waiting in that
   * conversation are allowed too.
   */
  static resolve(requestId: string, allow: boolean, remember = false): void {
    const entry = this.pending.get(requestId);
    if (entry) {
      if (allow && remember) {
        this.grants.add(grantKey(entry.conversationId, entry.allowScope));
        Array.from(this.pending.entries()).forEach(([id, other]) => {
          if (
            id !== requestId &&
            other.conversationId === entry.conversationId &&
            other.allowScope === entry.allowScope
          ) {
            this.pending.delete(id);
            other.resolve(true);
          }
        });
      }
      entry.resolve(allow);
      this.pending.delete(requestId);
    }
  }

  /**
   * Switches Autopilot of a conversation on or off. Switching it on allows
   * everything that is waiting for an answer in that conversation.
   */
  static setAutopilot(conversationId: number, enabled: boolean): void {
    if (!enabled) {
      this.autopilot.delete(conversationId);
      return;
    }
    this.autopilot.add(conversationId);
    Array.from(this.pending.entries()).forEach(([requestId, entry]) => {
      if (entry.conversationId === conversationId) {
        this.pending.delete(requestId);
        entry.resolve(true);
      }
    });
  }

  static isAutopilot(conversationId: number): boolean {
    return this.autopilot.has(conversationId);
  }

  /** Drop the grants of one conversation, or all of them. */
  static clearGrants(conversationId?: number): void {
    if (conversationId === undefined) {
      this.grants.clear();
      return;
    }
    const prefix = `${conversationId}:`;
    Array.from(this.grants).forEach((key) => {
      if (key.startsWith(prefix)) this.grants.delete(key);
    });
  }

  /**
   * Abort only the pending confirmations for a specific conversation.
   * Use this when cancelling a single agent run — does not affect other conversations.
   */
  static abortForConversation(conversationId: number): void {
    Array.from(this.pending.entries()).forEach(([requestId, entry]) => {
      if (entry.conversationId === conversationId) {
        entry.resolve(false);
        this.pending.delete(requestId);
      }
    });
  }

  /**
   * Abort all pending confirmations across all conversations.
   * Use only on app shutdown.
   */
  static abortAll(): void {
    this.pending.forEach((entry) => entry.resolve(false));
    this.pending.clear();
    this.grants.clear();
    this.autopilot.clear();
  }
}
