import { useEffect, useMemo } from 'react';
import useConversationApi from './useConversationApi';
import { produce } from 'immer';
import {
  MessageContent,
  DisplayMessageContent,
  MessageMap,
  Model,
  PostMessageRequest,
  Conversation,
  PutFeedbackRequest,
  TextContent,
  Content,
} from '../@types/conversation';
import useConversation from './useConversation';
import { create } from 'zustand';
import usePostMessageStreaming, {
  StreamResult,
} from './usePostMessageStreaming';
import { ulid } from 'ulid';
import { convertMessageMapToArray } from '../utils/MessageUtils';
import useModel, { resetModelSelection } from './useModel';
import useFeedbackApi from './useFeedbackApi';
import { useMachine } from '@xstate/react';
import { streamingStateMachine } from './xstates/streaming';

type ChatStateType = {
  [id: string]: MessageMap;
};

type BotInputType = {
  botId: string;
  hasKnowledge: boolean;
  hasAgent: boolean;
};

export type AttachmentType = {
  fileName: string;
  fileType: string;
  extractedContent: string;
  objectKey?: string;
};

export type ThinkingAction =
  | {
      type: 'doing';
    }
  | { type: 'init' };

const NEW_MESSAGE_ID = {
  USER: 'new-message',
  ASSISTANT: 'new-message-assistant',
};
const USE_STREAMING: boolean =
  import.meta.env.VITE_APP_USE_STREAMING === 'true';

const getTextContentBody = (content: Content[]): string => {
  const textContent = content.find(
    (c): c is TextContent => c.contentType === 'text'
  );
  return textContent?.body || '';
};

