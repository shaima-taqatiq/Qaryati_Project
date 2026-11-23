type DocumentationContract = {
  openapi: string;
  info: { version: string };
  tags?: { name: string; description?: string }[];
  paths: Record<string, Record<string, unknown>>;
};

const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        character
      ]!,
  );

export function withDocumentationShell(
  html: string,
  contract: DocumentationContract,
): string {
  const mount = '<div id="swagger-ui"></div>';
  if (html.split(mount).length !== 2) {
    throw new Error('Swagger HTML must contain exactly one UI mount point');
  }
  const methods = new Set([
    'get',
    'post',
    'put',
    'patch',
    'delete',
    'head',
    'options',
    'trace',
  ]);
  const operationCount = Object.values(contract.paths).reduce(
    (count, path) =>
      count + Object.keys(path).filter((method) => methods.has(method)).length,
    0,
  );
  const navigation = (contract.tags ?? [])
    .map(
      (tag, index) => `
    <a class="q-nav-link" href="#/${encodeURIComponent(tag.name)}">
      <span class="q-nav-number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
      <span>${escapeHtml(tag.name)}</span><span class="q-nav-arrow" aria-hidden="true">↗</span>
    </a>`,
    )
    .join('');
  const shell = `
    <a class="q-skip" href="#api-reference">Skip to API reference</a>
    <div class="q-portal">
      <aside class="q-sidebar" aria-label="Documentation navigation">
        <div class="q-brand" aria-label="Qaryati — Palestinian Villages Knowledge Platform"><span class="q-brand-mark" aria-hidden="true">Q</span><div><strong>Qaryati</strong><span>Palestinian Villages Knowledge Platform</span></div></div>
        <p class="q-sidebar-intro">A shared record of place,<br>heritage and identity.</p>
        <div class="q-nav-label">API REFERENCE</div>
        <nav aria-label="API sections">${navigation}</nav>
        <a class="q-contract-link" href="/api/docs/openapi.json">OpenAPI specification <span aria-hidden="true">↓</span></a>
        <div class="q-sidebar-bottom"><span class="q-small-label">BUILT FOR DEVELOPERS</span><p>One contract. Clear permissions.<br>Predictable responses.</p><small>Powered by Swagger UI</small></div>
      </aside>
      <div class="q-content">
        <header class="q-header"><div class="q-breadcrumb">Developer documentation <span aria-hidden="true">/</span> <strong>API reference</strong></div><span class="q-version">v${escapeHtml(contract.info.version)}</span></header>
        <main id="api-reference" class="q-main" tabindex="-1">
          <section class="q-introduction" aria-label="Documentation overview"><div><span class="q-eyebrow">EXPLORE · AUTHENTICATE · BUILD</span><h1>Qaryati <span>API Documentation</span></h1><p>Palestinian knowledge. A clear, connected API.</p></div><div class="q-contract-summary"><span><strong>${operationCount}</strong> documented operations</span><span>OpenAPI ${escapeHtml(contract.openapi)}</span></div></section>
          ${mount}
          <footer class="q-footer">Qaryati · Palestinian Villages Knowledge Platform<span>Local documentation · JWT Bearer authentication</span></footer>
        </main>
      </div>
    </div>`;
  return html.replace(mount, () => shell);
}
