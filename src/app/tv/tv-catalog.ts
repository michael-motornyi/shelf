type SourceCheck =
  | { status: "loading" }
  | { status: "available" | "not_found" }
  | { status: "unavailable"; message: string };

export type CatalogInfo = {
  genreStatus: "loading" | "ready" | "unavailable";
  genres: string[];
  netflix: SourceCheck;
  filmix: SourceCheck;
  uaflix: SourceCheck;
  megogo: SourceCheck;
};

export type CatalogState = Record<string, CatalogInfo>;

export function emptyCatalogInfo(): CatalogInfo {
  return {
    genreStatus: "loading",
    genres: [],
    netflix: { status: "loading" },
    filmix: { status: "loading" },
    uaflix: { status: "loading" },
    megogo: { status: "loading" },
  };
}

export function ensureCatalogEntry(catalog: CatalogState, id: string) {
  return catalog[id] ? catalog : { ...catalog, [id]: emptyCatalogInfo() };
}