const useChatState = create<{
  conversationId: string;
  viewVersion: number;
  appliedHistory?: Conversation;
  postingView?: number;
  interruptedReply?: string;
  setConversationId: (s: string) => void;
  postingMessage: boolean;
  setPostingMessage: (b: boolean) => void;
  chats: ChatStateType;
  setMessages: (id: string, messageMap: MessageMap) => void;
  copyMessages: (fromId: string, toId: string) => void;
  pushMessage: (
    id: string,
    parentMessageId: string | null,
    currentMessageId: string,
    content: MessageContent
  ) => void;
  removeMessage: (id: string, messageId: string) => void;
  editMessage: (id: string, messageId: string, content: string) => void;
  getMessages: (
    id: string,
    currentMessageId: string
  ) => DisplayMessageContent[];
  currentMessageId: string;
  setCurrentMessageId: (s: string) => void;
  isGeneratedTitle: boolean;
  setIsGeneratedTitle: (b: boolean) => void;
  getPostedModel: () => Model;
  shouldUpdateMessages: (currentConversation: Conversation) => boolean;
  shouldCotinue: boolean;
  setShouldContinue: (b: boolean) => void;
  getShouldContinue: () => boolean;
  reasoningEnabled: boolean;
  setReasoningEnabled: (enabled: boolean) => void;
}>((set, get) => {
  return {
    conversationId: '',
    viewVersion: 0,
    setConversationId: (s) => {
      set((state) =>
        state.conversationId === s
          ? {}
          : {
              conversationId: s,
              currentMessageId: '',
              appliedHistory: undefined,
              interruptedReply: undefined,
              viewVersion: state.viewVersion + 1,
            }
      );
    },
    postingMessage: false,
    setPostingMessage: (b) => {
      set((state) => ({
        ...(b ? { interruptedReply: undefined } : {}),
        postingView: b ? state.viewVersion : undefined,
        postingMessage: b,
      }));
    },
    chats: {},
    setMessages: (id: string, messageMap: MessageMap) => {
      set((state) => ({
        chats: produce(state.chats, (draft) => {
          draft[id] = messageMap;
        }),
      }));
    },
    copyMessages: (fromId: string, toId: string) => {
      set((state) => ({
        chats: produce(state.chats, (draft) => {
          draft[toId] = JSON.parse(JSON.stringify(draft[fromId]));
        }),
      }));
    },
    pushMessage: (
      id: string,
      parentMessageId: string | null,
      currentMessageId: string,
      content: MessageContent
    ) => {
      set(() => ({
        chats: produce(get().chats, (draft) => {
          // 追加対象が子ノードの場合は親ノードに参照情報を追加
          if (parentMessageId && draft[id]?.[parentMessageId]) {
            draft[id][parentMessageId] = {
              ...draft[id][parentMessageId],
              children: [
                ...draft[id][parentMessageId].children,
                currentMessageId,
              ],
            };
            draft[id][currentMessageId] = {
              ...content,
              parent: parentMessageId,
              children: [],
            };
          } else {
            draft[id] = {
              [currentMessageId]: {
                ...content,
                children: [],
                parent: null,
              },
            };
          }
        }),
      }));
    },
    editMessage: (id: string, messageId: string, content: string) => {
      set(() => ({
        chats: produce(get().chats, (draft) => {
          if (!draft[id]?.[messageId]) {
            return;
          }
          const textContent = draft[id][messageId].content.find(
            (c) => c.contentType === 'text'
          );
          if (textContent && textContent.body !== content) {
            textContent.body = content;
          }
        }),
      }));
    },
    removeMessage: (id: string, messageId: string) => {
      set((state) => ({
        chats: produce(state.chats, (draft) => {
          if (!draft[id]?.[messageId]) {
            return;
          }
          const childrenIds = [...draft[id][messageId].children];

          // childrenに設定されているノードも全て削除
          while (childrenIds.length > 0) {
            const targetId = childrenIds.pop()!;
            childrenIds.push(...draft[id][targetId].children);
            delete draft[id][targetId];
          }

          // 削除対象のノードを他ノードの参照から削除
          Object.keys(draft[id]).forEach((key) => {
            const idx = draft[id][key].children.findIndex(
              (c) => c === messageId
            );
            if (idx > -1) {
              draft[id][key].children.splice(idx, 1);
            }
          });
          delete draft[id][messageId];
        }),
      }));
    },
    getMessages: (id: string, currentMessageId: string) => {
      return convertMessageMapToArray(get().chats[id] ?? {}, currentMessageId);
    },
    currentMessageId: '',
    setCurrentMessageId: (s: string) => {
      set(() => ({
        currentMessageId: s,
      }));
    },
    isGeneratedTitle: false,
    setIsGeneratedTitle: (b: boolean) => {
      set(() => ({
        isGeneratedTitle: b,
      }));
    },
    getPostedModel: () => {
      return (
        get().chats[get().conversationId]?.system?.model ??
        // 画面に即時反映するためNEW_MESSAGEを評価
        get().chats['']?.[NEW_MESSAGE_ID.ASSISTANT]?.model
      );
    },
    shouldUpdateMessages: (currentConversation) => {
      return (
        !!get().conversationId &&
        currentConversation.id === get().conversationId &&
        get().postingView !== get().viewVersion &&
        get().appliedHistory !== currentConversation
      );
    },
    getShouldContinue: () => {
      return get().shouldCotinue;
    },
    setShouldContinue: (b) => {
      set(() => ({
        shouldCotinue: b,
      }));
    },
    shouldCotinue: false,
    reasoningEnabled: false,
    setReasoningEnabled: (enabled) => set({ reasoningEnabled: enabled }),
  };
});

function newChat() {
  resetModelSelection();
  usePostMessageStreaming.getState().stop();
  useChatState.setState((state) => ({
    conversationId: '',
    viewVersion: state.viewVersion + 1,
    currentMessageId: '',
    interruptedReply: undefined,
    appliedHistory: undefined,
    shouldCotinue: false,
    chats: { ...state.chats, '': {} },
  }));
}

