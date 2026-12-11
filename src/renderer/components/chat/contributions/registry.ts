import {
  byOrder,
  createRegistry,
  useRegistry,
} from '../../../../extensionHost/renderer/registry.renderer';
import type {
  ChatCodeBlockRenderer,
  ChatCommand,
  ChatContext,
  ChatHeaderAction,
  ChatHeaderMenuItem,
  ChatInputAction,
  ChatMessageAction,
  ChatScope,
  ChatSidePanel,
  ChatToolCallRenderer,
  ChatToolWidget,
} from './types';

/**
 * The registries the chat reads. Studio's own pieces (its header menu, the
 * display of its own tools) and what extensions add go into the same lists;
 * the chat does not know which is which.
 */
export const chatScopes = createRegistry<ChatScope>();
export const chatHeaderActions = createRegistry<ChatHeaderAction>({
  compare: byOrder,
});
export const chatHeaderMenuItems = createRegistry<ChatHeaderMenuItem>({
  compare: byOrder,
});
export const chatInputActions = createRegistry<ChatInputAction>({
  compare: byOrder,
});
export const chatMessageActions = createRegistry<ChatMessageAction>({
  compare: byOrder,
});
/** The slash commands that act in the window. */
export const chatCommands = createRegistry<ChatCommand>();
export const chatCodeBlockRenderers = createRegistry<ChatCodeBlockRenderer>({
  compare: byOrder,
});
export const chatToolCallRenderers = createRegistry<ChatToolCallRenderer>();
export const chatToolWidgets = createRegistry<ChatToolWidget>({
  compare: byOrder,
});
export const chatSidePanels = createRegistry<ChatSidePanel>({
  compare: byOrder,
});

/** The renderer of a tool's calls: the first one registered for its name. */
export const findToolCallRenderer = (
  renderers: ReadonlyArray<ChatToolCallRenderer>,
  toolName: string,
): ChatToolCallRenderer | undefined =>
  renderers.find((renderer) => renderer.tools.includes(toolName));

/** The widget of a tool's calls in a chat, or undefined. */
export const findToolWidget = (
  widgets: ReadonlyArray<ChatToolWidget>,
  toolName: string,
  context: ChatContext,
): ChatToolWidget | undefined =>
  widgets.find(
    (widget) =>
      widget.tools.includes(toolName) && (!widget.when || widget.when(context)),
  );

/** The renderer of a fenced code block in a chat, or undefined. */
export const findCodeBlockRenderer = (
  renderers: ReadonlyArray<ChatCodeBlockRenderer>,
  language: string,
  context: ChatContext,
): ChatCodeBlockRenderer | undefined =>
  language
    ? renderers.find(
        (renderer) =>
          renderer.languages.includes(language) &&
          (!renderer.when || renderer.when(context)),
      )
    : undefined;

/** The contributions of a list that show in a chat. */
export const visibleIn = <
  T extends { when?: (context: ChatContext) => boolean },
>(
  items: ReadonlyArray<T>,
  context: ChatContext,
): T[] => items.filter((item) => !item.when || item.when(context));

/** How the chat of a scope presents itself, when someone registered it. */
export const useChatScope = (scope: string): ChatScope | undefined =>
  useRegistry(chatScopes).find((candidate) => candidate.id === scope);

export const useChatHeaderActions = (): ReadonlyArray<ChatHeaderAction> =>
  useRegistry(chatHeaderActions);

export const useChatHeaderMenuItems = (): ReadonlyArray<ChatHeaderMenuItem> =>
  useRegistry(chatHeaderMenuItems);

export const useChatInputActions = (): ReadonlyArray<ChatInputAction> =>
  useRegistry(chatInputActions);

export const useChatMessageActions = (): ReadonlyArray<ChatMessageAction> =>
  useRegistry(chatMessageActions);

export const useChatCommands = (): ReadonlyArray<ChatCommand> =>
  useRegistry(chatCommands);

export const useChatCodeBlockRenderers =
  (): ReadonlyArray<ChatCodeBlockRenderer> =>
    useRegistry(chatCodeBlockRenderers);

export const useChatToolCallRenderers =
  (): ReadonlyArray<ChatToolCallRenderer> => useRegistry(chatToolCallRenderers);

export const useChatToolWidgets = (): ReadonlyArray<ChatToolWidget> =>
  useRegistry(chatToolWidgets);

export const useChatSidePanels = (): ReadonlyArray<ChatSidePanel> =>
  useRegistry(chatSidePanels);
