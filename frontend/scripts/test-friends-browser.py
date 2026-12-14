import sys, threading, time
sys.path.insert(0,'backend')
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from fastapi.staticfiles import StaticFiles
from lasvegas.api.app import app
from playwright.sync_api import sync_playwright
import uvicorn

@app.middleware('http')
async def proxy(request, call_next):
    if request.scope['path'].startswith('/api-proxy/'):
        request.scope['path']=request.scope['path'][len('/api-proxy'):]
    return await call_next(request)
app.mount('/',StaticFiles(directory='frontend/dist/las-vegas/browser',html=True))
server=uvicorn.Server(uvicorn.Config(app,host='127.0.0.1',port=18764,log_level='critical',access_log=False))
thread=threading.Thread(target=server.run,daemon=True);thread.start()
while not server.started: time.sleep(.05)
try:
  with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome'); contexts=[]; pages=[]
    for i,name in enumerate(['Ada','Luca']):
      ctx=browser.new_context(viewport={'width':390,'height':844}); contexts.append(ctx)
      p=ctx.new_page();p.set_default_timeout(10000);pages.append(p)
      p.goto('http://127.0.0.1:18764/' if not i else invite)
      if not i: p.get_by_role('button',name='Con amici').click()
      p.locator('#friendName input').fill(name)
      if not i:
        p.get_by_role('button',name='CREA SALA').click()
        p.get_by_text('CODICE SALA').wait_for()
        code=p.locator('.room-code strong').inner_text()
        link=p.get_by_role('link',name='Invita su WhatsApp').get_attribute('href')
        message=parse_qs(urlparse(link).query)['text'][0]
        assert code in message
        invite=message.split()[-1]
      else:
        assert p.locator('#roomCode input').input_value()==code
        p.get_by_role('button',name='ENTRA NELLA SALA').click()
    pages[0].get_by_text('2 / 8 persone').wait_for()
    pages[0].get_by_role('button',name='Rimuovi una CPU').click()
    pages[0].get_by_text('3 / 4 giocatori minimi').wait_for()
    assert pages[0].locator('ion-button.start-button').evaluate('(element) => element.disabled')
    pages[0].get_by_role('button',name='Aggiungi una CPU').click()
    pages[0].get_by_text('4 / 4 giocatori minimi').wait_for()
    pages[0].screenshot(path='/private/tmp/las-lobby.png',full_page=True)
    pages[0].get_by_role('button',name='INIZIA PARTITA').click()
    for p in pages:
      p.wait_for_url('**/table/**');p.locator('[data-seat=human]').wait_for();
      assert p.locator('[data-seat=human]').count()==1
    print('Two friends joined through invite and reached the table with CPUs')
    browser.close()
finally:
  server.should_exit=True;thread.join(5)
