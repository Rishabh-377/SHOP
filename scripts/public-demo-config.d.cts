export function isPublicDemoAsset(path: string): boolean;
export function publicDemoRequested(env?: Record<string, string | undefined>): boolean;
export function validatePublicDemo(env?: Record<string, string | undefined>): { origin: string; postgres: boolean; local: boolean };
export function publicDemoPathAllowed(path: string, method: string, action?: boolean): boolean;
export function bundledPublicDemo(env?: Record<string, string | undefined>): boolean;
export function postgresDemoVerification(env?: Record<string, string | undefined>): boolean;
export function publicDemoBuildPrefix(env?: Record<string, string | undefined>): string;
