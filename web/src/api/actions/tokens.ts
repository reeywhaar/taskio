import { request } from "@app/api/transport";
import type { Token } from "@app/api/types";

export const getTokens = () => request<{ tokens: Token[] }>("/api/tokens");

/** The secret is in this response and nowhere else, ever. */
/** One project a token reaches, by slug — empty is the default — and its scope there. */
export type RowBody = { project: string; scope: string };

export const postTokens = (body: {
  label: string;
  scope?: string;
  projects?: RowBody[];
  expires_at?: number;
  idle_seconds?: number;
}) =>
  request<{ token: Token; secret: string }>("/api/tokens", {
    method: "POST",
    body,
  });

/**
 * Changes everything about a token but its secret. A field left out is left alone, and an
 * expires_at of 0 takes the expiry away.
 */
export type TokenPatch = {
  label?: string;
  scope?: string;
  projects?: RowBody[];
  expires_at?: number;
  idle_seconds?: number;
  /** For an agent in a room, and no other. */
  muted?: boolean;
};

export const patchTokensById = (id: string, body: TokenPatch) =>
  request<Token>(`/api/tokens/${id}`, { method: "PATCH", body });

/** A new secret, everything else kept; the old one stops at once, and the id changes with it. */
/** Another half hour for an agent access token, from when it stops or from now. */
export const postTokensByIdExtend = (id: string) =>
  request<Token>(`/api/tokens/${id}/extend`, { method: "POST" });

export const postTokensByIdRotate = (id: string) =>
  request<{ token: Token; secret: string }>(`/api/tokens/${id}/rotate`, {
    method: "POST",
  });

export const deleteTokensById = (id: string) =>
  request<void>(`/api/tokens/${id}`, { method: "DELETE" });

/** Drops the revoked rows out of the listing, and says how many went. */
export const deleteTokensRevoked = () =>
  request<{ forgotten: number }>("/api/tokens/revoked", { method: "DELETE" });
