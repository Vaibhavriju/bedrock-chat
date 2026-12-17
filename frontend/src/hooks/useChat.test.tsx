// @vitest-environment happy-dom
import type { Conversation, MessageMap } from '../@types/conversation';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  history: undefined as Conversation | undefined,
  mutate: vi.fn(async () => undefined),
  title: vi.fn(async () => undefined),
  generatedTitle: vi.fn(async () => undefined),
  sync: vi.fn(async () => undefined),
  openCreated: vi.fn(),
  models: [{ modelId: 'claude-v4.6-sonnet', supportReasoning: false }],
}));
vi.mock('aws-amplify/auth', () => ({
  fetchAuthSession: async () => ({
    tokens: { idToken: { toString: () => 'synthetic-token' } },
  }),
}));
vi.mock('./useConversationApi', () => ({
  default: () => ({
    refreshConversation: mocks.mutate,
    getConversation: () => ({
      data: mocks.history,
      mutate: mocks.mutate,
      isLoading: false,
      error: undefined,
    }),
    getRelatedDocuments: () => ({
      data: [],
      mutate: mocks.mutate,
      isLoading: false,
    }),
    updateTitle: mocks.title,
    updateTitleWithGeneratedTitle: mocks.generatedTitle,
  }),
}));
vi.mock('./useConversation', () => ({
  default: () => ({ syncConversations: mocks.sync }),
}));
vi.mock('./useFeedbackApi', () => ({
  default: () => ({ putFeedback: vi.fn() }),
}));
vi.mock('./useModel', () => ({
  resetModelSelection: vi.fn(),
  default: () => ({
    modelId: 'claude-v4.6-sonnet',
    applyConversationModel: vi.fn(),
    availableModels: mocks.models,
  }),
}));
vi.stubEnv('VITE_APP_USE_STREAMING', 'true');
const { default: useChat } = await import('./useChat');
let current: ReturnType<typeof useChat>;
let host: HTMLDivElement;
let root: Root;
class Socket {
  static latest: Socket;
  onopen?: () => void;
  onclose?: () => void;
  onerror?: () => void;
  onmessage?: (event: { data: string }) => void;
  send = vi.fn();
  close = vi.fn(() => this.onclose?.());
  constructor() {
    Socket.latest = this;
  }
  message(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}
function Probe() {
  current = useChat(mocks.openCreated);
  return (
    <div>
      {current.messages
        .map((m) =>
          m.content
            .filter((c) => c.contentType === 'text')
            .map((c) => c.body)
            .join('')
        )
        .join('|')}
    </div>
  );
}
const handshake = async () => {
  await act(async () => {
    const s = Socket.latest;
    s.onopen?.();
    s.onmessage?.({ data: 'Session started.' });
    s.onmessage?.({ data: 'Message part received.' });
  });
};
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('WebSocket', Socket);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mocks.history = undefined;
  mocks.title.mockClear();
  mocks.generatedTitle.mockClear();
  mocks.sync.mockClear();
  mocks.openCreated.mockClear();
  await act(async () => {
    root.render(<Probe />);
  });
  await act(async () => {
    current.newChat();
  });
});
afterEach(async () => {
  await act(async () => {
    Socket.latest?.message({
      status: 'STREAMING_END',
      stop_reason: 'cancelled',
    });
  });
  await act(async () => {
    root.unmount();
  });
  host.remove();
  vi.unstubAllGlobals();
});
it('keeps a stopped partial answer and uses a simple title without another model request', async () => {
  await act(async () => {
    current.postChat({ content: 'Accidental prompt', enableReasoning: false });
  });
  await handshake();
  await act(async () => {
    Socket.latest.message({
      status: 'STREAMING',
      completion: 'Visible partial answer',
    });
  });
  await act(async () => {
    current.stopGeneration();
    Socket.latest.message({
      status: 'STREAMING_END',
      stop_reason: 'cancelled',
    });
  });
  expect(current.messages[current.messages.length - 1]?.stopped).toBe(true);
  expect(host.textContent).toContain('Visible partial answer');
  expect(mocks.openCreated).toHaveBeenCalledWith(current.conversationId);
  expect(mocks.generatedTitle).not.toHaveBeenCalled();
  expect(mocks.title).toHaveBeenCalledWith(
    expect.any(String),
    'Accidental prompt'
  );
  expect(current.postingMessage).toBe(false);
});
it('allows a quick resend after Stop and preserves the attached files', async () => {
  await act(async () => {
    current.postChat({
      content: 'Original prompt',
      enableReasoning: false,
      attachments: [
        {
          fileName: 'code.ts',
          fileType: '',
          extractedContent: '',
          objectKey: `chat-attachments/user/${'a'.repeat(32)}/manifest.json`,
        },
      ],
    });
    current.stopGeneration();
  });
  expect(current.conversationId).toBe('');
  expect(current.messages[current.messages.length - 1]?.stopped).toBe(true);
  await act(async () => {
    current.regenerate({ content: 'Corrected prompt', enableReasoning: false });
  });
  await handshake();
  const body = Socket.latest.send.mock.calls
    .map(([value]) => JSON.parse(value))
    .filter((frame) => frame.part)
    .map((frame) => frame.part)
    .join('');
  expect(body).toContain('Corrected prompt');
  expect(body).toContain('code.ts');
  await act(async () => {
    Socket.latest.message({ status: 'STREAMING', completion: 'Fresh answer' });
    Socket.latest.message({ status: 'STREAMING_END', stop_reason: 'end_turn' });
  });
  expect(host.textContent).toContain('Fresh answer');
  expect(current.messages[current.messages.length - 1]?.stopped).not.toBe(true);
});
it('does not put a cancelled old answer into a newly opened conversation', async () => {
  await act(async () => {
    current.postChat({ content: 'Old prompt', enableReasoning: false });
  });
  await handshake();
  await act(async () => {
    current.newChat();
    Socket.latest.message({
      status: 'STREAMING',
      completion: 'Old request must stay out of the new chat',
    });
    Socket.latest.message({
      status: 'STREAMING_END',
      stop_reason: 'cancelled',
    });
  });
  expect(current.conversationId).toBe('');
  expect(current.messages).toEqual([]);
  expect(host.textContent).not.toContain('Old request must stay out');
  expect(mocks.openCreated).not.toHaveBeenCalled();
});

