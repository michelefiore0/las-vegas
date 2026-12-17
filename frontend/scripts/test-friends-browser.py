import os, sys, threading, time
os.environ['LV_ROOMS_DB'] = ':memory:'
sys.path.insert(0,'backend')
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse
from fastapi.staticfiles import StaticFiles
from lasvegas.api.app import app
from lasvegas.api import friends
from playwright.sync_api import sync_playwright
import uvicorn

@app.middleware('http')
async def proxy(request, call_next):
    if request.scope['path'].startswith('/api-proxy/'):
        request.scope['path']=request.scope['path'][len('/api-proxy'):]
    elif request.scope['path'].startswith('/table/'):
        request.scope['path'] = '/index.html'
    return await call_next(request)
app.mount('/',StaticFiles(directory='frontend/dist/las-vegas/browser',html=True))
server=uvicorn.Server(uvicorn.Config(app,host='127.0.0.1',port=18764,log_level='critical',access_log=False))
thread=threading.Thread(target=server.run,daemon=True);thread.start()
try:
  stop_waiting = time.monotonic() + 10
  while not server.started:
    if not thread.is_alive() or time.monotonic() >= stop_waiting:
      raise RuntimeError('The local test server did not start.')
    time.sleep(.05)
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
    pages[0].get_by_role('button',name='INIZIA PARTITA').click()
    for p in pages:
      p.wait_for_url('**/table/**');p.locator('[data-seat=human]').wait_for();
      assert p.locator('[data-seat=human]').count()==1
    for page in pages:
      page.get_by_role('timer').wait_for()
    actor = next(page for page in pages if page.locator('.turn-clock').inner_text().startswith('È il tuo turno'))
    deadline = friends._rooms[code].turn_deadline
    assert deadline is not None
    with patch.object(friends, 'turn_now', return_value=deadline - 12):
      actor.reload()
      timer = actor.get_by_role('timer')
      timer.wait_for()
      assert 0 < int(timer.inner_text().split()[0]) <= 12
    with patch.object(friends, 'turn_now', return_value=deadline + 1):
      actor.get_by_text('Tempo scaduto. Hai passato questa mano.', exact=True).wait_for()
      assert any(e.data.get('timeout') for e in friends._rooms[code].game.hand.events)
    print('Two friends joined, resumed with the remaining turn time and saw the timeout fold')
    browser.close()
finally:
  server.should_exit=True;thread.join(5)
