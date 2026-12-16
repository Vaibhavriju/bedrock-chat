import { isAxiosError } from 'axios';
import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  PiArrowSquareOut,
  PiMagnifyingGlass,
  PiPaperPlaneTilt,
  PiPencilSimple,
  PiSparkle,
} from 'react-icons/pi';
import useHttp from '../hooks/useHttp';

type Thread = { id: string; snippet: string };
type Reply = { to: string; subject: string; anchorId: string };
type Message = {
  id: string;
  from: string;
  subject: string;
  date: string;
  body: string;
};
type OpenThread = {
  messages: Message[];
  reply: Reply;
  earlierCount: number;
};
type SearchResult = { threads: Thread[]; nextPage: string | null };
type Status = { enabled: boolean; email: string | null };
type Editor = Reply & { body: string; requestId: string };

const api = 'mail-assistant';
const button =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-100 disabled:opacity-50 dark:border-slate-600 dark:hover:bg-slate-800';
const primary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50';
const field =
  'w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-600';

function newEditor(reply?: Reply): Editor {
  return {
    to: '',
    subject: '',
    anchorId: '',
    ...reply,
    body: '',
    requestId: crypto.randomUUID(),
  };
}

function errorMessage(error: unknown) {
  if (isAxiosError(error)) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string') {
      return detail;
    }
    if (error.response?.status === 422) {
      return 'Check the addresses and length of your message.';
    }
  }
  return 'The request could not be completed. Please try again.';
}

