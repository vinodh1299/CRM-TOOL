import { useState } from 'react';
import { motion } from 'framer-motion';
import { containerVariants } from '../components/motion';
import { backend, setSession, useDbState } from '../mock/store';
import { ROLE_LABEL } from '../mock/rules';
import type { Role } from '../mock/types';
import { Button, Card, Field, Input, useAction } from '../components/ui';

const ROLE_ORDER: Role[] = ['SUPER_ADMIN', 'ZONE_ADMIN', 'EMPLOYEE'];

export function LoginPage() {
  const state = useDbState();
  const run = useAction();
  const [email, setEmail] = useState('');
  const users = state.users.filter((u) => u.status === 'ACTIVE');

  const signIn = (userId: string) => {
    const u = run(() => backend.login(userId));
    if (u) setSession(u.id);
  };

  return (
    <div className="min-h-full bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="mb-8 flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg bg-teal-700 font-bold text-white">AM</div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Asset Management & Employee Workflow</h1>
            <p className="text-sm text-slate-500">Prototype · dummy data · no database</p>
          </div>
        </motion.div>

        <motion.div variants={containerVariants} initial="hidden" animate="show" className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <Card className="p-5">
            <h2 className="text-base font-semibold">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500">
              Passwords, MFA and reset emails come later (spec section 17). Enter a demo email, or pick a user.
            </p>
            <form
              className="mt-4 space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const u = state.users.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
                signIn(u?.id ?? 'unknown');
              }}
            >
              <Field label="Work email">{(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@demo.local" autoComplete="username" />}</Field>
              <Button variant="primary" type="submit" className="w-full">
                Sign in
              </Button>
            </form>
          </Card>

          <Card>
            <div className="border-b border-slate-100 px-5 py-3">
              <h2 className="text-sm font-semibold">Demo users</h2>
            </div>
            <div className="divide-y divide-slate-100">
              {ROLE_ORDER.map((role) => (
                <div key={role} className="px-5 py-3">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{ROLE_LABEL[role]}</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {users
                      .filter((u) => u.role === role)
                      .map((u) => (
                        <button
                          key={u.id}
                          onClick={() => signIn(u.id)}
                          className="rounded-md border border-slate-200 px-3 py-2 text-left transition-[transform,border-color,background-color] duration-200 hover:-translate-y-0.5 hover:border-teal-600 hover:bg-teal-50 motion-reduce:hover:translate-y-0"
                        >
                          <span className="block text-sm font-medium text-slate-900">{u.fullName}</span>
                          <span className="block text-xs text-slate-500">
                            {u.zoneId ? state.zones.find((z) => z.id === u.zoneId)?.name : 'All zones'} · {u.email}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </motion.div>
      </div>
    </div>
  );
}
