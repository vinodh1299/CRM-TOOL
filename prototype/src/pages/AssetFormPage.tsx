import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, AlertTriangle } from 'lucide-react';
import { useApi } from '../mock/store';
import type { RegisterAssetInput } from '../mock/backend';
import { Button, Card, Field, Input, PageHeader, Select, Textarea, useAction } from '../components/ui';

const EMPTY: RegisterAssetInput = {
  assetTypeId: '',
  assetName: '',
  description: '',
  ownerName: '',
  ownerContact: '',
  ownerEmail: '',
  address: '',
  city: 'Bengaluru',
  state: 'Karnataka',
  postalCode: '',
};

export function AssetFormPage() {
  const api = useApi()!;
  const me = api.me();
  const navigate = useNavigate();
  const run = useAction();
  const [form, setForm] = useState<RegisterAssetInput>({ ...EMPTY, assetTypeId: api.assetTypes()[0]?.id ?? '' });
  const set = (k: keyof RegisterAssetInput) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!api.canRegister()) {
    return (
      <Card className="p-6 text-sm text-slate-600">
        You don’t have permission to register assets. A Super Admin can grant it.{' '}
        <Link to="/assets" className="font-medium text-teal-800 underline">
          Back to assets
        </Link>
      </Card>
    );
  }

  const dups = api.findDuplicates(form.ownerContact, form.address);

  return (
    <div className="max-w-3xl">
      <Link to="/assets" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft size={15} /> Assets
      </Link>
      <PageHeader
        title="Register asset"
        sub={me.role === 'ZONE_ADMIN' ? `It will be placed in ${api.zoneName(me.zoneId)} automatically.` : 'The system assigns the asset code when you save.'}
      />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const r = run(() => api.registerAsset(form), 'Asset registered.');
          if (r) navigate(`/assets/${r.asset.id}`);
        }}
      >
        <Card className="space-y-6 p-5">
          <section className="grid gap-4 sm:grid-cols-2">
            <h2 className="text-sm font-semibold text-slate-900 sm:col-span-2">Asset</h2>
            <Field label="Type" required>
              {(id) => (
                <Select id={id} value={form.assetTypeId} onChange={set('assetTypeId')}>
                  {api.assetTypes().map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Asset name" required>
              {(id) => <Input id={id} value={form.assetName} onChange={set('assetName')} placeholder="e.g. Residential plot — survey 41/2" />}
            </Field>
            <div className="sm:col-span-2">
              <Field label="Description">{(id) => <Textarea id={id} value={form.description} onChange={set('description')} />}</Field>
            </div>
          </section>

          <section className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
            <h2 className="text-sm font-semibold text-slate-900 sm:col-span-2">Owner / contact</h2>
            <Field label="Owner name" required>
              {(id) => <Input id={id} value={form.ownerName} onChange={set('ownerName')} />}
            </Field>
            <Field label="Contact number" required>
              {(id) => <Input id={id} value={form.ownerContact} onChange={set('ownerContact')} placeholder="+91 98450 00000" inputMode="tel" />}
            </Field>
            <Field label="Email">{(id) => <Input id={id} type="email" value={form.ownerEmail} onChange={set('ownerEmail')} />}</Field>
          </section>

          <section className="grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
            <h2 className="text-sm font-semibold text-slate-900 sm:col-span-2">Location</h2>
            <div className="sm:col-span-2">
              <Field label="Address" required>
                {(id) => <Input id={id} value={form.address} onChange={set('address')} />}
              </Field>
            </div>
            <Field label="City" required>
              {(id) => <Input id={id} value={form.city} onChange={set('city')} />}
            </Field>
            <Field label="State" required>
              {(id) => <Input id={id} value={form.state} onChange={set('state')} />}
            </Field>
            <Field label="PIN code" required>
              {(id) => <Input id={id} value={form.postalCode} onChange={set('postalCode')} inputMode="numeric" />}
            </Field>
          </section>

          {dups.count > 0 && (
            <div className="flex gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>
                Possible duplicate: {dups.count} asset(s) already use this contact and address{dups.codes.length ? ` (${dups.codes.join(', ')})` : ''}. You can still save.
              </span>
            </div>
          )}
        </Card>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" onClick={() => navigate('/assets')}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Register asset
          </Button>
        </div>
      </form>
    </div>
  );
}
