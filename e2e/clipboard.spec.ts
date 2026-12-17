import { expect, test, type BrowserContext } from '@playwright/test';

test('phone sends, desktop receives and copies, then clears', async ({ browser }) => {
  test.setTimeout(60000);
  const uid = '626ff7da-b39b-4c84-87ba-ba3e169bedab';
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'test@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const enc = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const token = enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc({ sub: uid, role: 'authenticated', exp: Math.floor(Date.now()/1000)+3600 }) + '.test';
  let saved: { content: string; updated_at: string } | null = null;
  let failNext = false;
  const history: { id: string; content: string; created_at: string; is_favorite: boolean }[] = [];
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read','clipboard-write'] });
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  async function mock(context: BrowserContext) {
    await context.route('https://clipbridge-test.supabase.co/**', async route => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'content-type': 'application/json' };
      const respond = (json: unknown, status = 200) => route.fulfill({ status, headers, body: JSON.stringify(json) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (path === '/auth/v1/token') return respond({ access_token: token, refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer', user });
      if (path === '/auth/v1/user') return respond(user);
      if (path === '/rest/v1/clipboards') {
        if (req.method() === 'POST') {
          if (failNext) { failNext = false; return respond({message: 'mock failure'}, 500); }
          const content = req.postDataJSON().content;
          if (content && content !== saved?.content) history.unshift({ id: String(history.length + 1), content, created_at: new Date().toISOString(), is_favorite: false });
          saved = { content, updated_at: new Date().toISOString() };
          return respond(saved, 201);
        }
        return respond(saved ? [saved] : []);
      }
      if (path === '/rest/v1/clipboard_history') {
        const params = new URL(req.url()).searchParams;
        let rows = history;
        if (params.get('id')) rows = rows.filter(r => 'eq.' + r.id === params.get('id'));
        if (req.method() === 'PATCH') { rows.forEach(r => { r.is_favorite = req.postDataJSON().is_favorite; }); return respond(rows[0]); }
        if (req.method() === 'DELETE') { const row = rows[0]; history.splice(history.findIndex(r => r.id === row.id), 1); return respond({ id: row.id }); }
        if (params.get('is_favorite') === 'eq.true') rows = rows.filter(r => r.is_favorite);
        if (params.get('content')) rows = rows.filter(r => r.content.toLowerCase().includes(params.get('content')!.slice(7, -1).replace(/\\([\\%_])/g, '$1').toLowerCase()));
        const offset = Number(params.get('offset') ?? '0');
        const limit = Number(params.get('limit') ?? '11');
        return respond(rows.slice(offset, offset + limit));
      }
      if (path === '/auth/v1/logout') return route.fulfill({ status: 204, headers });
      return respond({}, 404);
    });
  }
  await mock(desktop); await mock(mobile);
  const pc = await desktop.newPage();
  const phone = await mobile.newPage();
  for (const page of [pc, phone]) {
    await page.goto('/');
    await page.getByLabel('Email').fill('test@example.com');
    await page.getByLabel('Password').fill('test-password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: 'Your shared clipboard.' })).toBeVisible();
  }
  const prompt = '  START\n' + 'Fotorealistisches Bild – سلام دنیا 👋\n'.repeat(1500) + 'END_MARKER_12345  ';
  await phone.getByLabel('Text to send').fill(prompt);
  failNext = true;
  await phone.getByRole('button', { name: 'Send text' }).click();
  await expect(phone.getByRole('alert')).toContainText('Could not save');
  await expect(phone.getByLabel('Text to send')).toHaveValue(prompt);
  await phone.getByRole('button', { name: 'Send text' }).click();
  await expect(phone.getByLabel('Received text')).toHaveValue(prompt);
  await expect(phone.getByLabel('Text to send')).toHaveValue('');
  await expect(pc.getByLabel('Received text')).toHaveValue(prompt, { timeout: 12000 });
  await pc.getByRole('button', { name: 'Copy all text' }).click();
  await expect(pc.getByText(/Copied all .* characters\./)).toBeVisible();
  expect(await pc.evaluate(() => navigator.clipboard.readText())).toBe(prompt);
  // A denied Clipboard API must select/copy the complete text, not its visible portion.
  await pc.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('blocked')) });
    Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
  });
  await pc.getByRole('button', { name: 'Copy all text' }).click();
  await expect(pc.getByText(/All .* characters selected\./)).toBeVisible();
  expect(await pc.locator('#received').evaluate((el: HTMLTextAreaElement) => [el.selectionStart,el.selectionEnd])).toEqual([0,prompt.length]);
  // Reject over-limit input visibly without silently discarding part of the paste.
  const oversized = 'a'.repeat(100_001);
  await phone.getByLabel('Text to send').fill(oversized);
  await expect(phone.getByLabel('Text to send')).toHaveValue(oversized);
  await expect(phone.getByText(/over 100,000 limit/)).toBeVisible();
  await expect(phone.getByRole('button',{name:'Send text'})).toBeDisabled();
  await phone.getByRole('button',{name:'Reset'}).click();
  await pc.getByRole('button', { name: 'Clear' }).click();
  await expect(pc.getByLabel('Received text')).toHaveValue('');
  await expect(phone.getByLabel('Received text')).toHaveValue('', { timeout: 12000 });
  await expect(phone.getByRole('button', { name: 'Copy all text' })).toBeDisabled();
  await expect(phone.locator('body')).toHaveJSProperty('scrollWidth', 390);
  await phone.getByLabel('Text to send').fill('Short second prompt');
  await phone.getByRole('button', {name:'Send text'}).click();
  await expect(phone.getByLabel('Received text')).toHaveValue('Short second prompt');
  if (process.env.CAPTURE_MOCKUPS) await pc.screenshot({path:'/tmp/clipbridge-v2-clipboard-desktop.png',fullPage:true});
  if (process.env.CAPTURE_MOCKUPS) await phone.screenshot({path:'/tmp/clipbridge-v2-clipboard-mobile.png',fullPage:true});
  await pc.getByRole('button', {name:'History',exact:true}).click();
  await expect(pc.getByLabel('History text')).toHaveCount(2);
  if (process.env.CAPTURE_MOCKUPS) await pc.screenshot({path:'/tmp/clipbridge-v2-history-desktop.png',fullPage:true});
  // Textarea value is authoritative; locate exact card via search instead of preview text.
  await pc.getByLabel('Search history').fill('END_MARKER_12345');
  await expect(pc.getByLabel('History text')).toHaveCount(1);
  await expect(pc.getByLabel('History text')).toHaveValue(prompt);
  await pc.getByRole('button', {name:'Add to favorites'}).click();
  await expect(pc.getByRole('button', {name:'Remove from favorites'})).toBeVisible();
  await pc.getByLabel('Search history').clear();
  await pc.getByRole('button', {name:'Favorites',exact:true}).click();
  await expect(pc.getByLabel('History text')).toHaveCount(1);
  await expect(pc.getByLabel('History text')).toHaveValue(prompt);
  await pc.getByRole('button', {name:'Copy text',exact:true}).click();
  await expect(pc.getByText(/All .* characters selected\./)).toBeVisible();
  expect(await pc.getByLabel('History text').evaluate((el: HTMLTextAreaElement) => [el.selectionStart,el.selectionEnd])).toEqual([0,prompt.length]);
  await pc.getByRole('button', {name:'Use as draft'}).click();
  await expect(pc.getByLabel('Text to send')).toHaveValue(prompt);
  await phone.getByRole('button', {name:'History',exact:true}).click();
  await phone.getByRole('button', {name:'Favorites',exact:true}).click();
  await expect(phone.getByLabel('History text')).toHaveValue(prompt);
  if (process.env.CAPTURE_MOCKUPS) await phone.screenshot({path:'/tmp/clipbridge-v2-history-mobile.png',fullPage:true});
  await expect(phone.locator('body')).toHaveJSProperty('scrollWidth',390);
  await phone.getByRole('button', {name:'Expand',exact:true}).click();
  await expect(phone.getByRole('button', {name:'Collapse',exact:true})).toBeVisible();
  phone.once('dialog', d => d.accept());
  await phone.getByRole('button', {name:'Delete history item'}).click();
  await expect(phone.getByRole('heading', {name:'No favorites yet'})).toBeVisible();
  await phone.getByRole('button', {name:'All texts',exact:true}).click();
  await expect(phone.getByLabel('History text')).toHaveValue('Short second prompt');
  await pc.getByRole('button', {name:'Sign out'}).click();
  await expect(pc.getByRole('heading', {name:'Sign in'})).toBeVisible();
  await desktop.close(); await mobile.close();
});
