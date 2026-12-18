import type React from 'react';
import type { NavigateFunction } from 'react-router-dom';

/**
 * What a chat is about: the kind of chat it is and what is open on the
 * screen it belongs to. Every chat contribution gets it, and decides with
 * it whether it shows (`when`).
 */
export interface ChatContext {
  /**
   * The kind of chat: `project`, `sql`, `notebooks`, `analytics`, or a
   * scope an extension added.
   */
  scope: string;
  /** The conversation that is open, once there is one. */
  conversationId?: number;
  projectId?: number | null;
  /** Folder of the selected project. */
  projectPath?: string;
  connectionId?: string;
  notebookId?: string;
  pageId?: string;
  /**
   * The connection the tool calls of the conversation last named. The
   * full-window chat is attached to no connection (`connectionId` is not
   * set there); this is the one its conversation is working on.
   */
  lastConnectionId?: string;
  /** `chat` is Ask (read-only) mode, `agent` is Code mode. */
  toolMode: 'chat' | 'agent';
  /** True while the assistant is answering. */
  isStreaming: boolean;
}

/** The text shown in a chat that has no messages yet. */
export interface ChatEmptyState {
  title: string;
  subtitle: string;
  bullets: Array<{
    text: string;
    /**
     * In the AI workspace a bullet is a button that puts this in the input
     * (the text of the bullet when left out). Nothing is sent.
     */
    prompt?: string;
    /** Rendered small, in the primary color. */
    icon: React.ComponentType<any>;
  }>;
}

/**
 * How the chat of one scope presents itself: the badge in its header, when
 * it cannot be used yet, and what it says while it is empty. The extension
 * that owns a screen registers the scope of that screen's chat.
 */
export interface ChatScope {
  /** The scope, e.g. `sql`. */
  id: string;
  /** The small label in the chat header, with its tooltip. */
  badge?: {
    label: string;
    /** A CSS color or a theme color path such as `primary.main`. */
    color: string;
    tooltip: (context: ChatContext) => string;
  };
  /**
   * Why the chat cannot be used yet ("Select a notebook to start AI
   * Agent"), or null when it can. A scope with this function is usable
   * exactly when it returns null.
   */
  disabledReason?: (context: ChatContext) => string | null;
  emptyState?: ChatEmptyState;
}

/** A button (or anything small) in the chat header, left of New Chat. */
export interface ChatHeaderAction {
  id: string;
  order?: number;
  when?: (context: ChatContext) => boolean;
  Component: React.ComponentType<ChatContext>;
}

/** An entry of the three-dots menu in the chat header. */
export interface ChatHeaderMenuItem {
  id: string;
  /** Position, lowest first. Studio's own use 100 to 500. */
  order?: number;
  when?: (context: ChatContext) => boolean;
  label: string;
  icon: React.ComponentType<any>;
  dividerBefore?: boolean;
  onSelect: (context: ChatContext & { navigate: NavigateFunction }) => void;
}

/** What a component next to the Send button gets. */
export interface ChatInputActionProps extends ChatContext {
  /** The text typed so far, without formatting. */
  text: string;
  /** Replaces the typed text. */
  setText: (text: string) => void;
  /** Sends `text` as a message; without it, what is typed. */
  send: (text?: string) => void;
  /** True while the input cannot be used (no session, or a run in flight). */
  disabled: boolean;
  /**
   * True while the chat is kept but not shown (the AI workspace shows its
   * settings or plugins over it). Nobody can see or hear back what this
   * chat does then: a microphone should not stay open.
   */
  isHidden?: boolean;
}

/** What a component in the place of the Send button gets. */
export interface ChatSendActionProps extends ChatInputActionProps {
  /** True while there is nothing to send: no text, image or file. */
  isEmpty: boolean;
  /**
   * The button Studio would show: Send, or Stop while the assistant works.
   * Return it whenever the component has nothing of its own to show.
   */
  sendButton: React.ReactElement;
  /** Width and height of that button in pixels. */
  size: number;
}

interface ChatInputActionBase {
  id: string;
  order?: number;
  when?: (context: ChatContext) => boolean;
}

/**
 * A button (or anything small) left of the Send button or, with
 * `placement: 'send'`, in its place. Only the first one in its place shows.
 */
export type ChatInputAction = ChatInputActionBase &
  (
    | {
        placement?: 'beside-send';
        Component: React.ComponentType<ChatInputActionProps>;
      }
    | {
        placement: 'send';
        Component: React.ComponentType<ChatSendActionProps>;
      }
  );

/** What a slash command gets when it is run. */
export interface ChatCommandContext extends ChatContext {
  /** What was typed after the command name. */
  args: string;
  /** Puts text into the message input (which the command left empty). */
  setText: (text: string) => void;
  /** Sends a message to the assistant. */
  send: (text: string) => void;
}

/**
 * A slash command that does something in the window: typing `/name` in the
 * message input and pressing Enter runs it, and nothing is sent unless the
 * command sends it. Commands that only send a prompt are added from the
 * main half of an extension; the menu on `/` lists both.
 */
export interface ChatCommand {
  id: string;
  /**
   * What is typed after the slash, lowercase: `explain`. Letters, digits,
   * `-`, `_` and `:`.
   */
  name: string;
  /** One line, shown in the menu that opens on `/`. */
  description: string;
  /** What comes after the name, shown in the menu: `<model name>`. */
  argumentHint?: string;
  when?: (context: ChatContext) => boolean;
  run: (context: ChatCommandContext) => void | Promise<void>;
}

