import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The inner pages: Games (the Portfolio), Testing, and the legal pages. (About has about.spec.ts.) */
const PAGES = [
  {
    path: '/portfolio/',
    h1: /Games I've\s*tested/,
    must: [
      'Senior Quality Assurance Tester',
      'VR Robotics Operator, client Google DeepMind',
      'Nexus Studios',
      'Build and Distribution Technician',
      'QA Manager · Feb 2025 to Feb 2026',
      'Lead Quality Assurance Tester on one cancelled project.',
      'Apple Vision Pro',
      "Lou's Lagoon",
      'Hello Sunshine',
      'Vaewolf',
      'Guildford Castle VR',
      'Londinium: AD 215',
      'Ghostbusters: Rise of the Ghost Lord',
      'Cyberpunk 2077',
      'A Township Tale',
      'The Climb 2',
    ],
  },
  { path: '/qa-lab/', h1: /Inside my\s*QA Lab/, must: ['Smoke test', 'Responsive', 'Accessibility', 'Links', 'Performance', 'Test report', 'on every push'] },
  { path: '/privacy/', h1: /Privacy notice/, must: ['Nicolás Porras (PlayRun)', 'deleted after 24 months', 'ico.org.uk'] },
  { path: '/terms/', h1: /Terms of use/, must: ['not licensed for reuse', 'law of England and Wales', 'Credits and trademarks', 'Pixel Operator by Jayvee Enaguas (CC0)', 'Montserrat by Julieta Ulanovsky and contributors (SIL Open Font License)', 'Game names and logos are trademarks of their respective owners'] },
  { path: '/accessibility/', h1: /Accessibility/, must: ['WCAG', 'reduced motion', 'Report a problem'] },
];

async function settle(page: Page) {
  await page.evaluate(() => {
    document.querySelectorAll('[data-enter]').forEach((e) => e.classList.add('is-in'));
    return Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity && a.timeline instanceof DocumentTimeline) // (a scroll-driven join drift never finishes)
        .map((a) => a.finished.catch(() => null)),
    );
  });
}

