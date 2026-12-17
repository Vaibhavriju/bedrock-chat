import { UsageSnapshot } from '../@types/usage-control';

export default function UsageSummary({ data }: { data: UsageSnapshot }) {
  if (!data.configured) {
    return (
      <p role="status">Usage tracking is unavailable in this workspace.</p>
    );
  }
  const measured = data.scopes.filter(
    (scope) => scope.todayTokens || scope.monthTokens
  );
  return (
    <div>
      <p className="mb-3 text-sm">{data.day} · Resets at midnight India time</p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              <th className="p-2">Requests</th>
              <th className="p-2">Today / cap</th>
              <th className="p-2">This month / cap</th>
            </tr>
          </thead>
          <tbody>
            {data.scopes.map((row) => (
              <tr key={row.scope} className="border-t border-gray/20">
                <th className="p-2 font-medium">{row.scope}</th>
                <td className="p-2 whitespace-nowrap">
                  {row.day.toLocaleString()} /{' '}
                  {row.dailyRequests?.toLocaleString() ?? 'No cap'}
                </td>
                <td className="p-2 whitespace-nowrap">
                  {row.month.toLocaleString()} /{' '}
                  {row.monthlyRequests?.toLocaleString() ?? 'No cap'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {measured.length > 0 && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="p-2">Bedrock usage</th>
                <th className="p-2">Input</th>
                <th className="p-2">Output</th>
                <th className="p-2">Cache read</th>
                <th className="p-2">Cache write</th>
              </tr>
            </thead>
            <tbody>
              {measured.flatMap((scope) =>
                (
                  [
                    ['Today', scope.todayTokens],
                    ['This month', scope.monthTokens],
                  ] as const
                )
                  .filter(([, tokens]) => tokens)
                  .map(([period, tokens]) => (
                    <tr
                      key={scope.scope + period}
                      className="border-t border-gray/20">
                      <th className="p-2 font-medium">
                        {scope.scope} · {period}
                      </th>
                      <td className="p-2">{tokens?.input.toLocaleString()}</td>
                      <td className="p-2">{tokens?.output.toLocaleString()}</td>
                      <td className="p-2">
                        {tokens?.cacheRead.toLocaleString()}
                      </td>
                      <td className="p-2">
                        {tokens?.cacheWrite.toLocaleString()}
                      </td>
                    </tr>
                  ))
              )}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs opacity-70">{data.notice}</p>
    </div>
  );
}