export default function MailAssistantPage() {
  const http = useHttp();
  const {
    data: status,
    error: statusError,
    mutate,
  } = http.get<Status>(`${api}/status`, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });
  const handlingCallback = useRef(false);
  const sending = useRef(false);
  const [query, setQuery] = useState('in:inbox');
  const [activeQuery, setActiveQuery] = useState<string>();
  const [results, setResults] = useState<SearchResult>();
  const [threadId, setThreadId] = useState<string>();
  const [thread, setThread] = useState<OpenThread>();
  const [editor, setEditor] = useState<Editor>();
  const [instruction, setInstruction] = useState('');
  const [summary, setSummary] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uncertainSend, setUncertainSend] = useState(false);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy('');
    }
  }

  useEffect(() => {
    if (handlingCallback.current) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code && !params.has('error')) {
      return;
    }
    handlingCallback.current = true;
    window.history.replaceState(window.history.state, '', '/assistant');
    if (!code || !state) {
      setError('Google did not complete the connection. You can try again.');
      return;
    }
    void run('Connecting to Gmail…', async () => {
      const { data } = await http.post<{ email: string }>(
        `${api}/connect/complete`,
        { code, state }
      );
      await mutate({ enabled: true, email: data.email }, false);
    });
    // OAuth callback codes are single-use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearSelection() {
    setThreadId(undefined);
    setThread(undefined);
    setEditor(undefined);
    setSummary('');
    setInstruction('');
    setUncertainSend(false);
  }

  function search(searchQuery: string, page?: string) {
    return run('Searching Gmail…', async () => {
      const { data } = await http.getOnce<SearchResult>(`${api}/threads`, {
        q: searchQuery,
        page,
      });
      setActiveQuery(searchQuery);
      setResults((previous) => ({
        ...data,
        threads: page
          ? [
              ...new Map(
                [...(previous?.threads ?? []), ...data.threads].map((item) => [
                  item.id,
                  item,
                ])
              ).values(),
            ]
          : data.threads,
      }));
    });
  }

  function chooseThread(id: string) {
    return run('Reading the Gmail thread…', async () => {
      const { data } = await http.getOnce<OpenThread>(`${api}/threads/${id}`);
      clearSelection();
      setThreadId(id);
      setThread(data);
      setEditor(newEditor(data.reply));
    });
  }

  function generate(intent: 'summary' | 'draft') {
    return run(
      intent === 'summary'
        ? 'Summarizing the thread…'
        : 'Writing with Bedrock…',
      async () => {
        const { data } = await http.post<{ text: string }>(`${api}/${intent}`, {
          threadId,
          instruction,
        });
        if (intent === 'summary') {
          setSummary(data.text);
        } else {
          setEditor((previous) => previous && { ...previous, body: data.text });
        }
      }
    );
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || sending.current || uncertainSend) {
      return;
    }
    sending.current = true;
    try {
      await run('Sending through Gmail…', async () => {
        try {
          await http.post(`${api}/send`, {
            ...editor,
            anchorId: editor.anchorId || null,
            threadId,
          });
        } catch (failure) {
          if (
            !isAxiosError(failure) ||
            !failure.response ||
            failure.response.status >= 500
          ) {
            setUncertainSend(true);
            throw new Error('Delivery unconfirmed');
          }
          throw failure;
        }
        setEditor(undefined);
        setNotice('Sent from your work Gmail.');
      });
    } finally {
      sending.current = false;
    }
  }

  const disabled = Boolean(busy);
  const subject = thread?.messages[thread.messages.length - 1]?.subject;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8 sm:py-9">
      <header className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-700">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            My Assistant
          </h1>
          {status?.email && (
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {status.email}
            </p>
          )}
        </div>
        {status?.email && (
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              disabled={disabled}
              onClick={() =>
                void run('Opening Google authorization…', async () => {
                  const { data } = await http.post<{ url: string }>(
                    `${api}/connect`,
                    {}
                  );
                  window.location.assign(data.url);
                })
              }>
              Reconnect
            </button>
            <button
              className={button}
              disabled={disabled}
              onClick={() =>
                void run('Disconnecting Gmail…', async () => {
                  try {
                    await http.delete(`${api}/connection`);
                  } finally {
                    clearSelection();
                    setResults(undefined);
                    setActiveQuery(undefined);
                    await mutate();
                  }
                })
              }>
              Disconnect Gmail
            </button>
          </div>
        )}
      </header>

      {busy && (
        <p
          role="status"
          className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          {busy}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="mb-4 text-sm text-teal-700 dark:text-teal-300">
          {notice}
        </p>
      )}
      {(error || statusError) && !uncertainSend && (
        <p
          role="alert"
          className="text-red mb-4 text-sm">
          {error || errorMessage(statusError)}
        </p>
      )}
      {uncertainSend && (
        <p
          role="alert"
          className="text-red mb-4 text-sm">
          Delivery is unconfirmed. Check{' '}
          <a
            className="underline"
            href={`https://mail.google.com/mail/u/${encodeURIComponent(status?.email ?? '')}/#sent`}
            target="_blank"
            rel="noreferrer">
            Gmail Sent
          </a>{' '}
          for your work account before composing another message.
        </p>
      )}

      {!status && !busy && !statusError && (
        <p role="status">Checking your Gmail connection…</p>
      )}
      {status && !status.enabled && (
        <p>Gmail access is awaiting setup by your workspace admin.</p>
      )}
      {status?.enabled && !status.email && (
        <section className="max-w-xl rounded-xl border border-slate-200 p-6 dark:border-slate-700">
          <h2 className="text-lg font-semibold">Connect work Gmail</h2>
          <p className="mt-2 mb-5 text-sm text-slate-600 dark:text-slate-300">
            Search your mailbox and read threads here. When you request a
            summary or draft, the assistant sends relevant messages to Amazon
            Bedrock. You review each email before Gmail sends it.
          </p>
          <button
            className={primary}
            disabled={disabled}
            onClick={() =>
              void run('Opening Google authorization…', async () => {
                const { data } = await http.post<{ url: string }>(
                  `${api}/connect`,
                  {}
                );
                window.location.assign(data.url);
              })
            }>
            Connect Gmail
          </button>
        </section>
      )}

      {status?.email && (
        <div className="grid gap-5 lg:grid-cols-[minmax(250px,1fr)_minmax(0,2fr)]">
          <section
            className="min-w-0 rounded-xl border border-slate-200 p-4 dark:border-slate-700"
            aria-label="Mailbox">
            <button
              className={primary}
              disabled={disabled}
              onClick={() => {
                clearSelection();
                setEditor(newEditor());
                setNotice('');
                setError('');
              }}>
              <PiPencilSimple /> Compose
            </button>
            <form
              className="mt-5 flex gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void search(query.trim() || 'in:inbox');
              }}>
              <input
                className={field}
                aria-label="Search Gmail"
                maxLength={600}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search Gmail"
              />
              <button
                className={button}
                disabled={disabled}
                aria-label="Search">
                <PiMagnifyingGlass />
              </button>
            </form>
            <div className="mt-3 flex flex-wrap gap-2">
              {[
                ['Inbox', 'in:inbox'],
                ['Unread', 'in:inbox is:unread'],
                ['Sent', 'in:sent'],
              ].map(([label, filter]) => (
                <button
                  key={filter}
                  className={button}
                  disabled={disabled}
                  onClick={() => {
                    setQuery(filter);
                    void search(filter);
                  }}>
                  {label}
                </button>
              ))}
            </div>
            {results?.threads.length === 0 && (
              <p className="mt-4 text-sm">No matching conversations.</p>
            )}
            <ul className="mt-4 divide-y divide-slate-200 dark:divide-slate-700">
              {results?.threads.map((item) => (
                <li key={item.id}>
                  <button
                    aria-current={threadId === item.id}
                    className="w-full rounded-md px-2 py-3 text-left text-sm hover:bg-slate-100 aria-current:bg-teal-50 dark:hover:bg-slate-800 dark:aria-current:bg-slate-800"
                    disabled={disabled}
                    onClick={() => void chooseThread(item.id)}>
                    <span className="line-clamp-3 wrap-break-word">
                      {item.snippet || 'Open conversation'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {results?.nextPage && activeQuery && (
              <button
                className={`mt-4 ${button}`}
                disabled={disabled}
                onClick={() =>
                  void search(activeQuery, results.nextPage ?? undefined)
                }>
                Load more
              </button>
            )}
          </section>

          <div className="min-w-0 space-y-5">
            {!thread && !editor && (
              <p className="rounded-xl border border-slate-200 p-6 text-sm dark:border-slate-700">
                Search for a conversation or compose a new email.
              </p>
            )}
            {thread && (
              <section className="rounded-xl border border-slate-200 p-4 sm:p-6 dark:border-slate-700">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <h2 className="min-w-0 text-lg font-semibold wrap-break-word">
                    {subject || 'Gmail conversation'}
                  </h2>
                  <a
                    className={button}
                    href={`https://mail.google.com/mail/u/${encodeURIComponent(status.email)}/#all/${threadId}`}
                    target="_blank"
                    rel="noreferrer">
                    Open Gmail <PiArrowSquareOut />
                  </a>
                </div>
                {thread.earlierCount > 0 && (
                  <p className="mt-3 text-sm">
                    Showing the latest 20 messages. Open Gmail for earlier
                    messages.
                  </p>
                )}
                <div className="mt-4 max-h-80 overflow-auto">
                  {thread.messages.map((message, index) => (
                    <details
                      key={message.id}
                      open={index === thread.messages.length - 1}
                      className="border-t border-slate-200 py-3 dark:border-slate-700">
                      <summary className="cursor-pointer text-sm font-medium wrap-break-word">
                        {message.from}{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          {message.date}
                        </span>
                      </summary>
                      <p className="mt-3 text-sm wrap-break-word whitespace-pre-wrap">
                        {message.body}
                      </p>
                    </details>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    className={button}
                    disabled={disabled}
                    onClick={() => void generate('summary')}>
                    <PiSparkle /> Summarize
                  </button>
                  {!editor && (
                    <button
                      className={button}
                      disabled={disabled}
                      onClick={() => {
                        if (threadId) {
                          void chooseThread(threadId);
                        }
                      }}>
                      Reply
                    </button>
                  )}
                </div>
                {summary && (
                  <div className="mt-4 rounded-lg bg-teal-50 p-4 text-sm wrap-break-word whitespace-pre-wrap dark:bg-slate-800">
                    {summary}
                  </div>
                )}
              </section>
            )}

            {editor && (
              <form
                onSubmit={(event) => void send(event)}
                className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-6 dark:border-slate-700">
                <h2 className="text-lg font-semibold">
                  {threadId ? 'Reply' : 'New email'}
                </h2>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-48 flex-1 text-sm font-medium">
                    What should the email say?
                    <textarea
                      className={`mt-1 ${field}`}
                      rows={2}
                      maxLength={3200}
                      value={instruction}
                      onChange={(event) => setInstruction(event.target.value)}
                      placeholder="Ask for an update and propose a call tomorrow."
                    />
                  </label>
                  <button
                    type="button"
                    className={button}
                    disabled={
                      disabled ||
                      uncertainSend ||
                      (!threadId && !instruction.trim())
                    }
                    onClick={() => void generate('draft')}>
                    <PiSparkle /> Draft with Bedrock
                  </button>
                </div>
                <label className="block text-sm font-medium">
                  To
                  <input
                    required
                    type="email"
                    multiple
                    className={`mt-1 ${field}`}
                    maxLength={1000}
                    value={editor.to}
                    disabled={disabled || uncertainSend}
                    onChange={(event) =>
                      setEditor({ ...editor, to: event.target.value })
                    }
                  />
                </label>
                <label className="block text-sm font-medium">
                  Subject
                  <input
                    required
                    readOnly={Boolean(threadId)}
                    className={`mt-1 ${field}`}
                    maxLength={500}
                    value={editor.subject}
                    disabled={disabled || uncertainSend}
                    onChange={(event) =>
                      setEditor({ ...editor, subject: event.target.value })
                    }
                  />
                </label>
                <label className="block text-sm font-medium">
                  Message
                  <textarea
                    required
                    className={`mt-1 min-h-48 ${field}`}
                    maxLength={32000}
                    rows={8}
                    value={editor.body}
                    disabled={disabled || uncertainSend}
                    onChange={(event) =>
                      setEditor({ ...editor, body: event.target.value })
                    }
                  />
                </label>
                <button
                  type="submit"
                  className={primary}
                  disabled={
                    disabled ||
                    uncertainSend ||
                    !editor.body.trim() ||
                    !editor.to.trim() ||
                    !editor.subject.trim()
                  }>
                  <PiPaperPlaneTilt /> Send from Gmail
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
