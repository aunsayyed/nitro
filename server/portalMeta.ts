export function applyHaulVinMeta(html: string): string {
  html = html.replace(
    /(<meta\s+property="og:title"\s+content=")[^"]*(")/,
    '$1Haul.VIN - Dealer Shipping Portal$2'
  );
  html = html.replace(
    /(<meta\s+property="og:description"\s+content=")[^"]*(")/,
    '$1Ship vehicles across Canada with real-time tracking, competitive carrier bids, and full order management. Built for dealerships.$2'
  );
  html = html.replace(
    /(<meta\s+property="og:image"\s+content=")[^"]*(")/,
    '$1/haulvin-logo.png$2'
  );
  html = html.replace(
    /(<meta\s+name="twitter:title"\s+content=")[^"]*(")/,
    '$1Haul.VIN - Dealer Shipping Portal$2'
  );
  html = html.replace(
    /(<meta\s+name="twitter:description"\s+content=")[^"]*(")/,
    '$1Ship vehicles across Canada with real-time tracking, competitive carrier bids, and full order management. Built for dealerships.$2'
  );
  html = html.replace(
    /(<meta\s+name="twitter:image"\s+content=")[^"]*(")/,
    '$1/haulvin-logo.png$2'
  );
  html = html.replace(
    /(<link\s+rel="icon"\s+type="image\/png"\s+href=")[^"]*(")/,
    '$1/haulvin-favicon.png$2'
  );
  return html;
}
