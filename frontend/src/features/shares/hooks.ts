import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { externalSharesApi } from '@/api/sharing/api';
import { type ExternalShare } from '@/api/sharing/types';
import { decryptJson, encryptJson, sealSend } from '@/lib/crypto';
import { requireKeys } from '@/stores/session';
import { customFieldDefs, getField, TEMPLATES } from '../vault/secretTemplates';
import type { DecryptedItem, DecryptedFolder } from '../vault/vaultTypes';

export const linkKeys = {
  all: ['external-shares'] as const,
  forItem: (secretId: string) => ['external-shares', secretId] as const,
  config: ['external-shares', 'config'] as const,
};

/** What a share link contains: a label-based snapshot, so the guest page needs no templates. */
export type SharedSnapshot = {
  v: 1;
  name: string;
  typeLabel: string;
  sharedBy: string;
  message?: string;
  fields: Array<{ label: string; value: string; secret?: boolean; mono?: boolean; multiline?: boolean }>;
  /** A frozen folder snapshot; future item additions and edits are not included. */
  items?: Array<{ name: string; typeLabel: string; fields: SharedSnapshot['fields'] }>;
};

/** Stored encrypted under the owner's vault key so only they can re-copy or re-open the link. */
export type OwnerLinkSecret = {
  linkKey: string;
  accessCode?: string;
  fieldKeys: string[];
  message?: string;
  snapshot?: SharedSnapshot;
};

export type LinkTiming = { expiresAt: Date; maxViews: number | null };

/** Fields of an item that can go into a link, with current values. `notes` is included as a field. */
export function shareableFields(item: DecryptedItem) {
  const template = TEMPLATES[item.type];
  const list = template.fields
    .map((f) => ({
      key: f.key,
      label: f.label,
      secret: f.secret,
      mono: f.mono,
      multiline: f.multiline,
      value: getField(item.data, f.key),
    }))
    .filter((f): f is typeof f & { value: string } => !!f.value);
  for (const f of customFieldDefs(item.data))
    list.push({ key: f.key, label: f.label, secret: f.secret, mono: f.mono, multiline: f.multiline, value: f.value });
  if (item.data.notes)
    list.push({
      key: 'notes',
      label: template.notesLabel,
      secret: undefined,
      mono: undefined,
      multiline: true,
      value: item.data.notes,
    });
  return list;
}

export function buildSnapshot(
  item: DecryptedItem,
  fieldKeys: string[],
  sharedBy: string,
  message?: string,
): SharedSnapshot {
  return {
    v: 1,
    name: item.data.name,
    typeLabel: TEMPLATES[item.type].label,
    sharedBy,
    message: message || undefined,
    fields: shareableFields(item)
      .filter((f) => fieldKeys.includes(f.key))
      .map(({ label, value, secret, mono, multiline }) => ({ label, value, secret, mono, multiline })),
  };
}

export function buildLink(id: string, linkKey: string) {
  return `${window.location.origin}/s/${id}#${linkKey}`;
}

export function readOwnerSecret(link: ExternalShare): Promise<OwnerLinkSecret> {
  if (!link.ownerKey) throw new Error('This link was created before links could be re-opened.');
  return decryptJson<OwnerLinkSecret>(requireKeys().vaultKey, link.ownerKey);
}

export function useShareConfig() {
  return useQuery({ queryKey: linkKeys.config, queryFn: externalSharesApi.config, staleTime: Infinity });
}

export function useExternalShares(secretId?: string, folderId?: string) {
  return useQuery({
    queryKey: secretId
      ? linkKeys.forItem(secretId)
      : folderId
        ? [...linkKeys.all, 'folder', folderId]
        : linkKeys.all,
    queryFn: () => externalSharesApi.list(secretId, folderId),
  });
}

export type LinkInsight = {
  active: number;
  /** total opens across all of the item's links */
  views: number;
  lastViewedAt: string | null;
  /** an active link goes to someone outside the owner's email domain */
  outsideActive: boolean;
  /** soonest expiry among active links */
  nextExpiry: string | null;
};

/** Per-item summary of share links, for flags in the vault list and detail view. */
export function summarizeLinks(links: ExternalShare[] | undefined): Map<string, LinkInsight> {
  const out = new Map<string, LinkInsight>();
  for (const link of links ?? []) {
    if (!link.secretId) continue;
    const s = out.get(link.secretId) ?? {
      active: 0,
      views: 0,
      lastViewedAt: null,
      outsideActive: false,
      nextExpiry: null,
    };
    s.views += link.viewCount;
    if (link.lastViewedAt && (!s.lastViewedAt || link.lastViewedAt > s.lastViewedAt))
      s.lastViewedAt = link.lastViewedAt;
    if (link.status === 'active') {
      s.active += 1;
      s.outsideActive ||= link.outsideDomain;
      if (!s.nextExpiry || link.expiresAt < s.nextExpiry) s.nextExpiry = link.expiresAt;
    }
    out.set(link.secretId, s);
  }
  return out;
}