/** What a component under an assistant message gets. */
export interface ChatMessageActionProps extends ChatContext {
  messageId: number;
  /** The text of the message, as markdown. */
  content: string;
}

/** A button under a finished assistant message, next to Copy. */
export interface ChatMessageAction {
  id: string;
  order?: number;
  when?: (context: ChatContext) => boolean;
  Component: React.ComponentType<ChatMessageActionProps>;
}

/** What the renderer of a fenced code block gets. */
export interface ChatCodeBlockProps extends ChatContext {
  /** The language after the opening fence, lowercase. */
  language: string;
  /** From a first line `-- filename: x.sql`, when the block has one. */
  filename?: string;
  code: string;
}

/**
 * Renders the fenced code blocks of some languages in assistant and user
 * messages, in place of Studio's code box. The first renderer (lowest
 * `order`) that lists the language and whose `when` accepts the chat wins.
 */
export interface ChatCodeBlockRenderer {
  id: string;
  order?: number;
  /** Languages it renders, lowercase: `['mermaid']`. */
  languages: ReadonlyArray<string>;
  when?: (context: ChatContext) => boolean;
  Component: React.ComponentType<ChatCodeBlockProps>;
}

/** One tool call of the assistant, running or finished. */
export interface ChatToolCall {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

/** The one line a tool call shows as. */
export interface ChatToolCallSummary {
  /** Small icon before the label. */
  icon?: React.ReactNode;
  label: string;
  /** Shown right after the label (the +12 -3 of a file edit). */
  suffix?: React.ReactNode;
}

/** How "Discard" takes back a file a tool call changed. */
export type ChatFileChangeDiscard =
  | { action: 'delete' }
  | { action: 'restore'; content: string }
  | { action: 'rollback'; mutationId: string };

/** A project file a finished tool call created or changed. */
export interface ChatToolFileChange {
  /** Absolute path of the file. */
  path: string;
  added: number;
  removed: number;
  /**
   * How the change is undone. A change without one is not offered in the
   * "Files With Changes" box.
   */
  discard?: ChatFileChangeDiscard;
}

/**
 * How the chat shows the calls of some tools: the line, and what the
 * opened row says about the arguments and the result. A tool nobody
 * registered a renderer for gets Studio's general display. One renderer per
 * tool; the first one registered for a tool name is used.
 */
export interface ChatToolCallRenderer {
  id: string;
  /** Names of the tools it shows. */
  tools: ReadonlyArray<string>;
  /**
   * What the tools do, for the "Exploring / Editing / Running" groups of
   * older conversations. Defaults to `read`.
   */
  kind?: 'read' | 'write' | 'run';
  /** The line of the call. Without it: "Used <tool name>". */
  summary?: (call: ChatToolCall) => ChatToolCallSummary;
  /**
   * What the opened row shows under "Arguments". Return undefined for the
   * general display (the arguments as JSON).
   */
  renderArguments?: (call: ChatToolCall) => React.ReactNode | undefined;
  /**
   * What the opened row shows under "Result". Return undefined for the
   * general display (the result's message, or how many fields it has).
   */
  renderResult?: (call: ChatToolCall) => React.ReactNode | undefined;
  /**
   * Leaves out the raw JSON of the result that the opened row offers (it
   * holds file contents the row should not show).
   */
  hideRawResult?: boolean;
  /**
   * The project file a finished call wrote, or null. The chat lists it
   * under "Files With Changes" and the project editor refreshes its tab.
   */
  fileChange?: (
    call: ChatToolCall,
    projectPath: string,
  ) => ChatToolFileChange | null;
  /**
   * The item of the left sidebar (its `id`) of the screen the tools work
   * in. When an answer of the assistant ends, the icon blinks and keeps a
   * dot if one of them that writes or runs (`kind: 'write'` or `'run'`)
   * finished.
   */
  navigationItemId?: string;
}

/** What the widget of a tool call gets. */
export interface ChatToolWidgetProps extends ChatContext {
  /** The finished call, with its arguments and result. */
  call: ChatToolCall;
}

/**
 * A component the chat shows right under a finished tool call, without the
 * user opening the call: a result as a table, a chart, a form. It is how
 * the full-window chat (scope `studio`) shows what the assistant did in
 * place of a screen. The first widget (lowest `order`) that lists the tool
 * and whose `when` accepts the chat is shown; a failed call has none.
 */
export interface ChatToolWidget {
  id: string;
  order?: number;
  /** Names of the tools whose calls it shows. */
  tools: ReadonlyArray<string>;
  when?: (context: ChatContext) => boolean;
  /** Return null to show nothing for this call. */
  Component: React.ComponentType<ChatToolWidgetProps>;
}

/**
 * A panel next to the conversation of the full-window chat: something that
 * stays in view while the user talks (a result, a preview, a list). Its
 * button sits in the chat header; one panel is open at a time.
 */
export interface ChatSidePanel {
  id: string;
  order?: number;
  /** The tooltip of its button and the heading of the panel. */
  title: string;
  icon: React.ComponentType<any>;
  when?: (context: ChatContext) => boolean;
  Component: React.ComponentType<ChatContext>;
}
