export class OntologyMapper {
  private synonyms: Record<string, string[]> = {
    fashion: ['editorial','lookbook','runway','couture','campaign'],
    beauty: ['cosmetics','makeup','skincare'],
    ecommerce: ['product page',' PDP','DTC','shopify'],
    luxury: ['luxe','premium','high-fashion','haute couture'],
  };

  expand(keywords: string[]): string[] {
    const set = new Set<string>();
    for (const kw of keywords) {
      set.add(kw);
      const base = kw.toLowerCase();
      for (const [k, vals] of Object.entries(this.synonyms)) {
        if (base.includes(k)) vals.forEach(v => set.add(v));
      }
    }
    return Array.from(set);
  }
}










