'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DeviceType, Template, TemplatePayload } from '@/types/template';
import type { Entitlement } from '@/services/templateEntitlement';
import { HttpError } from '@/utils/httpError';
import { CLIENT_TIMEOUT_MS, fetchWithTimeout, isTimeout } from '@/utils/fetchWithTimeout';

export interface TemplateBundle {
  template: Template | null;
  vocabulary: DeviceType;
  entitlement: Entitlement;
}

export interface PublishFailure {
  status: number;
  message?: string;
  errors?: string[];
  conflict?: { expected: number | null; actual: number };
}

const templateKey = (id: string) => ['template', id];

const fetchTemplateBundle = async (id: string): Promise<TemplateBundle> => {
  const resp = await fetchWithTimeout(
    `/api/templates/${encodeURIComponent(id)}`,
    {},
    { timeoutMs: CLIENT_TIMEOUT_MS, label: 'The template service' },
  );
  const json = await resp.json();
  // HttpError, not Error: the retry policy in QueryProvider reads the
  // status off the thrown value, and a 401 that arrives as a bare Error is
  // indistinguishable from a timeout, so it gets retried three times.
  if (!resp.ok) throw new HttpError(resp.status, json.error ?? 'Failed to load template');
  return json as TemplateBundle;
};

export const useTemplate = (id: string) =>
  useQuery<TemplateBundle>({
    queryKey: templateKey(id),
    // The version held here is what If-Match sends. A cached one would send a
    // stale precondition and turn a real conflict into a silent rebase.
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: () => fetchTemplateBundle(id),
  });

/**
 * Asks for the bundle again outside the query, so a failure leaves the page as
 * it was: the query's own refetch would put it in an error state, and the page
 * renders an error state instead of the editor. On success the cache gets the
 * fresh bundle. Resolves true when it did.
 */
export const useRecheckTemplate = (id: string) => {
  const queryClient = useQueryClient();
  return useCallback(async () => {
    try {
      const fresh = await fetchTemplateBundle(id);
      queryClient.setQueryData(templateKey(id), fresh);
      return true;
    } catch {
      return false;
    }
  }, [id, queryClient]);
};

export const usePublishTemplate = (id: string) => {
  const queryClient = useQueryClient();
  return useMutation<
    Template,
    PublishFailure,
    { payload: TemplatePayload; version: number | null }
  >({
    mutationFn: async ({ payload, version }) => {
      const resp = await publishRequest(id, payload, version);
      const json = await resp.json();
      if (!resp.ok) {
        throw {
          status: resp.status,
          message: json.error,
          errors: json.errors,
          conflict: json.conflict,
        } as PublishFailure;
      }
      return json.template as Template;
    },
    // The worker answers with the template as stored: keep it, rather than
    // reading it back, which could lag and answer with the version replaced.
    onSuccess: (template) =>
      queryClient.setQueryData<TemplateBundle>(templateKey(id), (old) =>
        old ? { ...old, template } : old,
      ),
  });
};

/**
 * The PUT itself. Split out so the timeout is applied in one place and a
 * timeout can be reported as a PublishFailure -- the shape every caller of
 * this mutation already renders. Thrown as a bare Error it would reach the
 * create page's catch with no `status`, no `errors` and no `message`, and be
 * shown as "Could not create this template", which says nothing about waiting
 * 30 seconds for a service that never replied.
 */
async function publishRequest(
  id: string,
  payload: TemplatePayload,
  version: number | null,
): Promise<Response> {
  try {
    return await fetchWithTimeout(
      `/api/templates/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          // The client states which it means. A null version is a create, and a
          // create says so with If-None-Match: * -- sending no precondition at
          // all is an edit that forgot one, which the route is right to answer
          // 428 to. Forwarded, the worker refuses an id that is taken with a
          // 412, which the route maps to the 409 the create page renders as
          // "a template with this id already exists".
          ...(version === null
            ? { 'If-None-Match': '*' }
            : { 'If-Match': `"${version}"` }),
        },
        body: JSON.stringify(payload),
      },
      { timeoutMs: CLIENT_TIMEOUT_MS, label: 'The template service' },
    );
  } catch (err) {
    // 0 is not a real HTTP status, and that is the point: nothing answered.
    // It keeps the failure in the shape the pages render while staying
    // distinguishable from any status a server could actually send.
    if (isTimeout(err)) throw { status: 0, message: err.message } as PublishFailure;
    throw err;
  }
}