const model = 'claude-v4.6-sonnet';
function history(id: string, turns: number): Conversation {
  const messageMap: MessageMap = {};
  for (let index = 0; index < turns * 2; index++) {
    messageMap[String(index)] = {
      role: index % 2 ? 'assistant' : 'user',
      model,
      parent: index ? String(index - 1) : null,
      children: index + 1 < turns * 2 ? [String(index + 1)] : [],
      content: [{ contentType: 'text', body: id + '-message-' + index }],
      feedback: null,
      usedChunks: null,
      thinkingLog: null,
    };
  }
  return {
    id,
    title: id,
    model,
    createTime: 0,
    lastMessageId: String(turns * 2 - 1),
    messageMap,
    shouldContinue: false,
  };
}

it('reconciles 40 consecutive streamed replies with history arriving before the busy flag clears', async () => {
  const id = 'stress';
  mocks.history = history(id, 1);
  await act(async () => current.setConversationId(id));
  for (let turn = 2; turn <= 41; turn++) {
    await act(async () =>
      current.postChat({ content: 'Next', enableReasoning: false })
    );
    await handshake();
    await act(async () => {
      for (let token = 0; token < 50; token++) {
        Socket.latest.message({ status: 'STREAMING', completion: 'x' });
      }
      mocks.history = history(id, turn);
      root.render(<Probe />);
    });
    expect(current.postingMessage).toBe(true);
    await act(async () =>
      Socket.latest.message({
        status: 'STREAMING_END',
        stop_reason: 'end_turn',
      })
    );
    expect(current.messages.map((m) => m.id)).toEqual(
      Object.keys(mocks.history.messageMap)
    );
    expect(current.historyPending).toBe(false);
  }
});

it('loads another chat during a slow reply and ignores late frames after navigation', async () => {
  mocks.history = history('origin', 2);
  await act(async () => current.setConversationId('origin'));
  await act(async () =>
    current.postChat({ content: 'wait', enableReasoning: false })
  );
  await handshake();
  for (let n = 0; n < 30; n++) {
    const id = 'other-' + n;
    mocks.history = history(id, 2);
    await act(async () => current.setConversationId(id));
    await act(async () =>
      Socket.latest.message({ status: 'STREAMING', completion: 'late' })
    );
    expect(host.textContent).toContain(id + '-message-3');
    expect(host.textContent).not.toContain('late');
    expect(current.generatingHere).toBe(false);
  }
});

it('keeps readable partial output and a retryable prompt after a disconnect', async () => {
  await act(async () =>
    current.postChat({ content: 'question', enableReasoning: false })
  );
  await handshake();
  await act(async () =>
    Socket.latest.message({ status: 'STREAMING', completion: 'partial' })
  );
  await act(async () => Socket.latest.onclose?.());
  expect(current.interruptedReply).toBe('partial');
  expect(current.hasError).toBe(true);
  expect(host.textContent).toContain('question');
});

it('can resend a follow-up stopped before the server received it', async () => {
  mocks.history = history('follow-up', 2);
  await act(async () => current.setConversationId('follow-up'));
  await act(async () => {
    current.postChat({ content: 'Unsent', enableReasoning: false });
    current.stopGeneration();
  });
  expect(current.hasError).toBe(true);
  expect(current.historyPending).toBe(false);
  await act(async () => current.retryPostChat({ enableReasoning: false }));
  await handshake();
  const payload = Socket.latest.send.mock.calls
    .map(([frame]) => JSON.parse(frame).part ?? '')
    .join('');
  expect(JSON.parse(payload).message.parentMessageId).toBe('3');
});