for (const p of PAGES) {
  test.describe(p.path, () => {
    test('loads with one h1, its content and no console errors', { tag: ['@pages', '@console'] }, async ({ page }) => {
      const errors: string[] = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
      const res = await page.goto(p.path);
      expect(res?.status()).toBe(200);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toHaveText(p.h1);
      for (const text of p.must) await expect(page.getByText(text).filter({ visible: true }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test('headings are in order, images have alt text, internal links resolve', { tag: ['@a11y', '@links'] }, async ({ page, request }) => {
      await page.goto(p.path);
      const levels = await page.locator('h1, h2, h3').evaluateAll((els) => els.map((e) => Number(e.tagName[1])));
      expect(levels[0]).toBe(1);
      for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1], `heading jump: ${levels.join(',')}`).toBeLessThanOrEqual(1);
      expect(await page.locator('img:not([alt])').count()).toBe(0);
      const hrefs = await page.locator('a[href^="/"]').evaluateAll((as) => [...new Set((as as HTMLAnchorElement[]).map((a) => a.getAttribute('href')!.split('#')[0]).filter(Boolean))]);
      for (const href of hrefs) expect((await request.get(href)).status(), href).toBe(200);
    });

    test('the canonical link and the share address are the clean page address', { tag: ['@pages'] }, async ({ page }) => {
      await page.goto(p.path);
      const expected = `https://playrunqa.com${p.path}`;
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', expected);
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', expected);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /^https:\/\/playrunqa\.com\/_astro\/og-card\.[\w-]+\.png$/);
      await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute('content', /Nicolás Porras, Game QA Tester/);
    });

    test('every level header is one stacked block: label, title, lead, then the button', { tag: ['@pages'] }, async ({ page }) => {
      await page.goto(p.path);
      await settle(page);
      const heads = await page.locator('[data-level] .level__head').evaluateAll((els) =>
        els.map((el) => {
          const kids = [...el.children].filter((k) => k.getClientRects().length);
          const kinds = kids.map((k) => (k.matches('.flag') ? 'label' : k.matches('h1, h2') ? 'title' : k.matches('.button, .level__actions') ? 'button' : 'lead'));
          const tops = kids.map((k) => k.getBoundingClientRect().top);
          const lefts = kids.map((k) => Math.round(k.getBoundingClientRect().left));
          const lead = el.querySelector<HTMLElement>('.level__lead');
          const lines = lead ? Math.round(lead.getBoundingClientRect().height / parseFloat(getComputedStyle(lead).lineHeight)) : 0;
          return { kinds, stacked: tops.every((t, i) => i === 0 || t >= tops[i - 1]), aligned: Math.max(...lefts) - Math.min(...lefts) <= 4, lines };
        }),
      );
      expect(heads.length).toBeGreaterThan(0);
      for (const h of heads) {
        expect(h.kinds[0], h.kinds.join(',')).toBe('label');
        expect(h.kinds[1], h.kinds.join(',')).toBe('title');
        expect(h.stacked, 'one under the other').toBe(true);
        expect(h.aligned, 'all left-aligned').toBe(true);
        expect(h.lines, 'the lead is at most two lines').toBeLessThanOrEqual(2);
      }
    });

    test('the level label is a short line and small text that reads on its field (WCAG AA)', { tag: ['@a11y'] }, async ({ page }) => {
      await page.goto(p.path);
      const flags = await page.locator('.level .flag').evaluateAll((els) =>
        els.map((el) => {
          const level = el.closest('.level')!;
          const cs = getComputedStyle(el);
          const line = getComputedStyle(el, '::before');
          return {
            field: level.className.match(/level--(\w+)/)?.[1],
            ink: cs.color,
            box: cs.backgroundColor,
            spanBox: getComputedStyle(el.querySelector('span')!).backgroundColor,
            line: line.backgroundColor,
            lineW: parseFloat(line.width),
            size: parseFloat(cs.fontSize),
          };
        }),
      );
      const navy = 'rgb(12, 21, 42)';
      const green = 'rgb(103, 193, 140)';
      const white = 'rgb(255, 255, 255)';
      const none = 'rgba(0, 0, 0, 0)';
      expect(flags.length).toBeGreaterThan(0);
      for (const f of flags) {
        expect(f.box, 'no filled box').toBe(none);
        expect(f.spanBox, 'no filled box').toBe(none);
        expect(f.lineW, 'a short line before the text').toBeGreaterThanOrEqual(16);
        expect(f.size, 'small text').toBeLessThanOrEqual(16);
        if (f.field === 'navy' || f.field === 'field') expect(f, 'green on navy').toEqual(expect.objectContaining({ ink: green, line: green }));
        else if (f.field === 'blue') expect(f, 'white text, green line on blue').toEqual(expect.objectContaining({ ink: white, line: green }));
        else expect(f, `navy on ${f.field}`).toEqual(expect.objectContaining({ ink: navy, line: navy }));
      }
    });

    test('has no accessibility violations (axe)', { tag: ['@a11y'] }, async ({ page }) => {
      await page.goto(p.path);
      await settle(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    });

    for (const width of [375, 1440]) {
      test(`renders without sideways overflow at ${width}px`, { tag: ['@viewports'] }, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(p.path);
        await settle(page);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      });
    }
  });
}

test('the content sits in a centred column of at most 1280px with wide margins, at every width', { tag: ['@viewports'] }, async ({ page }) => {
  for (const width of [390, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/about/');
    const m = await page.locator('.level').first().evaluate((el) => {
      const cs = getComputedStyle(el);
      return { left: parseFloat(cs.paddingLeft), right: parseFloat(cs.paddingRight), content: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
    });
    expect(m.left, `${width}: margins are equal`).toBe(m.right);
    expect(m.content, `${width}: content width`).toBeLessThanOrEqual(1280);
    expect(m.left, `${width}: a wide margin`).toBeGreaterThanOrEqual(width < 768 ? 16 : 56);
  }
});

test('every card has a logo or its icon, the labels and one store button in a new tab; the old project addresses go to the portfolio', async ({ page, request }) => {
  await page.goto('/portfolio/');
  // the four posts with games, newest first, each role in LinkedIn's words with its dates
  await expect(page.locator('.group__name')).toHaveText(['Aonic', 'Historic VR', 'nDreams', 'Universally Speaking']);
  await expect(page.locator('.group__role')).toHaveText([
    'Senior Quality Assurance Tester · Jul 2026 to present',
    'QA Manager · Feb 2025 to Feb 2026',
    'QA Tester · Apr 2022 to Sep 2022',
    'Senior Quality Assurance Tester · Sep 2022 to Apr 2023',
    'Lead Quality Assurance Tester · Apr 2023 to Oct 2024',
    'Quality Assurance Tester · 2021 to 2022',
  ]);
  await expect(page.locator('.group').last().locator('.card__via')).toHaveCount(8);
  const cards = await page.locator('.card').evaluateAll((els) =>
    els.map((el) => {
      const links = el.querySelectorAll('a');
      const a = links[0] as HTMLAnchorElement | undefined;
      return {
        title: el.querySelector('.card__title')?.textContent?.trim() ?? '',
        titleIsLink: !!el.querySelector('.card__title a'),
        links: links.length,
        href: a?.getAttribute('href') ?? '',
        text: (a?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        target: a?.getAttribute('target'),
        rel: a?.getAttribute('rel') ?? '',
        logo: el.querySelectorAll('.card__logo img').length,
        icon: el.querySelectorAll('.card__logo .gameicon').length,
        wordmark: el.querySelectorAll('.card__wordmark').length,
        tags: [...el.querySelectorAll('.card__tags li')].map((t) => t.textContent?.trim()),
        did: el.querySelector('.card__did')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        order: [...el.querySelectorAll('.card__title, .card__summary, .card__makers, .card__part, .card__did, .card__tags, .card__platforms, .card__store')].map((k) => [...k.classList].find((n) => n.startsWith('card__'))),
        rule: parseFloat(getComputedStyle(el.querySelector('.card__part')!).borderTopWidth),
        didColor: getComputedStyle(el.querySelector('.card__did') ?? el).color,
        summaryColor: getComputedStyle(el.querySelector('.card__summary')!).color,
        didSize: parseFloat(getComputedStyle(el.querySelector('.card__did') ?? el).fontSize),
        summarySize: parseFloat(getComputedStyle(el.querySelector('.card__summary')!).fontSize),
        platforms: el.querySelector('.card__platforms')?.textContent?.trim() ?? '',
        when: el.querySelector('.card__when')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        stage: /stage/i.test(el.textContent ?? ''),
      };
    }),
  );
  expect(cards.length).toBe(19);
  for (const c of cards) {
    expect(c.titleIsLink, `${c.title}: the title is not a link`).toBe(false);
    expect(c.links, `${c.title}: one link per card`).toBe(1);
    expect(c.href).toMatch(/^https:\/\/(store\.steampowered\.com|www\.meta\.com|store\.playstation\.com|nba\.2k\.com)\//);
    expect(c.text).toMatch(/^View on (Steam|Meta Quest|PlayStation Store|2K) \(opens in a new tab\)$/);
    expect(c.target).toBe('_blank');
    expect(c.rel.split(' ')).toEqual(expect.arrayContaining(['noopener', 'noreferrer']));
    expect(c.logo + c.icon + c.wordmark, `${c.title}: a logo, a wordmark or an icon`).toBe(1);
    expect(c.tags.length, `${c.title}: labels`).toBeGreaterThan(0);
    expect(c.when).toMatch(/^(\d{4} Released|In development)$/);
    expect(c.stage, `${c.title}: no stage numbers`).toBe(false);
    for (const t of c.tags) expect(c.did.toLowerCase(), `${c.title}: "${t}" is a label, not repeated in what I did`).not.toContain(t!.toLowerCase());
    // two blocks: the game (title, the line on it, the makers), a thin rule, then my part (what I
    // did, its labels right under it, the platforms, the button)
    expect(c.order, `${c.title}: the game first, then my part`).toEqual(['card__title', 'card__summary', 'card__makers', 'card__part', ...(c.did ? ['card__did'] : []), 'card__tags', 'card__platforms', 'card__store']);
    expect(c.rule, `${c.title}: a thin rule between the blocks`).toBe(1);
    if (c.did) {
      expect(c.didSize, `${c.title}: what I did is the most prominent text`).toBeGreaterThan(c.summarySize);
      expect(c.didColor, `${c.title}: what I did is brighter than the line on the game`).toBe('rgb(229, 231, 234)');
      expect(c.summaryColor).not.toBe('rgb(229, 231, 234)');
    }
  }
  // unreleased titles list only the platforms with a store page
  const byTitle = Object.fromEntries(cards.map((c) => [c.title, c]));
  expect(byTitle['Londinium: AD 215'].platforms).toBe('PC VR (Steam)');
  expect(byTitle['Vaewolf'].platforms).not.toMatch(/Switch/);
  expect(byTitle['Gang of Frogs'].platforms).toBe('PC (Steam)');
  expect(byTitle['Hello Sunshine'].platforms).toBe('PC (Steam)');
  expect(byTitle['Londinium: AD 215'].logo, 'Londinium carries the Historic VR logo').toBe(1);
  expect(byTitle['Space Pirate Trainer'].tags).toEqual(['CQA', 'Functional', 'Multiplayer']);
  expect(byTitle['Ghostbusters: Rise of the Ghost Lord'].did).toContain('Supported the main QA team near milestones, on Meta Quest and PS VR2, including co-op sessions.');
  expect(byTitle['Synapse'].did).toContain('Supported the main QA team near milestones on PS VR2.');
  expect(cards.filter((c) => c.logo).length, 'official logos').toBeGreaterThanOrEqual(16);
  // the store button is an outline: green edge and text on the navy tile, pixel-notched corners,
  // at least 44px tall, smaller than the solid button; filled green with navy text on hover and
  // focus, with a ring inside the fill
  const store = page.locator('.card__store').first();
  await store.scrollIntoViewIfNeeded();
  // (the card's entrance scales it for a moment; measure once it has settled)
  await expect.poll(() => store.evaluate((el) => el.getBoundingClientRect().height), { timeout: 4000 }).toBeGreaterThanOrEqual(44);
  const outline = await store.evaluate((el) => {
    const cs = getComputedStyle(el);
    const fill = getComputedStyle(el, '::before');
    return { h: el.getBoundingClientRect().height, color: cs.color, edge: cs.backgroundColor, fill: fill.backgroundColor, clip: cs.clipPath, size: parseFloat(cs.fontSize), radius: cs.borderTopLeftRadius };
  });
  expect(outline.h).toBeGreaterThanOrEqual(44);
  expect(outline.color).toBe('rgb(103, 193, 140)');
  expect(outline.edge, 'the green edge').toBe('rgb(103, 193, 140)');
  expect(outline.fill, 'navy inside').toBe('rgb(12, 21, 42)');
  expect(outline.clip, 'notched corners').toMatch(/^polygon\(/);
  expect(outline.radius).toBe('0px');
  // (a size smaller than the solid button, measured on one made for the purpose)
  const solid = await page.evaluate(() => {
    const a = Object.assign(document.createElement('a'), { className: 'button', textContent: 'x' });
    document.querySelector('main')!.append(a);
    const size = parseFloat(getComputedStyle(a).fontSize);
    a.remove();
    return size;
  });
  expect(outline.size).toBeLessThan(solid);
  await store.hover();
  await expect.poll(() => store.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).toBe('rgb(103, 193, 140)');
  expect(await store.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(12, 21, 42)');
  await page.mouse.move(0, 0);
  await store.focus();
  await expect.poll(() => store.evaluate((el) => getComputedStyle(el, '::before').backgroundColor)).toBe('rgb(103, 193, 140)');
  // (polled: the colours ease in)
  await expect.poll(() => store.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el, '::after').opacity, getComputedStyle(el, '::after').boxShadow])).toEqual(['rgb(12, 21, 42)', '1', expect.stringContaining('rgb(12, 21, 42)')]);
  // the old pages are gone from the build and the sitemap; their addresses send visitors to the portfolio
  for (const slug of ['lous-lagoon', 'synapse', 'cyberpunk-2077', 'the-climb', 'pathfinder-abomination-vaults']) {
    const res = await request.get(`/portfolio/${slug}/`);
    expect(res.status(), slug).toBe(200);
    expect(await res.text(), slug).toMatch(/http-equiv="refresh"[^>]*url=\/portfolio"?/);
  }
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  expect(sitemap).toContain('/portfolio/<');
  expect(sitemap, 'no page per game in the map').not.toMatch(/\/portfolio\/[a-z0-9-]+/);
  expect(sitemap, 'the About page is a page again').toContain('/about/<');
});

test('the trailing-slash address is the one official form: every internal link answers 200 with no redirect, the canonical and og:url match it, the sitemap lists it, and a missing page is still the 404', { tag: ['@pages', '@links'] }, async ({ request, page }) => {
  const routes = ['/', '/portfolio/', '/qa-lab/', '/contact/', '/about/', '/privacy/', '/terms/', '/accessibility/'];
  const seen = new Set<string>();
  for (const route of routes) {
    const res = await request.get(route, { maxRedirects: 0 });
    expect(res.status(), `${route} answers 200 with no redirect`).toBe(200);
    const html = await res.text();
    expect(html, `${route} is not the 404 page`).not.toContain('Game over');
    expect(html, `${route} carries its own canonical`).toContain(`<link rel="canonical" href="https://playrunqa.com${route}">`);
    expect(html, `${route} shares the same address`).toContain(`<meta property="og:url" content="https://playrunqa.com${route}">`);
    for (const m of html.matchAll(/href="(\/[^"#?]*)"/g)) {
      const href = m[1];
      if (/\.[a-z0-9]+$/i.test(href) || seen.has(href)) continue; // files (css, fonts, icons) are not pages
      seen.add(href);
      expect(href, `${href} on ${route} carries the trailing slash`).toMatch(/\/$/);
      const linked = await request.get(href, { maxRedirects: 0 });
      expect(linked.status(), `${href} (linked from ${route}) answers 200 with no redirect`).toBe(200);
    }
  }
  expect(seen.size, 'the pages link to each other').toBeGreaterThanOrEqual(routes.length);
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const listed = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
  expect(listed.sort()).toEqual(routes.map((r) => `https://playrunqa.com${r}`).sort());
  for (const url of listed) {
    const path = new URL(url).pathname;
    expect(path, `${url} carries the trailing slash`).toMatch(/\/$/);
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), `${url} answers 200 with no redirect`).toBe(200);
  }
  // the slash-free form is never a second copy of a page: the host sends it to the slash form
  const bare = await request.get('/testing', { maxRedirects: 0 });
  expect([301, 302, 308, 404], '/testing is a redirect or nothing, never a copy').toContain(bare.status());
  const missing = await request.get('/this-page-is-not-in-the-build/');
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain('Game over');
  await page.goto('/portfolio/');
  await expect(page.locator('h1')).toHaveText(/Games I've\s*tested/);
  await expect(page.locator('header').getByRole('link', { name: 'Games' })).toHaveAttribute('aria-current', 'page');
});

test('the old services and credits addresses send visitors on', { tag: ['@pages', '@links'] }, async ({ request, page }) => {
  const services = await request.get('/services/');
  expect(services.status()).toBe(200);
  expect(await services.text()).toMatch(/http-equiv="refresh"[^>]*url=\/about\/#skills/);
  const credits = await request.get('/credits/');
  expect(credits.status()).toBe(200);
  expect(await credits.text()).toMatch(/http-equiv="refresh"[^>]*url=\/terms\/#credits/);
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  expect(sitemap).not.toContain('/credits/');
  await page.goto('/');
  await expect(page.locator('footer').getByRole('link', { name: 'Credits' })).toHaveCount(0);
  await expect(page.locator('footer').getByRole('link')).toContainText(['Home', 'About', 'Games', 'QA Lab', 'Contact']);
  await expect(page.locator('footer').getByRole('link', { name: 'Skills' })).toHaveCount(0);
  // the page is called Games everywhere a link names it; its address stays /portfolio/
  await expect(page.locator(':is(header, footer, .tabbar) a', { hasText: 'Portfolio' })).toHaveCount(0);
  await expect(page.locator('header').getByRole('link', { name: 'Games', exact: true })).toHaveAttribute('href', '/portfolio/');
  expect(await page.locator('footer').getByRole('link', { name: 'Home' }).count(), 'Home once in the footer').toBe(1);
});

// Addresses from an early version of the site that Google still asks for. Each is a file (not a
// folder) so GitHub Pages answers the .html address itself, like /skills/ in every other way.
const LEGACY = [
  ['/about.html', '/about/', 'Go to About'],
  ['/privacy.html', '/privacy/', 'Go to Privacy'],
  ['/terms.html', '/terms/', 'Go to Terms'],
  ['/portfolio.html', '/portfolio/', 'Go to Games'],
] as const;
for (const [old, to, link] of LEGACY) {
  test(`${old} is a silent redirect page to ${to}: script and meta refresh, a canonical to ${to}, never indexed, out of the sitemap`, { tag: ['@pages', '@links'] }, async ({ request, page }) => {
    expect(statSync(join('dist', old.slice(1))).isFile(), `${old} is a file in the build`).toBe(true);
    const res = await request.get(old, { maxRedirects: 0 });
    expect(res.status()).toBe(200);
    const html = await res.text();
    const esc = to.replace(/\//g, '\\/');
    expect(html).toMatch(new RegExp(`<meta http-equiv="refresh" content="0;url=${esc}">`));
    expect(html).toContain(`<link rel="canonical" href="https://playrunqa.com${to}">`);
    expect(html).toContain('<meta name="robots" content="noindex">');
    expect(html).toContain('<meta name="referrer" content="strict-origin-when-cross-origin">');
    expect(html).toMatch(new RegExp(`<script[^>]*>location\\.replace\\(['\`"]${esc}['\`"]\\);?<\\/script>`));
    expect(html).toMatch(new RegExp(`<a href="${esc}"[^>]*>${link}<\\/a>`));
    const sitemap = await (await request.get('/sitemap-0.xml')).text();
    expect(sitemap).not.toContain('.html');
    expect(sitemap).toContain(`https://playrunqa.com${to}`);
    await page.goto(old);
    await expect(page).toHaveURL(new RegExp(`${esc}$`));
    await expect(page.locator('meta[name="robots"][content="noindex"]')).toHaveCount(0);
  });
}

test('no controller or headset sprite anywhere, and nothing stands in their place', async ({ page }) => {
  for (const path of ['/', '/portfolio/', '/contact/', '/qa-lab/', '/terms/']) {
    await page.goto(path);
    await expect(page.locator('.sprite--controller, .sprite--headset'), path).toHaveCount(0);
    await expect(page.locator('.plat__photo'), path).toHaveCount(0);
  }
  await expect(page.locator('.sprite--ship')).toHaveCount(1);
});

test('the built site is a portfolio, offers no work, links to no repository and carries no stale facts', { tag: ['@brand'] }, async () => {
  const dist = join(process.cwd(), 'dist');
  const html: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.html')) html.push(full);
    }
  };
  walk(dist);
  expect(html.length).toBeGreaterThan(10);
  // The words a site that sells work would use, plus facts that went stale once: the old job
  // titles, the old Node version, the old span of VR work, the empty score, the phone number, SKU
  // counts, the NDA cards, the stage numbers, the ticker. Scripts are skipped: the form still
  // posts the message in the field the Apps Script calls 'brief', which no visitor sees.
  const offers = /quote|brief|start a project|Node 22|Three years of VR|0\/0|7830 303383|SKU|30\+|every one of them|redacted|under NDA|QA Technician|Senior Game Quality Tester|Stage \d|marquee|I break games/i;
  const titles = [
    'Senior Quality Assurance Tester',
    'VR Robotics Operator, client Google DeepMind',
    'Founder &amp; Lead QA',
    'Build and Distribution Technician',
    'QA Manager',
    'Lead Quality Assurance Tester',
  ];
  let portfolio = '';
  for (const file of html) {
    const text = readFileSync(file, 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
    const hit = text.match(offers);
    expect(hit, `${file}: ${hit?.[0]}`).toBeNull();
    expect(text, `${file} links to a repository`).not.toMatch(/href="https?:\/\/github\.com/);
    if (file.replace(/\\/g, '/').endsWith('/portfolio/index.html')) portfolio = text;
  }
  for (const t of titles) expect(portfolio, t).toContain(t);
});

test('every h1 reads with its words apart in the HTML, as it does on screen (the two-line titles included)', { tag: ['@pages'] }, async ({ page }) => {
  for (const path of ['/', '/portfolio/', '/qa-lab/', '/contact/', '/privacy/', '/terms/', '/accessibility/', '/this-page-is-not-in-the-build/']) {
    await page.goto(path);
    const h1 = await page.locator('h1').evaluate((el) => ({ text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(), seen: (el as HTMLElement).innerText.replace(/\s+/g, ' ').trim() }));
    expect(h1.text, `${path}: the h1 in the HTML`).toBe(h1.seen);
  }
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Nicolás Porras');
});

test('every page has its own title and description, the same in the og and Twitter tags, and no "test experts" suffix', { tag: ['@pages'] }, async ({ page }) => {
  const expected: Record<string, [string, string]> = {
    '/': ['Nicolás Porras, Game QA Tester in London | PlayRun', 'Game QA portfolio of Nicolás Porras in London: testing console, PC and VR games since 2021, from compliance (CQA) to release, including two QA lead roles.'],
    '/about/': ['About Nicolás Porras, game QA tester in London: skills, platforms and story', 'Nicolás Porras is a game QA tester in London: the five areas he tests, the platforms, headsets and tools he tests with, his story, and quick facts and answers.'],
    '/portfolio/': ["Games I've tested, QA portfolio | Nicolás Porras", "The 19 games Nicolás Porras has tested since 2021, from Cyberpunk 2077 and NBA 2K21 to VR titles at nDreams and Historic VR, with his part in each."],
    '/qa-lab/': ['Inside my QA Lab: how Nicolás Porras tests, live on this site', 'How I test, shown on this site: live checks on your device, a test plan for Bug Sweep and two real bug reports from building it.'],
    '/contact/': ['Contact | Nicolás Porras, game QA tester', 'Get in touch with Nicolás Porras, a game QA tester in London, about networking, opportunities, a game QA question or just to say hello.'],
    '/privacy/': ['Privacy notice | Nicolás Porras', ''],
    '/terms/': ['Terms of use | Nicolás Porras', ''],
    '/accessibility/': ['Accessibility | Nicolás Porras', ''],
    '/this-page-is-not-in-the-build/': ['Game over | Nicolás Porras', ''],
  };
  for (const [path, [title, description]] of Object.entries(expected)) {
    await page.goto(path);
    await expect(page).toHaveTitle(title);
    const meta = await page.evaluate(() => {
      const c = (sel: string) => document.querySelector(sel)?.getAttribute('content') ?? '';
      return { description: c('meta[name="description"]'), ogTitle: c('meta[property="og:title"]'), ogDescription: c('meta[property="og:description"]'), twTitle: c('meta[name="twitter:title"]'), twDescription: c('meta[name="twitter:description"]') };
    });
    if (description) expect(meta.description, path).toBe(description);
    expect(meta.description.length, `${path}: a description`).toBeGreaterThan(40);
    expect(meta.ogTitle).toBe(title);
    expect(meta.twTitle).toBe(title);
    expect(meta.ogDescription).toBe(meta.description);
    expect(meta.twDescription).toBe(meta.description);
    for (const text of [title, meta.description, meta.ogTitle, meta.twTitle]) expect(text, `${path}: no old suffix`).not.toMatch(/test experts/i);
  }
  // the counts in the descriptions come from the data
  await page.goto('/portfolio/');
  const cards = await page.locator('.card').count();
  expect(expected['/portfolio/'][1]).toContain(`The ${cards} games`);
});

test("About's Kit lists the VR headsets the games were tested on beside the consoles and stores, and Home links from the logo ticker to every game", { tag: ['@pages'] }, async ({ page }) => {
  await page.goto('/about/');
  await expect(page.locator('.kit button[data-chip] > span')).toHaveText(['Nintendo Switch', 'Nintendo Switch 2', 'Xbox', 'PS5', 'Handhelds', 'Steam', 'Epic Games Store', 'GOG', 'Meta Quest 2, 3 and Pro', 'PC VR', 'PS VR', 'PS VR2']);
  await page.goto('/');
  const more = page.locator('.wall').getByRole('link', { name: "See every game I've tested" });
  await expect(more).toHaveAttribute('href', '/portfolio/');
  // the logos themselves stay pictures, not links
  await expect(page.locator('.ticker a')).toHaveCount(0);
});

test('no line explains the page to itself: the helper lines that read like a template are gone', { tag: ['@pages'] }, async () => {
  const gone = [
    'Counted from the portfolio',
    'Every card has one button',
    'The skills behind the titles',
    'The titles these skills shipped',
    'The tools, the way I work',
    'One run, from the build landing',
    'Each step runs as you reach it',
    'The computer steps are folded',
    'What F12 would show',
    'the suite that deployed this page',
    'This is the shape of a report',
    'Nothing else, and no account',
  ];
  for (const page of ['index.html', 'about/index.html', 'portfolio/index.html', 'testing/index.html', 'contact/index.html']) {
    const html = readFileSync(join(process.cwd(), 'dist', page), 'utf8');
    for (const line of gone) expect(html, `${page}: ${line}`).not.toContain(line);
  }
});

test('the footer sits flush with the foot of the screen at the end of every page, short or long, with no gap below it', { tag: ['@viewports'] }, async ({ page }) => {
  test.setTimeout(120_000);
  const paths = ['/', '/about/', '/portfolio/', '/qa-lab/', '/contact/', '/privacy/', '/terms/', '/accessibility/', '/this-page-is-not-in-the-build/'];
  // (1440x4000: a window taller than the short pages, so the footer has to grow to the bottom)
  for (const [width, height] of [[1920, 1080], [1440, 900], [1440, 4000], [1024, 768], [768, 1024], [375, 812], [300, 640]] as const) {
    await page.setViewportSize({ width, height });
    for (const path of paths) {
      await page.goto(path);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await page.waitForTimeout(100);
      const at = await page.evaluate(() => {
        const foot = document.querySelector('footer')!.getBoundingClientRect().bottom;
        const bar = document.querySelector('.tabbar');
        const barTop = bar && bar.getClientRects().length ? bar.getBoundingClientRect().top : innerHeight;
        return { foot: Math.round(foot), edge: Math.round(barTop) };
      });
      // the footer's foot is the screen's foot (or the bottom bar's top edge, the page's own room
      // under the fixed bar being all that follows it)
      expect(Math.abs(at.foot - at.edge), `${path} at ${width}x${height}: footer ${at.foot}, screen foot ${at.edge}`).toBeLessThanOrEqual(1);
    }
  }
});

// One check count on the whole site, on the Testing page only, from src/data/suite.ts
// (`suite.checks`): no other page in the sitemap, nor llms.txt, shows a number of checks. In a
// local or test build there is no run, so it is every check in Playwright's own list.
test('the check count shows on the QA Lab only, the number from the suite data', { tag: ['@pages'] }, async ({ page, request }) => {
  const { execFileSync } = await import('node:child_process');
  const { createRequire } = await import('node:module');
  const pathMod = await import('node:path');
  const require = createRequire(import.meta.url);
  const cli = pathMod.join(pathMod.dirname(require.resolve('@playwright/test/package.json')), 'cli.js');
  const list = JSON.parse(execFileSync(process.execPath, [cli, 'test', '--list', '--reporter=json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: '', PLAYWRIGHT_JSON_OUTPUT_FILE: '' } }));
  let total = 0;
  const walk = (s: { specs?: { tests: unknown[] }[]; suites?: unknown[] }) => {
    for (const sp of s.specs ?? []) total += sp.tests.length;
    for (const c of (s.suites ?? []) as (typeof s)[]) walk(c);
  };
  for (const s of list.suites) walk(s);

  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const paths = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+(\/[^<]*)<\/loc>/g)].map((m) => m[1]);
  expect(paths.length).toBeGreaterThan(5);
  const seen: string[] = [];
  for (const p of paths) {
    await page.goto(p);
    const text = await page.locator('body').innerText();
    // (the suite's count: "N checks passed" or "N checks run"; the test plan's own tally of the
    // Bug Sweep checks is another number, from the same data)
    for (const m of text.matchAll(/(\d[\d,]*)\s+checks\s+(?:passed|run)\b/g)) seen.push(`${p}: ${m[1]}`);
  }
  for (const m of (await (await request.get('/llms.txt')).text()).matchAll(/(\d[\d,]*)\s+checks\s+(?:passed|run)\b/g)) seen.push(`/llms.txt: ${m[1]}`);
  expect(seen.filter((s) => !s.startsWith('/qa-lab/: ')), 'no other page shows a count').toEqual([]);
  expect(seen.length, 'the QA Lab shows the count once').toBe(1);
  for (const s of seen) expect(s.split(': ')[1].replace(/,/g, ''), s).toBe(String(total));
});

test('no page claims the whole suite runs in three browsers: Firefox and WebKit run targeted checks only', { tag: ['@pages'] }, async ({ request }) => {
  const sitemap = await (await request.get('/sitemap-0.xml')).text();
  const paths = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => new URL(m[1]).pathname);
  for (const p of [...paths, '/llms.txt']) {
    const text = (await (await request.get(p)).text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text, p).not.toMatch(/(?:Run|runs?) in Chromium, Firefox and WebKit/);
    for (const m of text.matchAll(/The full suite runs in [^.]+\./g)) expect(m[0], p).toMatch(/^The full suite runs in Chromium on every push, with targeted checks in Firefox and WebKit/);
  }
});

test('Terms and Accessibility name the games control as it appears on the site, and describe the ship', { tag: ['@pages'] }, async ({ page }) => {
  for (const p of ['/terms/', '/accessibility/']) {
    await page.goto(p);
    const text = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    expect(text, p).toContain('with the Games button on the scoreboard');
    expect(text, p).toContain('The ship that moves down the track at the left edge as you scroll (on desktops only)');
    expect(text, p).not.toMatch(/\brunner\b|HUD button|HUD bar/i);
  }
  // the button carries that name
  await page.goto('/terms/');
  await expect(page.locator('#dock [data-hud-toggle]')).toHaveText(/^Games (on|off)$/);
});

// The light levels carry the navy levels' faint grid, in navy. Every bit of text on them keeps AA
// against the darkest of the field: a grid line.
for (const path of ['/', '/qa-lab/']) {
  test(`${path}: the light level shows the faint grid, and its text keeps AA over the grid lines`, { tag: ['@pages', '@a11y'] }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const level = page.locator('.level--light').first();
    expect(await level.evaluate((el) => getComputedStyle(el).backgroundImage)).toMatch(/linear-gradient/);
    const worst = await level.evaluate((lv) => {
      const rgba = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]: number[]) => {
        const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const ratio = (a: number[], b: number[]) => {
        const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
      };
      // the field, and the field under a grid line (the line's colour over it at its alpha)
      const field = rgba(getComputedStyle(lv).backgroundColor);
      const line = rgba(getComputedStyle(lv).backgroundImage.match(/rgba?\([^)]+\)/)![0]);
      const a = line[3] ?? 1;
      const under = field.slice(0, 3).map((v, i) => v * (1 - a) + line[i] * a);
      let min = Infinity;
      let who = '';
      const walker = document.createTreeWalker(lv, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const el = n.parentElement!;
        if (!n.textContent!.trim() || !el.getClientRects().length || el.closest('[aria-hidden="true"], .bug, .bug__anchor, .visually-hidden, .join')) continue;
        // (text on its own fill, a button or a chip, is checked against that fill elsewhere)
        let own = false;
        for (let e: HTMLElement | null = el; e && e !== lv; e = e.parentElement) if (rgba(getComputedStyle(e).backgroundColor)[3] !== 0 && getComputedStyle(e).backgroundColor !== 'rgba(0, 0, 0, 0)') own = true;
        if (own) continue;
        const r = ratio(rgba(getComputedStyle(el).color), under);
        if (r < min) [min, who] = [r, n.textContent!.trim().slice(0, 40)];
      }
      return { min, who };
    });
    expect(worst.min, `the lowest: "${worst.who}"`).toBeGreaterThanOrEqual(4.5);
  });
}

// A title taken off the site is gone from everything that is built: no page, llms.txt, sitemap,
// structured data or image names it. Only its old address stays, as a redirect to the Games page.
test('a removed title appears nowhere in the build: only its old address stays, as a redirect', { tag: ['@pages'] }, async ({ request }) => {
  const slug = 'pathfinder-abomination-vaults';
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk('dist');
  expect(files.length).toBeGreaterThan(20);
  const kept = [join('dist', 'portfolio', slug, 'index.html'), join('dist', 'portfolio', `${slug}.html`)];
  for (const k of kept) expect(files, k).toContain(k);
  for (const f of files) {
    if (!kept.includes(f)) expect(f, 'no file carries its name').not.toMatch(/pathfinder|abomination/i);
    if (!kept.includes(f) && /\.(html|txt|xml|json|js|css|svg)$/.test(f)) expect(readFileSync(f, 'utf8'), f).not.toMatch(/pathfinder|abomination/i);
  }
  for (const address of [`/portfolio/${slug}/`, `/portfolio/${slug}.html`]) {
    const res = await request.get(address, { maxRedirects: 0 });
    expect(res.status(), address).toBe(200);
    const html = await res.text();
    expect(html, address).toMatch(/http-equiv="refresh"[^>]*url=\/portfolio\/?"?/);
    expect(html, address).toMatch(/<meta name="robots" content="noindex/);
  }
  expect(await (await request.get('/sitemap-0.xml')).text()).not.toContain(slug);
});
