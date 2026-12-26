export interface PassClaims { u: string; a: string; c: string; room: string; exp: number; lb: boolean }
export type Who = { verified: false } | { verified: true; name: string; expiresAt: number; claims: PassClaims };
export interface Watch { renew(token: unknown): boolean; stop(): void }
export interface Closable { send(text: string): void; close(code: number, reason?: string): void; on?(event: string, fn: () => void): void }
export const TIMEUP_CLOSE_CODE: 4003;
export function verifyPass(token: unknown, secret: string | undefined, nowSec?: number): PassClaims | null;
export function identify(pass: unknown, env?: NodeJS.ProcessEnv, nowSec?: number, opts?: { room?: string }): Who | null;
export function watchPass(ws: Closable, who: Who | null, opts?: { room?: string; secret?: string; onTimeUp?: (who: Who) => void; now?: () => number }): Watch;
