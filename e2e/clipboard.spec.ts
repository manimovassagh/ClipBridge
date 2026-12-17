import { readFile } from 'node:fs/promises';
import { expect, test, type BrowserContext } from '@playwright/test';

test('phone sends, desktop receives and copies, then clears', async ({ browser }) => {
  test.setTimeout(90000);
  const uid = '626ff7da-b39b-4c84-87ba-ba3e169bedab';
  const user = { id: uid, aud: 'authenticated', role: 'authenticated', email: 'test@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const enc = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const token = enc({ alg: 'HS256', typ: 'JWT' }) + '.' + enc({ sub: uid, role: 'authenticated', exp: Math.floor(Date.now()/1000)+3600 }) + '.test';
  let saved: { content: string; updated_at: string } | null = null;
  let failNext = false;
  const history: { id: string; content: string; created_at: string; is_favorite: boolean; kind?:string; files?:any[]; expires_at?:string }[] = [];
  const batches: any[]=[];
  const storage=new Map<string,Buffer>();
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
      if(path === '/rest/v1/file_batches'){
        const params=new URL(req.url()).searchParams;
        if(req.method()==='POST'){batches.unshift({...req.postDataJSON(),status:'pending'});return respond(null,201);}
        const rows=params.get('id')?batches.filter(r=>'eq.'+r.id===params.get('id')):batches.filter(r=>r.status==='ready');
        if(req.method()==='PATCH'){const row=rows[0];row.status='ready';row.sent_at=new Date().toISOString();row.expires_at=new Date(Date.now()+48*3600000).toISOString();history.unshift({id:row.id,content:row.caption,created_at:row.sent_at,is_favorite:false,kind:'files',files:row.files,expires_at:row.expires_at});return respond(row);}
        if(req.method()==='DELETE'){const row=rows[0];batches.splice(batches.indexOf(row),1);history.splice(history.findIndex(r=>r.id===row.id),1);return respond({id:row.id});}
        return respond(rows.slice(0,1));
      }
      if(path.startsWith('/storage/v1/object/')){
        const name=path.split('/clipbridge-files/')[1];
        if(req.method()==='POST'){const form=await new Response(req.postDataBuffer()!,{headers:{'content-type':req.headers()['content-type']}}).formData();const file=Array.from(form.values()).find(v=>v instanceof Blob) as Blob;storage.set(name,Buffer.from(await file.arrayBuffer()));return respond({Key:name},200);}
        if(req.method()==='GET'){const body=storage.get(name);if(!body)return respond({},404);return route.fulfill({status:200,headers:{...headers,'content-type':'image/png'},body});}
      }
      if (path === '/rest/v1/clipboard_history' || path === '/rest/v1/clipbridge_history') {
        const params = new URL(req.url()).searchParams;
        let rows = history;
        if (params.get('id')) rows = rows.filter(r => 'eq.' + r.id === params.get('id'));
        if (req.method() === 'PATCH') { rows.forEach(r => { r.is_favorite = req.postDataJSON().is_favorite; }); return respond(rows[0]); }
        if (req.method() === 'DELETE') { const row = rows[0]; history.splice(history.findIndex(r => r.id === row.id), 1); return respond({ id: row.id }); }
        if (params.get('is_favorite') === 'eq.true') rows = rows.filter(r => r.is_favorite);
        if (params.get('search_text')) rows = rows.filter(r => r.content.toLowerCase().includes(params.get('search_text')!.slice(7, -1).replace(/\\([\\%_])/g, '$1').toLowerCase()));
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
    await expect(page.getByRole('heading', { name: 'Send text', exact:true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'History', exact:true })).toBeVisible();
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
  await expect(pc.getByLabel('Received text')).toHaveValue('Short second prompt',{timeout:12000});
  await expect(pc.locator('.history-row')).toHaveCount(2,{timeout:12000});
  // The sidebar and both editors are visible without switching tabs.
  await expect(pc.getByRole('heading',{name:'History',exact:true})).toBeVisible();
  await expect(pc.getByRole('heading',{name:'Send text',exact:true})).toBeVisible();
  await expect(pc.getByRole('heading',{name:'Received text',exact:true})).toBeVisible();
  // Theme and sidebar size/collapse work and persist in the local browser.
  const oldTheme = await pc.locator('html').getAttribute('data-theme');
  await pc.getByRole('button',{name:oldTheme==='dark'?'Switch to light theme':'Switch to dark theme'}).click();
  await expect(pc.locator('html')).toHaveAttribute('data-theme',oldTheme==='dark'?'light':'dark');
  const oldWidth = Number(await pc.getByRole('separator').getAttribute('aria-valuenow'));
  await pc.getByRole('separator').focus();
  await pc.keyboard.press('ArrowRight');
  await expect(pc.getByRole('separator')).toHaveAttribute('aria-valuenow',String(oldWidth+16));
  await pc.getByRole('button',{name:'Collapse history'}).click();
  await expect(pc.getByRole('heading',{name:'History',exact:true})).toBeHidden();
  await pc.getByRole('button',{name:'Expand history'}).click();
  await expect(pc.getByRole('heading',{name:'History',exact:true})).toBeVisible();
  await pc.keyboard.press('Control+k');
  await expect(pc.getByLabel('Search history')).toBeFocused();
  // Direct history copy falls back to the full visible preview when permission is denied.
  await pc.getByLabel('Search history').fill('END_MARKER_12345');
  await expect(pc.locator('.history-row')).toHaveCount(1);
  await pc.getByRole('button',{name:'Copy saved text'}).click();
  await expect(pc.getByText(/All .* characters selected\./)).toBeVisible();
  await expect(pc.getByLabel('Received text')).toHaveValue(prompt);
  expect(await pc.getByLabel('Received text').evaluate((el: HTMLTextAreaElement) => [el.selectionStart,el.selectionEnd])).toEqual([0,prompt.length]);
  await expect(pc.getByRole('heading',{name:'History preview'})).toBeVisible();
  await pc.getByRole('button',{name:'Add to favorites'}).click();
  await expect(pc.getByRole('button',{name:'Remove from favorites'})).toBeVisible();
  await pc.getByLabel('Search history').clear();
  await pc.getByRole('button',{name:'Favorites',exact:true}).click();
  await expect(pc.locator('.history-row')).toHaveCount(1);
  await pc.getByRole('button',{name:'Use as draft'}).click();
  await expect(pc.getByLabel('Text to send')).toHaveValue(prompt);
  await pc.getByRole('button',{name:'Back to latest'}).click();
  await expect(pc.getByLabel('Received text')).toHaveValue('Short second prompt');
  // A normal one-click history copy must not replace the live received panel.
  await pc.evaluate(() => { delete (navigator.clipboard as unknown as Record<string,unknown>).writeText; });
  await pc.getByRole('button',{name:'Copy saved text'}).click();
  await expect(pc.getByText(/Copied all .* characters\./)).toBeVisible();
  expect(await pc.evaluate(() => navigator.clipboard.readText())).toBe(prompt);
  await expect(pc.getByLabel('Received text')).toHaveValue('Short second prompt');
  await pc.keyboard.press('Control+Shift+Enter');
  await expect(pc.getByText('Copied all 19 characters.')).toBeVisible();
  expect(await pc.evaluate(() => navigator.clipboard.readText())).toBe('Short second prompt');
  // Mobile history is on the same page. Refresh after other-device favorite.
  await phone.getByRole('button',{name:'Refresh history'}).click();
  await phone.getByRole('button',{name:'Favorites',exact:true}).click();
  await expect(phone.locator('.history-row')).toHaveCount(1,{timeout:12000});
  await phone.getByRole('button',{name:/Preview saved text/}).click();
  await expect(phone.getByLabel('Received text')).toHaveValue(prompt);
  await expect(phone.locator('body')).toHaveJSProperty('scrollWidth',390);
  await phone.setViewportSize({width:320,height:780});
  await expect(phone.locator('body')).toHaveJSProperty('scrollWidth',320);
  await phone.setViewportSize({width:390,height:844});
  phone.once('dialog',d=>d.accept());
  await phone.getByRole('button',{name:'Delete history item'}).click();
  await expect(phone.getByRole('heading',{name:'No favorites yet'})).toBeVisible();
  await expect(phone.getByLabel('Received text')).toHaveValue('Short second prompt');
  await phone.getByRole('button',{name:'All',exact:true}).click();
  await expect(phone.locator('.history-row')).toHaveCount(1);
  if (process.env.CAPTURE_MOCKUPS) {
    await phone.getByLabel('Text to send').fill('Erstelle ein fotorealistisches Produktbild eines grauen Lammfell-Sitzbezugs. Natürliche Beleuchtung, klare Fellstruktur, keine Logos.');
    await phone.screenshot({path:'/tmp/clipbridge-v21-mobile.png',fullPage:true});
    await pc.getByLabel('Text to send').fill('Erstelle eine fotorealistische Aufnahme eines modernen Autoinnenraums.\n\nDer graue Sitzbezug soll vollständig sichtbar sein. Natürliches Tageslicht, keine Logos.');
    await pc.getByRole('button',{name:'All',exact:true}).click();
    await pc.getByRole('button',{name:'Refresh history'}).click();
    await expect(pc.locator('.history-row')).toHaveCount(1);
    await pc.screenshot({path:'/tmp/clipbridge-v21-desktop.png',fullPage:true});
  }
  // Mobile accepts a single image and batches above the example count; desktop downloads exact originals.
  const pngs=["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"].map(value=>Buffer.from(value,'base64'));
  const files=Array.from({length:20},(_,i)=>({name:'Studio-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.concat([pngs[i%pngs.length],Buffer.from([i])])}));
  await phone.getByLabel('Text to send').clear();
  await phone.getByLabel('Choose images').setInputFiles(files[0]);
  await phone.getByRole('button',{name:'Send 1 image',exact:true}).click();
  await expect(pc.getByRole('heading',{name:'Received images'})).toBeVisible({timeout:15000});
  const singlePromise=pc.waitForEvent('download');await pc.getByRole('button',{name:'Download original',exact:true}).click();const single=await singlePromise;
  expect(await readFile((await single.path())!)).toEqual(files[0].buffer);
  await phone.getByLabel('Choose images').setInputFiles(files);
  await expect(phone.getByRole('button',{name:'Send 20 images',exact:true})).toBeVisible();
  await phone.getByRole('button',{name:'Send 20 images',exact:true}).click();
  await expect(pc.getByRole('button',{name:'Download all (ZIP)'})).toBeVisible({timeout:15000});
  await expect(pc.locator('.received-editor .file-row')).toHaveCount(20);
  const zippedPromise=pc.waitForEvent('download');await pc.getByRole('button',{name:'Download all (ZIP)'}).click();const zipped=await zippedPromise;
  const archive=await readFile((await zipped.path())!);let pos=0;
  for(const file of files){expect(archive.readUInt32LE(pos)).toBe(0x04034b50);const size=archive.readUInt32LE(pos+18),nl=archive.readUInt16LE(pos+26),extra=archive.readUInt16LE(pos+28);expect(archive.subarray(pos+30,pos+30+nl).toString()).toBe(file.name);const start=pos+30+nl+extra;expect(archive.subarray(start,start+size)).toEqual(file.buffer);pos=start+size;}
  await expect(phone.locator('body')).toHaveJSProperty('scrollWidth',390);
  await phone.getByLabel('Choose images').setInputFiles(files.slice(0,5));
  if(process.env.CAPTURE_MOCKUPS){await phone.screenshot({path:'../ClipBridge-v22-mobile.png',fullPage:true});await pc.getByLabel('Choose images').setInputFiles(files.slice(0,5));await pc.screenshot({path:'../ClipBridge-v22-desktop.png',fullPage:true});}
  await pc.reload();
  await expect(pc.getByRole('heading',{name:'History',exact:true})).toBeVisible();
  await expect(pc.locator('html')).toHaveAttribute('data-theme',oldTheme==='dark'?'light':'dark');
  await expect(pc.getByRole('separator')).toHaveAttribute('aria-valuenow',String(oldWidth+16));
  await pc.getByRole('button', {name:'Sign out'}).click();
  await expect(pc.getByRole('heading', {name:'Sign in'})).toBeVisible();
  await desktop.close(); await mobile.close();
});