export function useCreateShareLink() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorTitle: "Couldn't create the link" },
    mutationFn: async (input: {
      item: DecryptedItem;
      fieldKeys: string[];
      sharedBy: string;
      message?: string;
      timing: LinkTiming;
      accessCode?: string;
      recipientEmail?: string;
    }) => {
      const snapshot = buildSnapshot(input.item, input.fieldKeys, input.sharedBy, input.message);
      const sealed = await sealSend(snapshot, input.accessCode);
      const owner: OwnerLinkSecret = {
        linkKey: sealed.linkKey,
        accessCode: input.accessCode,
        fieldKeys: input.fieldKeys,
        message: input.message,
      };
      const share = await externalSharesApi.create({
        secretId: input.item.id,
        encryptedData: sealed.encryptedData,
        expiresAt: input.timing.expiresAt.toISOString(),
        maxViews: input.timing.maxViews,
        codeSalt: sealed.codeSalt,
        codeVerifier: sealed.codeVerifier,
        recipientEmail: input.recipientEmail || undefined,
        ownerKey: await encryptJson(requireKeys().vaultKey, owner),
      });
      return { share, link: buildLink(share.id, sealed.linkKey) };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: linkKeys.all }),
  });
}

export function buildFolderSnapshot(
  folder: DecryptedFolder,
  items: DecryptedItem[],
  sharedBy: string,
  message?: string,
): SharedSnapshot {
  if (!items.length || items.length > 1000) throw new Error('Choose between 1 and 1,000 items.');
  if (items.some((item) => !item.isOwner || item.decryptFailed || item.folderId !== folder.id)) {
    throw new Error('Only readable items you own in this folder can be included.');
  }
  const snapshot: SharedSnapshot = {
    v: 1,
    name: folder.name,
    typeLabel: `Folder snapshot · ${items.length} items`,
    sharedBy,
    message: message || undefined,
    fields: [],
    items: items.map((item) => {
      const value = buildSnapshot(
        item,
        shareableFields(item).map((field) => field.key),
        sharedBy,
      );
      return { name: value.name, typeLabel: value.typeLabel, fields: value.fields };
    }),
  };
  if (new TextEncoder().encode(JSON.stringify(snapshot)).length > 650_000) {
    throw new Error('This snapshot is too large. Select fewer items and create another link for the rest.');
  }
  return snapshot;
}

export function useCreateFolderShareLink() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorTitle: "Couldn't create the folder link" },
    mutationFn: async (input: {
      folder: DecryptedFolder;
      items: DecryptedItem[];
      sharedBy: string;
      timing: LinkTiming;
      accessCode?: string;
      recipientEmail?: string;
      message?: string;
    }) => {
      const snapshot = buildFolderSnapshot(input.folder, input.items, input.sharedBy, input.message);
      const sealed = await sealSend(snapshot, input.accessCode);
      const owner: OwnerLinkSecret = {
        linkKey: sealed.linkKey,
        accessCode: input.accessCode,
        fieldKeys: [],
        snapshot,
      };
      const share = await externalSharesApi.create({
        folderId: input.folder.id,
        secretIds: input.items.map((item) => item.id),
        encryptedData: sealed.encryptedData,
        expiresAt: input.timing.expiresAt.toISOString(),
        maxViews: input.timing.maxViews,
        codeSalt: sealed.codeSalt,
        codeVerifier: sealed.codeVerifier,
        recipientEmail: input.recipientEmail || undefined,
        ownerKey: await encryptJson(requireKeys().vaultKey, owner),
      });
      return { share, link: buildLink(share.id, sealed.linkKey) };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: linkKeys.all }),
  });
}

/** Re-activates the same URL with the item's CURRENT values (e.g. after the password changed). */
export function useReopenShareLink() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorTitle: "Couldn't re-open the link" },
    mutationFn: async (input: {
      link: ExternalShare;
      item?: DecryptedItem;
      sharedBy: string;
      timing: LinkTiming;
    }) => {
      const owner = await readOwnerSecret(input.link);
      let snapshot: SharedSnapshot;
      if (input.link.kind === 'folder') {
        if (!owner.snapshot?.items?.length)
          throw new Error('This snapshot cannot be reopened. Create a new link.');
        snapshot = owner.snapshot;
      } else {
        if (!input.item) throw new Error('The shared item is no longer available');
        snapshot = buildSnapshot(input.item, owner.fieldKeys, input.sharedBy, owner.message);
      }
      const sealed = await sealSend(snapshot, owner.accessCode, owner.linkKey);
      const share = await externalSharesApi.reopen(input.link.id, {
        encryptedData: sealed.encryptedData,
        expiresAt: input.timing.expiresAt.toISOString(),
        maxViews: input.timing.maxViews,
        codeSalt: sealed.codeSalt,
        codeVerifier: sealed.codeVerifier,
      });
      return { share, link: buildLink(share.id, owner.linkKey), accessCode: owner.accessCode };
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: linkKeys.all }),
  });
}

