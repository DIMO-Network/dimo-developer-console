'use client';

import React, { useCallback, useEffect, useMemo, useState, type FC } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/Button';
import { Title } from '@/components/Title';
import { QueryPageWrapper } from '@/components/QueryPageWrapper';
import { HttpError } from '@/utils/httpError';
import { TrimGrid } from '@/components/TemplateEditor/TrimGrid';
import { TrimSelectorEditor } from '@/components/TemplateEditor/TrimSelectorEditor';
import { NormalisationPanel } from '@/components/TemplateEditor/NormalisationPanel';
import { EntitlementBanner } from '@/components/TemplateEditor/EntitlementBanner';
import {
  useTemplate,
  usePublishTemplate,
  useRecheckTemplate,
  type PublishFailure,
} from '@/hooks/queries/useTemplate';
import { addTrim, toPayload } from '@/utils/templateGrid';
import { validateDraft } from '@/utils/templateValidate';
import type { Normalisation } from '@/utils/templateCoerce';
import type { Template } from '@/types/template';

interface Props {
  id: string;
}

export const TemplateEditorView: FC<Props> = ({ id }) => {
  const t = useTranslations('templates');
  const { data, isLoading, error, refetch } = useTemplate(id);
  const publish = usePublishTemplate(id);

  const [draft, setDraft] = useState<Template | null>(null);
  const [notes, setNotes] = useState<Normalisation[]>([]);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [conflict, setConflict] = useState<{
    expected: number | null;
    actual: number;
  } | null>(null);
  const [published, setPublished] = useState<number | null>(null);
  const [reloading, setReloading] = useState(false);

  // The version loaded, held apart from the draft: it is what If-Match sends,
  // and it must not move when the draft does.
  const loadedVersion = data?.template?.version ?? null;
  const readOnly = !(data?.entitlement.canPublish ?? false);

  useEffect(() => {
    if (data?.template && draft === null) setDraft(data.template);
  }, [data, draft]);

  const dirty =
    draft !== null &&
    data?.template !== null &&
    JSON.stringify(draft) !== JSON.stringify(data?.template);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const localErrors = useMemo(
    () => (draft && data ? validateDraft(draft, data.vocabulary) : []),
    [draft, data],
  );

  // The fresh document has to be in hand BEFORE the draft is cleared. Clearing
  // first and letting the refetch land later hands the seeding effect the stale
  // template it already has: the draft is re-seeded from it, the effect then
  // no-ops because the draft is no longer null, and loadedVersion advances over
  // a body nobody reloaded. The next Publish sends the new version with the old
  // body, the worker's compare-and-swap passes, and the other curator's edits
  // are gone -- the lost update this whole panel exists to prevent. Same
  // ordering as onPublish, for the same reason.
  const onReload = async () => {
    setReloading(true);
    try {
      await refetch();
      setDraft(null);
      setConflict(null);
      setServerErrors([]);
    } finally {
      setReloading(false);
    }
  };

  // A read-only viewer is re-checked in place rather than told to reload. Same
  // order as onReload: the fresh bundle is in hand before the draft is cleared,
  // so the draft re-seeds from the new body, never under a newer version.
  // Discarding it loses nothing: read only, there are no edits in it.
  // A failed re-check changes nothing: the banner and its way forward stay.
  const recheckTemplate = useRecheckTemplate(id);
  const [rechecking, setRechecking] = useState(false);
  const recheckAccess = useCallback(async () => {
    setRechecking(true);
    try {
      if (await recheckTemplate()) setDraft(null);
    } finally {
      setRechecking(false);
    }
  }, [recheckTemplate]);

  // Following the banner's link to create a license leaves this page, and
  // coming back mounts it again, which fetches afresh. This covers a license
  // created in another tab: check again whenever this tab is shown.
  const licenseRequired = data?.entitlement.kind === 'license-required';
  useEffect(() => {
    if (!licenseRequired) return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void recheckAccess();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [licenseRequired, recheckAccess]);

  const onPublish = async () => {
    if (!draft || loadedVersion === null) return;
    setServerErrors([]);
    setConflict(null);
    try {
      const result = await publish.mutateAsync({
        payload: toPayload(draft),
        version: loadedVersion,
      });
      setPublished(result.version);
      setNotes([]);
      await refetch();
      setDraft(null);
    } catch (err) {
      const failure = err as PublishFailure;
      if (failure.status === 409 && failure.conflict) setConflict(failure.conflict);
      else
        setServerErrors(failure.errors ?? [failure.message ?? t('editor.publishFailed')]);
    }
  };

  return (
    <QueryPageWrapper
      loading={isLoading}
      error={error ?? undefined}
      // A 401 here means the session cannot edit templates, which is a
      // different thing to do about it than a 404 or a server fault. The
      // generic line alone left the reason on the network tab only, so the
      // server's own wording is carried through when there is one.
      customErrorMessage={
        error instanceof HttpError
          ? t('editor.loadFailedDetail', { message: error.message, status: error.status })
          : t('editor.loadFailed')
      }
    >
      {draft && data && (
        <div className="flex flex-col gap-6">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <Title>
                {draft.manufacturer.name} {draft.model} {draft.year}
              </Title>
              <span className="text-body-sm text-muted">
                {t.rich(
                  data.template?.author ? 'editor.headerWithAuthor' : 'editor.header',
                  {
                    code: (chunks) => (
                      <span className="break-all font-mono text-code">{chunks}</span>
                    ),
                    id: draft.id,
                    version: loadedVersion ?? '',
                    author: data.template?.author ?? '',
                  },
                )}
              </span>
            </div>
            {!readOnly && (
              <div className="flex items-center gap-2">
                <Button variant="secondary" onClick={() => setDraft(addTrim(draft, ''))}>
                  {t('editor.addTrim')}
                </Button>
                <Button
                  onClick={onPublish}
                  loading={publish.isPending}
                  disabled={localErrors.length > 0 || !dirty}
                >
                  {t('editor.publish')}
                </Button>
              </div>
            )}
          </header>

          <EntitlementBanner
            entitlement={data.entitlement}
            // Only when the check failed: a retry can't change any other answer.
            onRetry={
              data.entitlement.kind === 'unavailable'
                ? () => void recheckAccess()
                : undefined
            }
            retrying={rechecking}
          />

          {published !== null && (
            <p className="text-body-sm text-fg">
              {t('editor.published', { version: published })}
            </p>
          )}

          {conflict && (
            <div
              role="alert"
              className="flex flex-col gap-2 rounded-card bg-negative-soft p-4"
            >
              <span className="text-body-sm text-negative">
                {t('editor.conflict.moved', {
                  actual: conflict.actual,
                  expected: conflict.expected ?? '',
                })}
              </span>
              <span className="text-body-sm text-fg">{t('editor.conflict.kept')}</span>
              <div>
                <Button variant="secondary" loading={reloading} onClick={onReload}>
                  {t('editor.conflict.reload')}
                </Button>
              </div>
            </div>
          )}

          {(localErrors.length > 0 || serverErrors.length > 0) && (
            <ul className="flex flex-col gap-1 rounded-card bg-negative-soft p-4">
              {[...serverErrors, ...localErrors].map((e) => (
                <li key={e} className="text-body-sm text-negative">
                  {e}
                </li>
              ))}
            </ul>
          )}

          <NormalisationPanel notes={notes} onDismiss={() => setNotes([])} />

          <TrimGrid
            template={draft}
            vocab={data.vocabulary}
            readOnly={readOnly}
            onChange={setDraft}
            onNormalise={(note) => setNotes((prev) => [...prev, note])}
          />

          <div className="flex flex-col gap-3">
            {draft.trims.map((trim, i) => (
              <TrimSelectorEditor
                // Keyed on the position, never on the name: the name input
                // below rewrites trim.name on every keystroke, so a name key
                // changes per character, React remounts the subtree, and the
                // input loses focus after one character while every local draft
                // in the trim is discarded mid-edit. Position is what is stable
                // here -- trims are appended and removed, never reordered.
                key={i}
                template={draft}
                trimIndex={i}
                readOnly={readOnly}
                onChange={setDraft}
              />
            ))}
          </div>
        </div>
      )}
    </QueryPageWrapper>
  );
};
