import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { useApi } from '../mock/store';
import { ACTIVITY_LABEL } from '../mock/rules';
import { Badge, Card, Empty, PageHeader, cx, tableCls } from '../components/ui';
import { fmtDateTime } from '../lib/format';

export function MyHistoryPage() {
  const api = useApi()!;
  const rows = api.myActivityHistory();
  return (
    <div>
      <PageHeader
        title="My activity history"
        sub="Every activity you have logged. On assets you no longer hold you see only the basics: no details, documents or other people’s work."
      />
      <Card>
        {rows.length === 0 ? (
          <Empty title="You haven’t logged any activities yet" />
        ) : (
          <div className="overflow-x-auto">
            <table className={tableCls.table}>
              <thead>
                <tr>
                  <th className={tableCls.th}>Date</th>
                  <th className={tableCls.th}>Asset</th>
                  <th className={tableCls.th}>Type</th>
                  <th className={tableCls.th}>Subject</th>
                  <th className={tableCls.th}>Access</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.activityId}>
                    <td className={tableCls.td + ' whitespace-nowrap'}>{fmtDateTime(r.activityAt)}</td>
                    <td className={tableCls.td + ' font-mono text-xs'}>
                      {r.assetId ? (
                        <Link to={`/assets/${r.assetId}`} className="text-teal-800 hover:underline">
                          {r.assetCode}
                        </Link>
                      ) : (
                        r.assetCode
                      )}
                    </td>
                    <td className={tableCls.td}>
                      <Badge>{ACTIVITY_LABEL[r.activityType]}</Badge>
                    </td>
                    <td className={cx(tableCls.td, r.status === 'CANCELLED' && 'text-slate-400 line-through')}>{r.subject}</td>
                    <td className={tableCls.td}>
                      {r.assetId ? (
                        <span className="text-xs text-emerald-700">Current</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-slate-500">
                          <Lock size={12} /> No longer assigned
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