export function useEmailShareLink() {
  return useMutation({
    meta: { errorTitle: "Couldn't send the email" },
    mutationFn: ({ id, link }: { id: string; link: string }) => externalSharesApi.email(id, link),
  });
}

export function useRevokeShareLink() {
  const qc = useQueryClient();
  return useMutation({
    meta: { errorTitle: "Couldn't revoke the link" },
    mutationFn: (id: string) => externalSharesApi.revoke(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: linkKeys.all }),
  });
}

export const STATUS_LABEL = {
  active: 'Active',
  expired: 'Expired',
  used: 'Used up',
  revoked: 'Revoked',
  locked: 'Locked',
} as const;

export function emailDomain(email?: string | null) {
  return email && email.includes('@') ? email.split('@').pop()!.toLowerCase() : null;
}

export const DURATIONS = [
  { value: '1h', label: '1 hour', ms: 3_600_000 },
  { value: '24h', label: '24 hours', ms: 86_400_000 },
  { value: '7d', label: '7 days', ms: 7 * 86_400_000 },
  { value: '30d', label: '30 days', ms: 30 * 86_400_000 },
  { value: '90d', label: '90 days (maximum)', ms: 90 * 86_400_000 },
  { value: 'custom', label: 'Custom date and time…', ms: 0 },
] as const;
export type DurationValue = (typeof DURATIONS)[number]['value'];

/** Matches the server's EXTERNAL_SHARE_MAX_LIFETIME_DAYS. */
export const MAX_LINK_DAYS = 90;
// The server measures the limit from its own clock; stay a little inside it so clock drift can't reject a link.
const CLOCK_MARGIN_MS = 10 * 60_000;
const MAX_LINK_MS = MAX_LINK_DAYS * 86_400_000 - CLOCK_MARGIN_MS;

export const VIEW_LIMITS = ['unlimited', '3', '5', '10'] as const;
export type ViewLimit = (typeof VIEW_LIMITS)[number];
export type LinkMode = 'once' | 'period';

export type LinkTimingValue = {
  mode: LinkMode;
  duration: DurationValue;
  viewLimit: ViewLimit;
  /** Local date-time ("YYYY-MM-DDTHH:mm") used when duration is "custom". */
  customExpiry?: string;
};

/** Formats a Date for an <input type="datetime-local"> in the user's own time zone. */
export function toLocalInputValue(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function latestLinkExpiry(now = Date.now()) {
  return new Date(now + MAX_LINK_MS);
}

function expiryFor(value: LinkTimingValue, now: number): Date | null {
  if (value.duration !== 'custom')
    return new Date(now + Math.min(DURATIONS.find((d) => d.value === value.duration)!.ms, MAX_LINK_MS));
  const date = value.customExpiry ? new Date(value.customExpiry) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/** User-facing problem with the chosen expiry, or null when it can be used. */
export function timingError(value: LinkTimingValue, now = Date.now()): string | null {
  const expiry = expiryFor(value, now);
  if (!expiry) return 'Choose the date and time the link expires.';
  if (expiry.getTime() <= now + 60_000) return 'Choose a time at least a few minutes from now.';
  if (expiry.getTime() > now + MAX_LINK_MS) return `Links can last up to ${MAX_LINK_DAYS} days.`;
  return null;
}

export function timingFor(value: LinkTimingValue, now = Date.now()): LinkTiming {
  const problem = timingError(value, now);
  if (problem) throw new Error(problem);
  return {
    expiresAt: expiryFor(value, now)!,
    maxViews: value.mode === 'once' ? 1 : value.viewLimit === 'unlimited' ? null : Number(value.viewLimit),
  };
}

/** Short phrase for toasts, e.g. "for 7 days" or "until 12 Dec 2026, 18:00". */
export function timingSummary(value: LinkTimingValue) {
  if (value.duration !== 'custom')
    return `for ${DURATIONS.find((d) => d.value === value.duration)!.label.replace(' (maximum)', '')}`;
  const date = value.customExpiry ? new Date(value.customExpiry) : null;
  return date ? `until ${date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : '';
}
