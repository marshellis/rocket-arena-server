export const KIT: string;
export const TOO_FAST_CLOSE_CODE: 4008;
export function kitVersion(dir?: string): string;
export function limitSockets(wss: { clients: { size: number }; shouldHandle(req: never): unknown }, max?: number): void;
export function health(players: number, more?: Record<string, unknown>): Record<string, unknown>;
