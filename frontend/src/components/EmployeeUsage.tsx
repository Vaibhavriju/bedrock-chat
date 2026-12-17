import { useEffect, useRef, useState } from 'react';
import { EmployeeUsagePage } from '../@types/usage-control';
import useHttp from '../hooks/useHttp';

export default function EmployeeUsage() {
  const { getOnce } = useHttp();
  const loader = useRef(getOnce);
  loader.current = getOnce;
  const [prefix, setPrefix] = useState('');
  const [request, setRequest] = useState<{
    prefix: string;
    cursors: string[];
  }>();
  const [page, setPage] = useState<EmployeeUsagePage>();
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!request) {
      return;
    }
    const abort = new AbortController();
    loader
      .current<EmployeeUsagePage>(
        'admin/limits/employees',
        {
          prefix: request.prefix,
          cursor: request.cursors[request.cursors.length - 1],
        },
        undefined,
        abort.signal
      )
      .then(({ data }) => {
        if (!abort.signal.aborted) {
          setPage(data);
        }
      })
      .catch(() => {
        if (!abort.signal.aborted) {
          setError(true);
        }
      });
    return () => abort.abort();
  }, [request]);

  const load = (values: NonNullable<typeof request>) => {
    setError(false);
    setPage(undefined);
    setRequest(values);
  };

  return (
    <section className="my-6 rounded-2xl border border-gray/20 bg-white p-5 dark:bg-aws-ui-color-dark">
      <h2 className="text-lg font-semibold">Employee usage</h2>
      <p className="mt-1 text-sm opacity-75">
        Requests and reported model tokens across all models, using India time.
      </p>
      <form
        className="my-4 flex flex-wrap gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          load({ prefix: prefix.trim(), cursors: [] });
        }}>
        <input
          className="min-w-0 flex-1 rounded-lg border border-gray/30 bg-transparent px-3 py-2 text-sm"
          aria-label="Employee email prefix"
          placeholder="Filter by start of email"
          value={prefix}
          maxLength={254}
          onChange={(event) => setPrefix(event.target.value)}
        />
        <button className="rounded-lg bg-aws-sea-blue-light px-4 py-2 text-sm font-medium text-white">
          {request ? 'Search usage' : 'Load employee usage'}
        </button>
      </form>
      {request && !error && !page && (
        <p role="status">Loading employee usage…</p>
      )}
      {error && (
        <p role="alert">
          Employee usage could not be loaded. Try searching again.
        </p>
      )}
      {page && !page.configured && (
        <p role="status">Usage tracking is unavailable in this workspace.</p>
      )}
      {page?.configured && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th scope="col" className="px-2 py-3">
                    Employee
                  </th>
                  <th scope="col" className="px-2 py-3">
                    Today / limit
                  </th>
                  <th scope="col" className="px-2 py-3">
                    This month / limit
                  </th>
                  <th scope="col" className="px-2 py-3">
                    Monthly input tokens
                  </th>
                  <th scope="col" className="px-2 py-3">
                    Monthly output tokens
                  </th>
                </tr>
              </thead>
              <tbody>
                {page.employees.map((employee) => (
                  <tr
                    key={employee.email}
                    className="border-t border-gray/20 even:bg-aws-sea-blue-light/5">
                    <th scope="row" className="px-2 py-3 font-medium">
                      {employee.email}
                    </th>
                    <td className="px-2 py-3 whitespace-nowrap">
                      {employee.day.toLocaleString()} /{' '}
                      {employee.dailyRequests?.toLocaleString() ?? 'No cap'}
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap">
                      {employee.month.toLocaleString()} /{' '}
                      {employee.monthlyRequests?.toLocaleString() ?? 'No cap'}
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap">
                      {employee.monthTokens?.input.toLocaleString() ?? '—'}
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap">
                      {employee.monthTokens?.output.toLocaleString() ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!page.employees.length && (
            <p className="py-3 text-sm">No employee accounts on this page.</p>
          )}
          {request && (request.cursors.length > 0 || page.nextCursor) && (
            <div className="mt-4 flex items-center gap-3 text-sm">
              <button
                type="button"
                className="rounded-lg border border-gray/30 px-3 py-2 disabled:opacity-40"
                disabled={!request.cursors.length}
                onClick={() =>
                  load({ ...request, cursors: request.cursors.slice(0, -1) })
                }>
                Previous
              </button>
              <span>Page {request.cursors.length + 1}</span>
              <button
                type="button"
                className="rounded-lg border border-gray/30 px-3 py-2 disabled:opacity-40"
                disabled={!page.nextCursor}
                onClick={() => {
                  if (page.nextCursor) {
                    load({
                      ...request,
                      cursors: [...request.cursors, page.nextCursor],
                    });
                  }
                }}>
                Next
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
