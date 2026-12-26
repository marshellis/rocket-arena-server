import type { Watch, Who } from "./pass";
interface ClientLike { send(type: string, message?: unknown): void; leave(code?: number): void; ref: { on(event: string, fn: () => void): unknown } }
export function watchClient(client: ClientLike, who: Who | null, opts?: { room?: string; secret?: string; onTimeUp?: (who: Who) => void }): Watch;
export function limitClient(client: ClientLike, perSec?: number): void;
