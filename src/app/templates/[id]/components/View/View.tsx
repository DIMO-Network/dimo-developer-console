'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, type FC } from 'react';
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
  const { data, isLoading, error } = useTemplate(id);
  const publish = usePublishTemplate(id);

  const [draft, setDraft] = useState<Template | null>(null);
  // The template the draft was seeded from. A body and the version it was
  // made on travel together: this moves only when the draft is re-seeded,
  // never on its own because newer data arrived.
  const [base, setBase] = useState<Template | null>(null);
  // Counts re-seeds. The editors are keyed on it: their cells keep their own
  // text, seeded once, so every re-seed has to remount them for the draft to
  // be what is on screen.
  const [seeds, setSeeds] = useState(0);
  const seed = useCallback((template: Template) => {
    setDraft(template);
    setBase(template);
    setSeeds((n) => n + 1);
  }, []);
  const [notes, setNotes] = useState<Normalisation[]>([]);
  const [serverErrors, setServerErrors] = useState<string[]>([]);
  const [conflict, setConflict] = useState<{
    expected: number | null;
    actual: number;
  } | null>(null);
  const [published, setPublished] = useState<number | null>(null);
  const [reloading, setReloading] = useState(false);

  // What If-Match sends: the version of the draft's base, not of the latest
  // data. It must not move when the draft does, nor when a refetch lands under
  // a draft that wasn't re-seeded from it -- that would send an old body as a
  // newer version, and the worker's compare-and-swap would let it overwrite.
  const loadedVersion = base?.version ?? null;
  const readOnly = !(data?.entitlement.canPublish ?? false);

  const dirty =
    draft !== null && base !== null && JSON.stringify(draft) !== JSON.stringify(base);

  // The grid and trim editors. Their cells keep typed text to themselves until
  // focus leaves them, so while focus is in here the draft can look untouched
  // with an edit in progress.
  const editorRef = useRef<HTMLDivElement>(null);
  // Bumped when focus leaves the editors, to check again for newer data.
  const [blurs, setBlurs] = useState(0);

  // Seed the draft, and follow a newer version while the draft holds nothing
  // of the user's: coming back to a template shows the cached copy first and
  // then refetches it, and a reconnect refetches too. Never while focus is in
  // the editors: the text being typed isn't in the draft yet, and remounting
  // the cell would drop it, or commit it onto the old body as it unmounts. A
  // draft with edits stays on the version they were made on, so Publish gets
  // a conflict, not a win; the notice below offers the newer one.
  useEffect(() => {
    const fresh = data?.template;
    if (!fresh) return;
    if (draft === null) {
      seed(fresh);
      return;
    }
    // Versions are immutable: the same number is the same body, and a lower
    // one (a lagging read) must never move the page backwards.
    if (dirty || !base || fresh.version <= base.version) return;
    const editors = editorRef.current;
    if (editors?.contains(document.activeElement)) return;
    // A cell holding text that didn't parse keeps it out of the draft too.
    if (editors?.querySelector('[aria-invalid="true"]')) return;
    seed(fresh);
    // Said of the version being left.
    setPublished(null);
    setNotes([]);
    setServerErrors([]);
  }, [data, draft, base, dirty, blurs, seed]);

  // Switches to the newer version the notice offers. It is already loaded, so
  // nothing is fetched and nothing can fail.
  const loadNewer = () => {
    if (!data?.template) return;
    seed(data.template);
    setConflict(null);
    setPublished(null);
    setNotes([]);
    setServerErrors([]);
  };

  // Newer than the draft's base and not followed: there are edits, or one is
  // being typed.
  const newerVersion =
    data?.template && base && data.template.version > base.version
      ? data.template.version
      : null;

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

  const recheckTemplate = useRecheckTemplate(id);

  // The fresh document has to be in hand BEFORE the draft is cleared. Clearing
  // first and letting the refetch land later hands the seeding effect the stale
  // template it already has: the draft is re-seeded from it, the effect then
  // no-ops because the draft is no longer null, and loadedVersion advances over
  // a body nobody reloaded. The next Publish sends the new version with the old
  // body, the worker's compare-and-swap passes, and the other curator's edits
  // are gone -- the lost update this whole panel exists to prevent. Same
  // ordering as onPublish, for the same reason. (The draft now carries its
  // base version too, so a wrong order here would no longer send an old body
  // as a newer version; it is kept as the order that shows the right body
  // first time.)
  //
  // Fetched outside the query (recheckTemplate): a failure leaves the page and
  // the draft as they were and says so, where the query's own refetch would
  // put the page in an error state with the draft already cleared.
  const onReload = async () => {
    setReloading(true);
    try {
      const current = (await recheckTemplate())?.template;
      // Only onto the version the conflict named, or later: a read that lags
      // behind it, or finds the template gone, would discard the draft for
      // nothing. The draft stays, and so does the panel.
      if (current && (!conflict || current.version >= conflict.actual)) {
        setDraft(null);
        setConflict(null);
        setServerErrors([]);
        setNotes([]);
        setPublished(null);
      } else {
        setServerErrors([t('editor.loadFailed')]);
      }
    } finally {
      setReloading(false);
    }
  };

  // A read-only viewer is re-checked in place rather than told to reload. Same
  // order as onReload: the fresh bundle is in hand before the draft is cleared,
  // so the draft re-seeds from the new body, never under a newer version.
  // Discarding it loses nothing: read only, there are no edits in it.
  // A failed re-check changes nothing: the banner and its way forward stay.
  const [rechecking, setRechecking] = useState(false);
  const recheckAccess = useCallback(async () => {
    setRechecking(true);
    try {
      // Not onto a template that is gone: nothing would re-seed the draft.
      if ((await recheckTemplate())?.template) setDraft(null);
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
      // The worker answers with the template as stored, so that is the new
      // base: no read after the write, which could lag and answer with the
      // version just replaced. usePublishTemplate puts it in the cache too.
      seed(result);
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
                {t.rich(base?.author ? 'editor.headerWithAuthor' : 'editor.header', {
                  code: (chunks) => (
                    <span className="break-all font-mono text-code">{chunks}</span>
                  ),
                  id: draft.id,
                  version: loadedVersion ?? '',
                  author: base?.author ?? '',
                })}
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

          {newerVersion !== null && !conflict && (
            <div role="status" className="flex flex-col gap-2 rounded-card bg-card p-4">
              {/* Always says what loading discards: a cell can be holding text
                  that isn't in the draft yet, even when nothing reads as
                  edited. */}
              <span className="text-body-sm text-fg">
                {t('editor.newer.notice', {
                  version: newerVersion,
                  base: loadedVersion ?? '',
                })}
              </span>
              <div>
                <Button variant="secondary" onClick={loadNewer}>
                  {t('editor.newer.load', { version: newerVersion })}
                </Button>
              </div>
            </div>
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

          {/* Keyed on the re-seed count: cells keep their own text, seeded
              once, so a re-seed has to remount them for the draft to be what
              is on screen. Following a newer version never remounts while
              focus is in here (see the seeding effect); the other re-seeds
              come from Publish, Reload and Load, which take focus with the
              click. Inert while a publish is in flight, because it re-seeds
              from what the worker stored: an edit made meanwhile would be
              lost. */}
          <div
            key={seeds}
            inert={publish.isPending}
            ref={editorRef}
            className="flex flex-col gap-6"
            onBlur={(e) => {
              // Focus leaving the editors altogether, not moving between cells.
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setBlurs((n) => n + 1);
              }
            }}
          >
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
        </div>
      )}
    </QueryPageWrapper>
  );
};