// Sidebar entries subscribe only to navigation changes, even on long streams.
export function useChatNavigation() {
  const conversationId = useChatState((state) => state.conversationId);
  const isGeneratedTitle = useChatState((state) => state.isGeneratedTitle);
  const setConversationId = useChatState((state) => state.setConversationId);
  return { conversationId, isGeneratedTitle, setConversationId, newChat };
}

const useChat = (onConversationCreated?: (id: string) => void) => {
  const [streamingState, streamingSend, streamingActor] = useMachine(
    streamingStateMachine
  );

  const {
    chats,
    conversationId,
    setConversationId,
    postingMessage,
    setPostingMessage,
    setMessages,
    pushMessage,
    editMessage,
    copyMessages,
    removeMessage,
    getMessages,
    interruptedReply,
    viewVersion,
    postingView,
    currentMessageId,
    setCurrentMessageId,
    isGeneratedTitle,
    setIsGeneratedTitle,
    getPostedModel,
    shouldUpdateMessages,
    getShouldContinue,
    setShouldContinue,
    reasoningEnabled,
    setReasoningEnabled,
  } = useChatState();

  const {
    post: postStreaming,
    stop: stopGeneration,
    isActive: canStop,
    isStopping: stoppingMessage,
  } = usePostMessageStreaming();
  const { modelId, applyConversationModel, availableModels } = useModel();

  const conversationApi = useConversationApi();
  const feedbackApi = useFeedbackApi();
  const {
    data,
    mutate,
    isLoading: loadingConversation,
    error: conversationError,
  } = conversationApi.getConversation(conversationId);
  const { syncConversations } = useConversation();

  const {
    data: relatedDocuments,
    mutate: reloadRelatedDocuments,
    isLoading: loadingRelatedDocuments,
    error: relatedDocumentsError,
  } = conversationApi.getRelatedDocuments(conversationId);

  const messages = useMemo(() => {
    return getMessages(conversationId, currentMessageId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, chats, currentMessageId]);

  const markStopped = (id: string, messageId: string) => {
    useChatState.setState((state) => ({
      chats: produce(state.chats, (draft) => {
        const message = draft[id]?.[messageId];
        if (!message) {
          return;
        }
        message.stopped = true;
        if (!getTextContentBody(message.content).trim()) {
          message.content = [
            {
              contentType: 'text',
              body: 'Generation stopped before an answer was produced.',
            },
          ];
        }
      }),
    }));
  };

  const replayFiles = (message: DisplayMessageContent) => ({
    attachments: message.content.flatMap((c) =>
      c.contentType === 'attachment'
        ? [
            {
              fileName: c.fileName || 'Attachment',
              fileType: '',
              extractedContent: c.body,
              objectKey: c.objectKey,
            },
          ]
        : []
    ),
    base64EncodedImages: message.content.flatMap((c) =>
      c.contentType === 'image'
        ? [`data:${c.mediaType || 'image/png'};base64,${c.body}`]
        : []
    ),
  });

  // when updated messages
  useEffect(() => {
    if (data && shouldUpdateMessages(data)) {
      const state = useChatState.getState();
      const keepSelection =
        state.appliedHistory?.lastMessageId === data.lastMessageId &&
        data.messageMap[state.currentMessageId];
      useChatState.setState({ appliedHistory: data });
      setMessages(conversationId, data.messageMap);
      if (!keepSelection) {
        setCurrentMessageId(data.lastMessageId);
      }
      applyConversationModel(getPostedModel());
      reloadRelatedDocuments();
    }
    if (
      data?.id === conversationId &&
      data.shouldContinue !== getShouldContinue()
    ) {
      setShouldContinue(data.shouldContinue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, data, postingMessage]);

  useEffect(() => {
    setIsGeneratedTitle(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  const supportReasoning = useMemo(() => {
    // If existing conversation data, use that model
    const postedModel = getPostedModel();
    // Before data is obtained, use the currently selected model
    const effectiveModel = postedModel || modelId;
    // Check if the model supports reasoning
    return availableModels.some(
      (m) => m.modelId === effectiveModel && m.supportReasoning
    );
  }, [modelId, availableModels, getPostedModel]);

  useEffect(() => {
    // If the model does not support reasoning, disable reasoning
    if (!supportReasoning) {
      setReasoningEnabled(false);
    }
  }, [supportReasoning, setReasoningEnabled]);

  // 画面に即時反映させるために、Stateを更新する処理
  const pushNewMessage = (
    parentMessageId: string | null,
    messageContent: MessageContent
  ) => {
    pushMessage(
      conversationId ?? '',
      parentMessageId,
      NEW_MESSAGE_ID.USER,
      messageContent
    );
    pushMessage(
      conversationId ?? '',
      NEW_MESSAGE_ID.USER,
      NEW_MESSAGE_ID.ASSISTANT,
      {
        role: 'assistant',
        content: [
          {
            contentType: 'text',
            body: '',
          },
        ],
        model: messageContent.model,
        feedback: messageContent.feedback,
        usedChunks: messageContent.usedChunks,
        thinkingLog: messageContent.thinkingLog,
      }
    );
  };

  const postChat = (params: {
    content: string;
    enableReasoning: boolean;
    base64EncodedImages?: string[];
    attachments?: AttachmentType[];
    bot?: BotInputType;
    retryParentId?: string;
  }) => {
    if (useChatState.getState().postingMessage) {
      return;
    }
    const originVersion = useChatState.getState().viewVersion;
    const stillDisplaying = () =>
      useChatState.getState().viewVersion === originVersion;
    const { content, bot, base64EncodedImages, attachments } = params;
    const isNewChat = conversationId ? false : true;
    const newConversationId = ulid();

    // エラーリトライ時に同期が間に合わないため、Stateを直接参照
    const tmpMessages = convertMessageMapToArray(
      useChatState.getState().chats[conversationId] ?? {},
      params.retryParentId ?? currentMessageId
    );

    const parentMessageId = isNewChat
      ? 'system'
      : (params.retryParentId ??
        tmpMessages[tmpMessages.length - 1]?.id ??
        'system');

    if (
      !isNewChat &&
      (!tmpMessages.length ||
        [NEW_MESSAGE_ID.ASSISTANT, NEW_MESSAGE_ID.USER].includes(
          parentMessageId
        ))
    ) {
      void mutate().catch(() => undefined);
      return;
    }

    const modelToPost = isNewChat ? modelId : getPostedModel();
    const imageContents: MessageContent['content'] = (
      base64EncodedImages ?? []
    ).map((encodedImage) => {
      const result =
        /data:(?<mediaType>image\/.+);base64,(?<encodedImage>.+)/.exec(
          encodedImage
        );

      return {
        body: result!.groups!.encodedImage,
        contentType: 'image',
        mediaType: result!.groups!.mediaType,
      };
    });

    const attachContents: MessageContent['content'] = (attachments ?? []).map(
      (attachment) => {
        return {
          body: attachment.extractedContent,
          objectKey: attachment.objectKey,
          contentType: 'attachment',
          mediaType: attachment.fileType,
          fileName: attachment.fileName,
        };
      }
    );

    const messageContent: MessageContent = {
      content: [
        ...attachContents,
        ...imageContents,
        {
          body: content,
          contentType: 'text',
        },
      ],
      model: modelToPost,
      role: 'user',
      feedback: null,
      usedChunks: null,
      thinkingLog: null,
    };
    const input: PostMessageRequest = {
      conversationId: isNewChat ? newConversationId : conversationId,
      message: {
        ...messageContent,
        parentMessageId: parentMessageId,
      },
      botId: bot?.botId,
      enableReasoning: params.enableReasoning,
    };
    const createNewConversation = async (cancelled: boolean) => {
      if (stillDisplaying()) {
        copyMessages('', newConversationId);
        setConversationId(newConversationId);
        onConversationCreated?.(newConversationId);
      }
      try {
        if (cancelled) {
          // Stopping an accidental send should not launch another title-model call.
          await conversationApi.updateTitle(
            newConversationId,
            content.trim().slice(0, 80) || 'Stopped conversation'
          );
        } else {
          await conversationApi.updateTitleWithGeneratedTitle(
            newConversationId
          );
        }
      } catch {
        /* A title failure must not lose an already saved conversation. */
      }
      await syncConversations().catch(() => undefined);
    };

    setPostingMessage(true);

    // Update State for immediate reflection on screen
    pushNewMessage(parentMessageId, messageContent);
    setCurrentMessageId(NEW_MESSAGE_ID.ASSISTANT);

    // post message
    const postPromise = new Promise<StreamResult>((resolve, reject) => {
      if (USE_STREAMING) {
        const subscription = streamingActor.subscribe((state) => {
          if (stillDisplaying()) {
            editMessage(
              conversationId,
              NEW_MESSAGE_ID.ASSISTANT,
              state.context.text
            );
          }
        });
        postStreaming({
          input,
          handleStreamingEvent: (event) => {
            streamingSend(event);
          },
        })
          .then(resolve)
          .catch((e) => {
            reject(e);
          })
          .finally(() => {
            subscription.unsubscribe();
          });
      } else {
        conversationApi
          .postMessage(input)
          .then((res) => {
            const textBody = getTextContentBody(res.data.message.content);
            editMessage(conversationId, NEW_MESSAGE_ID.ASSISTANT, textBody);
            resolve({ cancelled: false, persisted: true });
          })
          .catch((e) => {
            reject(e);
          });
      }
    });

    postPromise
      .then(async (result) => {
        if (result.cancelled && stillDisplaying()) {
          if (conversationId && !result.persisted) {
            removeMessage(conversationId, NEW_MESSAGE_ID.ASSISTANT);
            setCurrentMessageId(NEW_MESSAGE_ID.USER);
            usePostMessageStreaming.setState({
              errorDetail: 'Stopped before the message was sent.',
            });
          } else {
            markStopped(conversationId, NEW_MESSAGE_ID.ASSISTANT);
          }
        }
        if (result.persisted) {
          if (isNewChat) {
            // Title generation can continue after the saved chat is ready.
            void createNewConversation(result.cancelled).catch(console.error);
          } else {
            await conversationApi
              .refreshConversation(conversationId)
              .catch(() => undefined);
          }
        }
      })
      .catch((e) => {
        console.error(e);
        if (stillDisplaying()) {
          const partial =
            useChatState.getState().chats[conversationId]?.[
              NEW_MESSAGE_ID.ASSISTANT
            ];
          useChatState.setState({
            interruptedReply: partial && getTextContentBody(partial.content),
          });
        }
        if (conversationId || stillDisplaying()) {
          removeMessage(conversationId, NEW_MESSAGE_ID.ASSISTANT);
        }
      })
      .finally(() => {
        setPostingMessage(false);
      });
  };

  /**
   * Continue to generate
   */
  const continueGenerate = (params?: {
    messageId?: string;
    bot?: BotInputType;
  }) => {
    if (useChatState.getState().postingMessage) {
      return;
    }
    const originVersion = useChatState.getState().viewVersion;
    const stillDisplaying = () =>
      useChatState.getState().viewVersion === originVersion;
    setPostingMessage(true);

    const messageContent: MessageContent = {
      content: [],
      model: getPostedModel(),
      role: 'user',
      feedback: null,
      usedChunks: null,
      thinkingLog: null,
    };
    const input: PostMessageRequest = {
      conversationId: conversationId,
      message: {
        ...messageContent,
        parentMessageId: messages[messages.length - 1].id,
      },
      botId: params?.bot?.botId,
      continueGenerate: true,
      enableReasoning: false,
    };

    const lastMessage = messages[messages.length - 1];
    const currentContentBody = getTextContentBody(lastMessage.content);
    const currentMessage = messages[messages.length - 1];

    // WARNING: Non-streaming is not supported from the UI side as it is planned to be DEPRICATED.
    const subscription = streamingActor.subscribe((state) => {
      if (stillDisplaying()) {
        editMessage(
          conversationId,
          currentMessage.id,
          currentContentBody + state.context.text
        );
      }
    });
    postStreaming({
      input,
      handleStreamingEvent: (event) => {
        streamingSend(event);
      },
    })
      .then(async (result) => {
        if (result.cancelled && stillDisplaying()) {
          markStopped(conversationId, currentMessage.id);
        }
        if (result.persisted) {
          await conversationApi
            .refreshConversation(conversationId)
            .catch(() => undefined);
        }
      })
      .catch((e) => {
        console.error(e);
      })
      .finally(() => {
        subscription.unsubscribe();
        setPostingMessage(false);
      });
  };

  /**
   * 再生成
   * @param props content: 内容を上書きしたい場合に設定  messageId: 再生成対象のmessageId  botId: ボットの場合は設定する
   */
  const regenerate = (props?: {
    enableReasoning: boolean;
    content?: string;
    messageId?: string;
    bot?: BotInputType;
  }) => {
    if (useChatState.getState().postingMessage) {
      return;
    }
    const originVersion = useChatState.getState().viewVersion;
    const stillDisplaying = () =>
      useChatState.getState().viewVersion === originVersion;
    if (!conversationId) {
      const userMessage = [...messages]
        .reverse()
        .find((m) => m.role === 'user');
      if (userMessage) {
        postChat({
          content: props?.content ?? getTextContentBody(userMessage.content),
          enableReasoning: props?.enableReasoning ?? false,
          bot: props?.bot,
          ...replayFiles(userMessage),
        });
      }
      return;
    }
    let index: number = -1;
    // messageIdが指定されている場合は、指定されたメッセージをベースにする
    if (props?.messageId) {
      index = messages.findIndex((m) => m.id === props.messageId);
    }

    // 最新のメッセージがUSERの場合は、エラーとして処理する
    const isRetryError = messages[messages.length - 1].role === 'user';
    // messageIdが指定されていない場合は、最新のメッセージを再生成する
    if (index === -1) {
      index = isRetryError ? messages.length - 1 : messages.length - 2;
    }

    const parentMessage = produce(messages[index], (draft) => {
      if (props?.content) {
        const textIndex = draft.content.findIndex(
          (content) => content.contentType === 'text'
        );
        if (textIndex >= 0) {
          (draft.content[textIndex] as TextContent).body = props.content;
        }
      }
    });

    // Stateを書き換え後の内容に更新
    if (props?.content) {
      editMessage(conversationId, parentMessage.id, props.content);
    }

    const input: PostMessageRequest = {
      conversationId: conversationId,
      message: {
        ...parentMessage,
        parentMessageId: parentMessage.parent,
      },
      botId: props?.bot?.botId,
      enableReasoning: props?.enableReasoning ?? false,
    };

    if (input.message.parentMessageId === null) {
      input.message.parentMessageId = 'system';
    }

    setPostingMessage(true);

    // 画面に即時反映するために、Stateを更新する
    if (isRetryError) {
      pushMessage(
        conversationId ?? '',
        parentMessage.id,
        NEW_MESSAGE_ID.ASSISTANT,
        {
          role: 'assistant',
          content: [
            {
              contentType: 'text',
              body: '',
            },
          ],
          model: messages[index].model,
          feedback: messages[index].feedback,
          usedChunks: messages[index].usedChunks,
          thinkingLog: messages[index].thinkingLog,
        }
      );
    } else {
      pushNewMessage(parentMessage.parent, parentMessage);
    }

    setCurrentMessageId(NEW_MESSAGE_ID.ASSISTANT);

    const subscription = streamingActor.subscribe((state) => {
      if (stillDisplaying()) {
        editMessage(
          conversationId,
          NEW_MESSAGE_ID.ASSISTANT,
          state.context.text
        );
      }
    });
    postStreaming({
      input,
      handleStreamingEvent: (event) => {
        streamingSend(event);
      },
    })
      .then(async (result) => {
        if (result.cancelled && stillDisplaying()) {
          if (result.persisted) {
            markStopped(conversationId, NEW_MESSAGE_ID.ASSISTANT);
          } else {
            removeMessage(
              conversationId,
              isRetryError ? NEW_MESSAGE_ID.ASSISTANT : NEW_MESSAGE_ID.USER
            );
            setCurrentMessageId(currentMessageId);
          }
        }
        if (result.persisted) {
          await conversationApi
            .refreshConversation(conversationId)
            .catch(() => undefined);
        }
      })
      .catch((e) => {
        console.error(e);
        if (stillDisplaying()) {
          setCurrentMessageId(NEW_MESSAGE_ID.USER);
        }
        if (stillDisplaying()) {
          const partial =
            useChatState.getState().chats[conversationId]?.[
              NEW_MESSAGE_ID.ASSISTANT
            ];
          useChatState.setState({
            interruptedReply: partial && getTextContentBody(partial.content),
          });
        }
        if (conversationId || stillDisplaying()) {
          removeMessage(conversationId, NEW_MESSAGE_ID.ASSISTANT);
        }
      })
      .finally(() => {
        subscription.unsubscribe();
        setPostingMessage(false);
      });
  };

  const hasError = useMemo(() => {
    const length_ = messages.length;
    return length_ === 0 ? false : messages[length_ - 1].role === 'user';
  }, [messages]);

  return {
    streamingState,
    stopGeneration,
    canStop,
    stoppingMessage,
    hasError,
    setConversationId,
    conversationId,
    loadingConversation,
    conversationError,
    postingMessage: postingMessage || loadingConversation,
    interruptedReply,
    generatingHere: postingMessage && postingView === viewVersion,
    historyPending: Boolean(
      conversationId &&
      !postingMessage &&
      messages[messages.length - 1]?.id === NEW_MESSAGE_ID.ASSISTANT
    ),
    refreshHistory: mutate,
    isGeneratedTitle,
    setIsGeneratedTitle,
    newChat,
    messages,
    setCurrentMessageId,
    postChat,
    regenerate,
    getPostedModel,
    getShouldContinue,
    continueGenerate,
    reasoningEnabled,
    setReasoningEnabled,
    supportReasoning,
    // エラーのリトライ
    retryPostChat: (params: {
      enableReasoning: boolean;
      content?: string;
      bot?: BotInputType;
    }) => {
      const length_ = messages.length;
      if (length_ === 0) {
        return;
      }
      const latestMessage = messages[length_ - 1];
      if (latestMessage.sibling.length === 1) {
        // 通常のメッセージ送信時
        // エラー発生時の最新のメッセージはユーザ入力;
        removeMessage(conversationId, latestMessage.id);

        const latestMessageBody = getTextContentBody(latestMessage.content);
        postChat({
          content: params.content ?? latestMessageBody,
          retryParentId: latestMessage.parent ?? undefined,
          ...replayFiles(latestMessage),
          enableReasoning: params.enableReasoning,
          bot: params.bot
            ? {
                botId: params.bot.botId,
                hasKnowledge: params.bot.hasKnowledge,
                hasAgent: params.bot.hasAgent,
              }
            : undefined,
        });
      } else {
        // 再生成時
        const latestMessageBody = getTextContentBody(latestMessage.content);
        regenerate({
          enableReasoning: params.enableReasoning,
          content: params.content ?? latestMessageBody,
          bot: params.bot,
        });
      }
    },
    relatedDocuments,
    reloadRelatedDocuments,
    loadingRelatedDocuments,
    relatedDocumentsError,
    giveFeedback: (messageId: string, feedback: PutFeedbackRequest) => {
      return feedbackApi
        .putFeedback(conversationId, messageId, feedback)
        .then(() => {
          mutate();
        });
    },
  };
};

export default useChat;
