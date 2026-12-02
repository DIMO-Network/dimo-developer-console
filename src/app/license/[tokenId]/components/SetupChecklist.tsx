'use client';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { CheckIcon } from '@/components/Icons';
import { useSetupChecklist } from './useSetupChecklist';

export const SetupChecklist = () => {
  const t = useTranslations('license');
  const { visible, progress } = useSetupChecklist();
  if (!visible) return null;

  return (
    <section className="flex flex-col gap-3 rounded-card bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-heading-s text-fg">{t('setup.title')}</h2>
        <span className="text-label text-muted">
          {t('setup.progress', {
            done: progress.requiredDone,
            total: progress.requiredTotal,
          })}
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {progress.steps.map((step) => (
          <li key={step.id}>
            <Link href={step.href} className="flex items-center gap-3 text-body text-fg">
              {step.done ? (
                <CheckIcon />
              ) : (
                <span className="h-4 w-4 rounded-full border border-muted" aria-hidden />
              )}
              <span className="sr-only">
                {t(step.done ? 'setup.done' : 'setup.todo')}
              </span>
              <span>{t(`setup.${step.id}`)}</span>
              {!step.required && (
                <span className="text-label text-muted">{t('setup.optional')}</span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};
