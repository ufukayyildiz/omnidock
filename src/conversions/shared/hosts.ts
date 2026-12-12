// The conversion API is served by the same Worker and origin as the workspace.
export function eventsOrigin(origin: string) { return new URL(origin).origin; }
