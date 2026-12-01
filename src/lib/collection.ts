interface Item {
  name: string;
  /** Link to the item's page, as the page's own cards link to it (already localised) */
  href: string;
}

/** Structured data for a page that lists other pages, in the order it shows them. */
export function collectionLd(name: string, description: string, items: Item[], url: URL, site: URL | undefined) {
  const full = (href: string) => (site ? new URL(href, site).href : href);
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name,
    description,
    url: full(url.pathname),
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: items.length,
      itemListElement: items.map((item, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: item.name,
        url: full(item.href),
      })),
    },
  };
}
