import { useEffect, useRef, useState } from 'react';
import { Model } from '../@types/conversation';
import { ModelItem } from '../@types/global-config';
import { UsageSnapshot } from '../@types/usage-control';
import useHttp from '../hooks/useHttp';
import ModalDialog from './ModalDialog';
import UsageSummary from './UsageSummary';

export default function UsageDialog({
  model,
  models,
  onClose,
}: {
  model: Model;
  models?: ModelItem[];
  onClose: () => void;
}) {
  const http = useHttp();
  const loader = useRef(http.getOnce);
  loader.current = http.getOnce;
  const [selectedModel, setSelectedModel] = useState(model);
  const [data, setData] = useState<UsageSnapshot>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setData(undefined);
    setError(false);
    setLoading(true);
    loader
      .current<UsageSnapshot>(
        'usage/me',
        { model: selectedModel },
        undefined,
        abort.signal
      )
      .then((response) => {
        if (!abort.signal.aborted) {
          setData(response.data);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setError(true);
        }
      })
      .finally(() => {
        if (!abort.signal.aborted) {
          setLoading(false);
        }
      });
    return () => abort.abort();
  }, [selectedModel, refresh]);
  return (
    <ModalDialog isOpen title="Your usage" showCloseIcon onClose={onClose}>
      {Boolean(models?.length) && (
        <label className="mb-4 block text-sm font-medium">
          Model breakdown
          <select
            className="mt-1 block w-full rounded-lg border border-gray/30 bg-white px-3 py-2 dark:bg-aws-paper-dark"
            value={selectedModel}
            onChange={(event) => setSelectedModel(event.target.value as Model)}>
            {!models?.some((item) => item.modelId === selectedModel) && (
              <option value={selectedModel}>{selectedModel}</option>
            )}
            {models?.map((item) => (
              <option key={item.modelId} value={item.modelId}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && <p role="status">Loading usage…</p>}
      {error && <p role="alert">Usage could not be loaded. Try refreshing.</p>}
      {data && (
        <UsageSummary
          data={{
            ...data,
            scopes: data.scopes.filter((row) =>
              row.scope.startsWith('Your account')
            ),
          }}
        />
      )}
      <button
        type="button"
        className="mt-4 rounded-lg border border-gray/30 px-3 py-2"
        onClick={() => setRefresh((value) => value + 1)}>
        Refresh usage
      </button>
    </ModalDialog>
  );
}
