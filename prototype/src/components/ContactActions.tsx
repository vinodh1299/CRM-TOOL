import { motion } from 'framer-motion';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import type { Asset } from '../mock/types';
import { cx } from './ui';

type Tone = 'light' | 'dash';

interface ContactActionsProps {
  asset: Pick<Asset, 'assetCode' | 'assetName' | 'ownerName' | 'ownerContact' | 'ownerEmail'>;
  tone?: Tone;
  className?: string;
  /** Called after the user picks an action (e.g. to ask “How did it go?”). */
  onAction?: (channel: 'CALL' | 'WHATSAPP' | 'EMAIL') => void;
  /** Overrides the default WhatsApp greeting. */
  whatsappText?: string;
}

/** Indian numbers default to +91 when stored without a country code. */
export function toE164Digits(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

const ACTIONS = [
  { id: 'call', label: 'Call', icon: Phone, color: '#0072B2' },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, color: '#25D366' },
  { id: 'mail', label: 'Mail', icon: Mail, color: '#D55E00' },
] as const;

const BASE = {
  light: 'border-slate-200 bg-white text-slate-600 hover:text-white',
  dash: 'border-[var(--dash-border)] bg-[var(--dash-faint)] text-[var(--dash-muted)] hover:text-white',
} as const;

/** Call / WhatsApp / Mail shortcuts for an asset's owner. */
export function ContactActions({ asset, tone = 'light', className, onAction, whatsappText }: ContactActionsProps) {
  const phone = toE164Digits(asset.ownerContact);
  const greeting = `Hello ${asset.ownerName}, this is regarding ${asset.assetName} (${asset.assetCode}).`;
  const href: Record<(typeof ACTIONS)[number]['id'], string | null> = {
    call: phone ? `tel:+${phone}` : null,
    whatsapp: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(whatsappText ?? greeting)}` : null,
    mail: asset.ownerEmail ? `mailto:${asset.ownerEmail}?subject=${encodeURIComponent(`${asset.assetCode} — ${asset.assetName}`)}&body=${encodeURIComponent(greeting)}` : null,
  };

  return (
    <div role="group" aria-label={`Contact ${asset.ownerName}`} className={cx('flex items-center gap-1.5', className)}>
      {ACTIONS.map((a, i) => {
        const url = href[a.id];
        const label = `${a.label} ${asset.ownerName}`;
        const content = <a.icon size={15} aria-hidden />;
        const cls = cx(
          'group/contact relative grid h-8 w-8 place-items-center overflow-hidden rounded-full border transition-colors duration-200',
          BASE[tone],
          !url && 'pointer-events-none opacity-40',
        );
        return (
          <motion.span
            key={a.id}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ delay: 0.15 + i * 0.05, type: 'spring', stiffness: 500, damping: 28 }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.9 }}
            className="inline-flex"
          >
            {url ? (
              <a
                href={url}
                target={a.id === 'whatsapp' ? '_blank' : undefined}
                rel={a.id === 'whatsapp' ? 'noopener noreferrer' : undefined}
                aria-label={label}
                title={label}
                onClick={() => onAction?.(a.id === 'call' ? 'CALL' : a.id === 'whatsapp' ? 'WHATSAPP' : 'EMAIL')}
                className={cls}
                style={{ ['--c' as string]: a.color }}
              >
                <span aria-hidden className="absolute inset-0 scale-0 rounded-full bg-[var(--c)] transition-transform duration-200 group-hover/contact:scale-100" />
                <span className="relative">{content}</span>
              </a>
            ) : (
              <span aria-label={`${a.label} unavailable: no ${a.id === 'mail' ? 'email' : 'phone number'}`} title={`No ${a.id === 'mail' ? 'email' : 'phone number'} on file`} className={cls} role="img">
                {content}
              </span>
            )}
          </motion.span>
        );
      })}
    </div>
  );
}
