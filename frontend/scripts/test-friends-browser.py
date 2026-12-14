import sys, threading, time
sys.path.insert(0,'backend')
from pathlib import Path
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
    for i,name in enumerate(['Ada','Luca','Mia','Leo']):
      ctx=browser.new_context(viewport={'width':390,'height':844}); contexts.append(ctx)
      p=ctx.new_page();p.set_default_timeout(10000);pages.append(p)
      p.goto('http://127.0.0.1:18764/');p.get_by_role('button',name='Con amici').click()
      p.locator('#friendName input').fill(name)
      if not i:
        p.get_by_role('button',name='CREA SALA').click()
        p.get_by_text('Condividi questo codice con gli amici.').wait_for()
        code=p.locator('.section-kicker strong').inner_text().split()[-1]
      else:
        p.locator('#roomCode input').fill(code);p.get_by_role('button',name='ENTRA NELLA SALA').click()
    pages[0].get_by_text('4/8',exact=False).wait_for()
    pages[0].get_by_role('button',name='INIZIA PARTITA').click()
    for p in pages:
      p.wait_for_url('**/table/**');p.locator('[data-seat=human]').wait_for();
      assert p.locator('[data-seat=human]').count()==1
    print('Four players joined and reached their own table')
    browser.close()
finally:
  server.should_exit=True;thread.join(5)
