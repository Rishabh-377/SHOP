type Entry = readonly [title: string, baseMinorUnits: number, details: string, image?: string];
declare const catalog: readonly (readonly [name: string, slug: string, description: string, entries: readonly Entry[]])[];
export = catalog;
