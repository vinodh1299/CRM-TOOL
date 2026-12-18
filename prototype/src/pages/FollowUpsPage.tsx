import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { useApi } from '../mock/store';
import type { FollowUpItem } from '../mock/backend';
import { ACTIVITY_LABEL } from '../mock/rules';
import { Badge, Button, Card, CardHeader, Empty, PageHeader, cx, useAction } from '../components/ui';
import { fmtDateTime, fmtRelative } from '../lib/format';
import { ContactActions } from '../components/ContactActions';
import { LeadContact, LeadStatusBadge, ScoreBadge } from '../components/leads';

const BUCKETS: { id: FollowUpItem['bucket']; title: string; tone: string }[] = [
  { id: 'overdue', title: 'Overdue', tone: 'text-red-700' },
  { id: 'today', title: 'Due today', tone: 'text-amber-700' },
  { id: 'upcoming', title: 'Next 7 days', tone: 'text-slate-900' },
  { id: 'later', title: 'Later', tone: 'text-slate-500' },
];

export function FollowUpsPage() {
  const api = useApi()!;
  const me = api.me();
  const run = useAction();
  const items = api.followUps();
  const leadItems = api.leadFollowUps().filter((f) => f.bucket !== 'later');

  return (
    <div>
      <PageHeader
        title="Follow-ups"
        sub={
          me.role === 'EMPLOYEE'
            ? 'Planned work and follow-up dates on your assets. Times in IST.'
            : me.role === 'ZONE_ADMIN'
              ? `Follow-ups on ${api.zoneName(me.zoneId)} assets. Times in IST.`
              : 'Follow-ups across all zones. Times in IST.'
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {BUCKETS.map((b) => {
          const list = items.filter((i) => i.bucket === b.id);
          return (
            <Card key={b.id}>
              <CardHeader title={<span className={b.tone}>{`${b.title} (${list.length})`}</span>} />
              {list.length === 0 ? (
                <Empty title="Nothing here" />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {list.map((i) => (
                    <li key={i.activity.id + i.kind} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge>{ACTIVITY_LABEL[i.activity.activityType]}</Badge>
                          <span className="text-sm font-medium text-slate-900">{i.activity.subject}</span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          <Link to={`/assets/${i.asset.id}`} className="font-mono hover:underline">
                            {i.asset.assetCode}
                          </Link>{' '}
                          · {i.asset.assetName}
                        </p>
                        <p className={cx('mt-0.5 text-xs', b.id === 'overdue' ? 'text-red-700' : 'text-slate-500')}>
                          {fmtDateTime(i.dueAt)} ({fmtRelative(i.dueAt)}){me.role !== 'EMPLOYEE' && ` · ${api.userName(i.asset.currentEmployeeId)}`}
                          {i.kind === 'next_follow_up' && ' · follow-up from an earlier activity'}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        {me.role === 'EMPLOYEE' && <ContactActions asset={i.asset} />}
                        <Button size="sm" variant="ghost" onClick={() => run(() => api.completeActivity(i.activity.id), 'Marked done.')}>
                          <CheckCircle2 size={14} /> Done
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>

      <Card className="mt-4">
        <CardHeader title={`Lead follow-ups (${leadItems.length})`} sub="Overdue, today and the next 7 days." />
        {leadItems.length === 0 ? (
          <Empty title="No lead follow-ups due" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {leadItems.map((f) => (
              <li key={f.lead.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link to={`/leads/${f.lead.id}`} className="text-sm font-medium text-slate-900 hover:underline">
                      {f.lead.name}
                    </Link>
                    <LeadStatusBadge status={f.lead.status} />
                    <ScoreBadge score={f.lead.score} band={f.lead.band} compact />
                  </div>
                  {f.note && <p className="mt-0.5 text-sm text-slate-600">{f.note}</p>}
                  <p className={cx('mt-0.5 text-xs', f.bucket === 'overdue' ? 'text-red-700' : 'text-slate-500')}>
                    {fmtDateTime(f.dueAt)} ({fmtRelative(f.dueAt)}){me.role !== 'EMPLOYEE' && ` · ${api.userName(f.lead.assigneeId)}`}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <LeadContact api={api} lead={f.lead} />
                  <Button size="sm" variant="ghost" onClick={() => run(() => api.completeLeadFollowUp(f.lead.id), 'Follow-up done.')}>
                    <CheckCircle2 size={14} /> Done
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
